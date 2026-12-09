#!/usr/bin/env node
/**
 * Fetch the structure drawing and the reference chemistry for every Glyco
 * MindSynth compound that is being added to the storefront.
 *
 * Run by hand, committed with its output, because a build must not depend on
 * PubChem being up:
 *
 *   public/product-structure/<file>.<ext>   one drawing per listing, named by
 *                                          the compound's CAS number — or by
 *                                          its name when the CAS is not real
 *   lib/data/glycomindsynth-structures.json  which drawing, and its formula/weight
 *
 * Where each drawing comes from:
 *  1. PubChem's 2D depiction — a clean, coloured, 500×500 structure on white,
 *     drawn from the registry record the CAS number names.
 *  2. The supplier's own picture, copied into public/ (never hotlinked), for the
 *     recent CAS numbers PubChem does not hold yet, and for rows with no CAS.
 *
 * Chair conformations are not available from either source: PubChem draws the
 * flat ring, and the supplier draws the same flat ring in black and white.
 * Rendering chairs would mean drawing 191 structures by hand, so the flat
 * depiction is what ships.
 *
 * Usage:
 *   node scripts/fetch-glycomindsynth-structures.mjs
 *   node scripts/fetch-glycomindsynth-structures.mjs --limit 5      # spot check
 *   node scripts/fetch-glycomindsynth-structures.mjs --only 2627
 */

import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { splitCsvLine } from "./match-glycomindsynth.mjs";
import { isValidCas, readListings, structureFileName, STRUCTURE_DIR } from "./glycomindsynth-listings.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const CSV_PATH = path.join(ROOT, "docs", "glycomindsynth-products.csv");
const IMAGE_DIR = path.join(ROOT, "public", "product-structure");
const MANIFEST_PATH = path.join(ROOT, "lib", "data", "glycomindsynth-structures.json");
const OTHER_MANIFEST_PATH = path.join(ROOT, "lib", "data", "synvenio-structures.json");

const USER_AGENT = "GlycoDepot/1.0 (catalogue structure images; ops@glycodepot.com)";
const PUBCHEM = "https://pubchem.ncbi.nlm.nih.gov/rest/pug";
const PACE_MS = 190; // PubChem allows 5 requests a second
const PNG_MAGIC = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

const log = (...args) => console.log("[glycomindsynth-structures]", ...args);
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * The drawing names already committed for other listings, so a run never writes
 * over one of them. Both catalogues share the folder.
 */
function takenNames(manifests, skipId) {
  const taken = new Set();
  for (const manifest of manifests) {
    for (const [id, image] of Object.entries(manifest?.images ?? {})) {
      if (String(id) === String(skipId)) continue;
      if (image?.src) taken.add(path.basename(image.src));
    }
  }
  return taken;
}

const arg = (flag) => {
  const index = process.argv.indexOf(flag);
  return index >= 0 ? process.argv[index + 1] : null;
};
const limit = Number(arg("--limit") ?? 0) || 0;
const only = arg("--only");

/** The supplier's own picture per catalogue id, from the scraped CSV. */
async function readSupplierImages() {
  const text = await fs.readFile(CSV_PATH, "utf-8");
  const [header, ...records] = text.trim().split("\n");
  const headers = splitCsvLine(header).map((name) => name.trim().toLowerCase());
  const idIndex = headers.indexOf("product id");
  const imageIndex = headers.indexOf("structure image");
  const map = new Map();
  if (idIndex < 0 || imageIndex < 0) return map;
  for (const line of records) {
    const cells = splitCsvLine(line);
    const id = String(cells[idIndex] ?? "").trim();
    const url = String(cells[imageIndex] ?? "").trim();
    if (id && /^https?:\/\//.test(url)) map.set(id, url);
  }
  return map;
}

async function request(url, { json = false } = {}) {
  for (let attempt = 0; attempt < 4; attempt += 1) {
    let response;
    try {
      response = await fetch(url, { headers: { "User-Agent": USER_AGENT } });
    } catch {
      await sleep(700 * (attempt + 1));
      continue;
    }
    if (response.status === 404) return null;
    if (response.status === 503 || response.status === 429 || response.status >= 500) {
      await sleep(1000 * (attempt + 1));
      continue;
    }
    if (!response.ok) return null;
    if (json) {
      try {
        return await response.json();
      } catch {
        return null;
      }
    }
    return Buffer.from(await response.arrayBuffer());
  }
  return null;
}

/**
 * One CAS → PubChem CID, formula and molecular weight. Asking for the properties
 * of a single record is what ties the answer back to the number asked for; a
 * batch response carries no input name, so a batch cannot be keyed reliably.
 */
async function pubchemRecord(cas) {
  const payload = await request(
    `${PUBCHEM}/compound/name/${encodeURIComponent(cas)}/property/MolecularFormula,MolecularWeight,MonoisotopicMass/JSON`,
    { json: true },
  );
  const row = payload?.PropertyTable?.Properties?.[0];
  if (!row) return null;
  const cid = Number(row.CID);
  const formula = String(row.MolecularFormula ?? "").trim();
  const weight = Number(row.MolecularWeight);
  if (!Number.isFinite(cid) || !formula || !Number.isFinite(weight)) return null;
  return { cid, formula, molecularWeight: Math.round(weight * 100) / 100 };
}

/** PubChem's 2D depiction of a CID, or null when the request fails. */
async function pubchemImage(cid) {
  const bytes = await request(`${PUBCHEM}/compound/cid/${cid}/PNG?record_type=2d&image_size=500x500`);
  if (!bytes || bytes.length < 600) return null;
  return bytes.subarray(0, 8).equals(PNG_MAGIC) ? bytes : null;
}

async function main() {
  const listings = await readListings();
  const supplierImages = await readSupplierImages();
  const targets = (only ? listings.filter((listing) => String(listing.id) === only) : listings).slice(
    0,
    limit || undefined,
  );
  log(`${listings.length} listings to cover, ${targets.length} in this run`);

  await fs.mkdir(IMAGE_DIR, { recursive: true });

  // A partial run must not drop what an earlier run fetched.
  let previousImages = {};
  let previousChemistry = {};
  let otherManifest = null;
  try {
    const payload = JSON.parse(await fs.readFile(MANIFEST_PATH, "utf-8"));
    previousImages = payload?.images && typeof payload.images === "object" ? payload.images : {};
    previousChemistry = payload?.chemistry && typeof payload.chemistry === "object" ? payload.chemistry : {};
  } catch {
    previousImages = {};
  }
  // The other catalogue's drawings live in the same folder.
  try {
    otherManifest = JSON.parse(await fs.readFile(OTHER_MANIFEST_PATH, "utf-8"));
  } catch {
    // Not fetched yet.
  }

  const images = {};
  const chemistry = {};
  const resolved = new Map(); // cas → PubChem record, so two anomers sharing a number ask once
  let fromPubChem = 0;
  let fromSupplier = 0;
  let missing = 0;

  for (const [index, listing] of targets.entries()) {
    const supplierId = String(listing.id).trim();
    const extension = "png";
    const file = structureFileName(listing, { extension, taken: takenNames([previousImages && { images: previousImages }, otherManifest], supplierId) });
    let bytes = null;
    let source = null;

    if (isValidCas(listing.cas)) {
      if (!resolved.has(listing.cas)) {
        resolved.set(listing.cas, await pubchemRecord(listing.cas));
        await sleep(PACE_MS);
      }
      const record = resolved.get(listing.cas);
      if (record) {
        chemistry[listing.cas] = { formula: record.formula, molecularWeight: record.molecularWeight };
        bytes = await pubchemImage(record.cid);
        await sleep(PACE_MS);
        if (bytes) source = "pubchem";
      }
    }

    if (!bytes) {
      const url = supplierImages.get(supplierId);
      if (url) {
        const supplier = await request(url);
        if (supplier && supplier.length > 600 && supplier.subarray(0, 8).equals(PNG_MAGIC)) {
          bytes = supplier;
          source = "supplier";
        }
        await sleep(PACE_MS);
      }
    }

    if (bytes) {
      await fs.writeFile(path.join(IMAGE_DIR, file), bytes);
      images[supplierId] = { src: `${STRUCTURE_DIR}/${file}`, source, file };
      if (source === "pubchem") fromPubChem += 1;
      else fromSupplier += 1;
    } else {
      missing += 1;
      log(`no drawing for ${supplierId} · ${listing.name}`);
    }

    if ((index + 1) % 15 === 0 || index + 1 === targets.length) {
      log(`${index + 1}/${targets.length} (${fromPubChem} PubChem, ${fromSupplier} supplier, ${missing} none)`);
    }
  }

  // A partial run must not drop what an earlier run fetched.
  const manifest = {
    generatedAt: new Date().toISOString(),
    source: "PubChem 2D depictions, with the supplier's own images for records PubChem does not hold",
    images: { ...previousImages, ...images },
    chemistry: Object.fromEntries(
      Object.entries({ ...previousChemistry, ...chemistry }).sort(([a], [b]) => a.localeCompare(b)),
    ),
  };
  await fs.writeFile(MANIFEST_PATH, JSON.stringify(manifest, null, 2) + "\n");

  log(
    `${Object.keys(images).length} drawings in this run (${fromPubChem} PubChem, ${fromSupplier} supplier, ${missing} without one); ` +
      `${Object.keys(manifest.chemistry).length} chemistry records; manifest written`,
  );
}

main().catch((error) => {
  console.error("[glycomindsynth-structures] failed:", error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
