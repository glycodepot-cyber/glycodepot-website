#!/usr/bin/env node
/**
 * Draw a chair conformation for every Glyco MindSynth listing whose compound
 * PubChem holds a 3D conformer for.
 *
 * Run by hand, committed with its output, because a build must not depend on
 * PubChem being up:
 *
 *   public/products/glycomindsynth/chairs/gms-<supplier id>.svg   one chair per listing
 *   lib/data/glycomindsynth-chairs.json                          which listings have one, and from which CID
 *
 * The flat depiction is not replaced. The chair is added beside it, because the
 * two answer different questions: the flat drawing says which atoms are joined,
 * the chair says which face of the ring each substituent sits on.
 *
 * Which listings can have a chair at all is not a choice: a chair is a fact
 * about the compound's 3D geometry, so it needs a conformer. That is why the
 * candidates are the listings whose 2D depiction came from PubChem (its registry
 * record for the same CAS number) and not the ones drawn by the supplier — only
 * the former have a conformer to project. Of the 41 registry records, 34 carry a
 * 3D conformer; the rest keep the flat drawing only, as do the compounds newer
 * than PubChem's registry. Nothing is drawn from a name or from a template: that
 * would be a guess about every axial and equatorial substituent.
 *
 * Usage:
 *   node scripts/fetch-glycomindsynth-chairs.mjs
 *   node scripts/fetch-glycomindsynth-chairs.mjs --limit 3      # spot check
 *   node scripts/fetch-glycomindsynth-chairs.mjs --only 790     # one listing
 */

import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

import { isValidCas, readListings, readStructures, STRUCTURE_DIR } from "./glycomindsynth-listings.mjs";
import { renderChairSvg } from "./chair-drawing.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const CHAIR_DIR = path.join(ROOT, "public", "products", "glycomindsynth", "chairs");
const MANIFEST_PATH = path.join(ROOT, "lib", "data", "glycomindsynth-chairs.json");

const USER_AGENT = "GlycoDepot/1.0 (catalogue chair drawings; ops@glycodepot.com)";
const PUBCHEM = "https://pubchem.ncbi.nlm.nih.gov/rest/pug";
const PACE_MS = 190; // PubChem allows 5 requests a second

const log = (...args) => console.log("[glycomindsynth-chairs]", ...args);
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const arg = (flag) => {
  const index = process.argv.indexOf(flag);
  return index >= 0 ? process.argv[index + 1] : null;
};
const limit = Number(arg("--limit") ?? 0) || 0;
const only = arg("--only");

/** Where a listing's chair drawing lives, relative to the site root. */
export const chairFile = (supplierId) => `gms-${supplierId}.svg`;
export const chairSrc = (supplierId) => `${STRUCTURE_DIR}/chairs/${chairFile(supplierId)}`;

async function request(url) {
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
    return response;
  }
  return null;
}

/** Every CID PubChem files a CAS number under — a synonym can hit several records. */
async function pubchemCids(cas) {
  const response = await request(`${PUBCHEM}/compound/name/${encodeURIComponent(cas)}/cids/JSON`);
  if (!response) return [];
  let payload;
  try {
    payload = await response.json();
  } catch {
    return [];
  }
  const cids = payload?.IdentifierList?.CID;
  return Array.isArray(cids) ? cids.map(Number).filter(Number.isFinite) : [];
}

/** The 3D conformer's molfile, or null when the record has only a 2D structure. */
async function conformer(cid) {
  const response = await request(`${PUBCHEM}/compound/cid/${cid}/SDF?record_type=3d`);
  if (!response) return null;
  const text = await response.text();
  return text.length > 200 ? text : null;
}

/** Element counts of an MDL molfile, hydrogens included. */
function formulasOf(molblock) {
  const lines = String(molblock).split(/\r?\n/);
  const atoms = Number.parseInt((lines[3] ?? "").slice(0, 3), 10);
  if (!Number.isFinite(atoms)) return null;
  const counts = {};
  for (let index = 0; index < atoms; index += 1) {
    const el = (lines[4 + index] ?? "").slice(31, 34).trim();
    if (!el) return null;
    counts[el] = (counts[el] ?? 0) + 1;
  }
  return counts;
}

/** Parse a formula such as `C11H18N4O8` into element counts. */
function parseFormula(formula) {
  const counts = {};
  const pattern = /([A-Z][a-z]?)(\d*)/g;
  let match;
  while ((match = pattern.exec(formula)) !== null) {
    counts[match[1]] = (counts[match[1]] ?? 0) + (match[2] ? Number(match[2]) : 1);
  }
  return counts;
}

function sameFormula(a, b) {
  const keys = new Set([...Object.keys(a), ...Object.keys(b)]);
  for (const key of keys) if ((a[key] ?? 0) !== (b[key] ?? 0)) return false;
  return keys.size > 0;
}

/**
 * The conformer that depicts *this* compound: the CID whose molfile atoms match
 * the formula we already hold for the CAS number.
 *
 * A CAS synonym can point at more than one record — a salt, a mixture, a kinase
 * inhibitor that happens to share the number as an alternate name — and taking
 * the first one would draw a molecule the listing is not. The formula is the
 * check that keeps the drawing and the listing the same compound.
 */
async function verifiedConformer(cas, expectedFormula) {
  const cids = await pubchemCids(cas);
  await sleep(PACE_MS);
  const expected = expectedFormula ? parseFormula(expectedFormula) : null;
  let fallback = null;
  for (const cid of cids.slice(0, 6)) {
    const sdf = await conformer(cid);
    await sleep(PACE_MS);
    if (!sdf) continue;
    fallback = fallback ?? { cid, sdf };
    if (!expected) return { cid, sdf };
    const found = formulasOf(sdf);
    if (found && sameFormula(found, expected)) return { cid, sdf };
  }
  return expected ? null : fallback;
}

async function main() {
  const [listings, structures] = await Promise.all([readListings(), readStructures()]);
  const candidates = listings.filter((listing) => {
    const image = structures.images[String(listing.id)];
    return image?.source === "pubchem" && isValidCas(listing.cas);
  });
  const targets = (only ? candidates.filter((listing) => String(listing.id) === only) : candidates).slice(
    0,
    limit || undefined,
  );
  log(`${candidates.length} listings have a PubChem record, ${targets.length} in this run`);

  await fs.mkdir(CHAIR_DIR, { recursive: true });

  const drawings = {};
  const resolved = new Map(); // cas → cid, so two anomers sharing a number ask once
  let noConformer = 0;
  let noRing = 0;

  for (const [index, listing] of targets.entries()) {
    const supplierId = String(listing.id).trim();
    const expectedFormula = structures.chemistry[listing.cas]?.formula ?? null;
    if (!resolved.has(listing.cas)) {
      resolved.set(listing.cas, await verifiedConformer(listing.cas, expectedFormula));
      await sleep(PACE_MS);
    }
    const record = resolved.get(listing.cas);
    if (!record) {
      noConformer += 1;
      log(`no conformer matching ${expectedFormula ?? "the record"} for ${supplierId} · CAS ${listing.cas}`);
      continue;
    }
    const { cid, sdf } = record;

    const rendered = renderChairSvg(sdf);
    if (!rendered.svg) {
      noRing += 1;
      const detail = rendered.rmsd === null ? "" : ` (ring off a chair by ${rendered.rmsd.toFixed(2)} bonds)`;
      log(`no chair for ${supplierId} · CID ${cid}: ${rendered.reason}${detail}`);
      continue;
    }

    await fs.writeFile(path.join(CHAIR_DIR, chairFile(supplierId)), rendered.svg + "\n");
    drawings[supplierId] = { file: chairFile(supplierId), cid, ringSize: rendered.ringSize };

    if ((index + 1) % 10 === 0 || index + 1 === targets.length) {
      log(`${index + 1}/${targets.length} drawn`);
    }
  }

  // A partial run must not drop drawings an earlier run made.
  let previous = {};
  try {
    const payload = JSON.parse(await fs.readFile(MANIFEST_PATH, "utf-8"));
    if (only || limit) previous = payload?.drawings && typeof payload.drawings === "object" ? payload.drawings : {};
  } catch {
    previous = {};
  }

  const merged = { ...previous, ...drawings };
  const manifest = {
    generatedAt: new Date().toISOString(),
    source:
      "Chair conformations projected from the PubChem 3D conformer recorded for each CAS number; the flat depiction stays beside them.",
    drawings: Object.fromEntries(
      Object.entries(merged).sort(([a], [b]) => Number(a) - Number(b)),
    ),
  };
  await fs.writeFile(MANIFEST_PATH, JSON.stringify(manifest, null, 2) + "\n");

  log(
    `${Object.keys(drawings).length} chairs in this run (${noConformer} without a conformer, ${noRing} with no sugar ring); ` +
      `${Object.keys(merged).length} in total; manifest written`,
  );
}

// Only fetch when run directly: the tests import the path helpers above.
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((error) => {
    console.error("[glycomindsynth-chairs] failed:", error instanceof Error ? error.message : error);
    process.exitCode = 1;
  });
}
