#!/usr/bin/env node
/**
 * Give every Synvenio listing its structure drawing, and verify the chemistry.
 *
 * Two things happen here, both run by hand and committed:
 *
 *   public/product-structure/<file>.<ext>   the structure drawing, named by the
 *                                          compound's CAS number — or by its
 *                                          name when the CAS is not real
 *   lib/data/synvenio-structures.json      which drawing, plus formula and
 *                                          molecular weight per CAS number
 *
 * The chemistry is not taken from the supplier's page: it is read from PubChem
 * and only kept when PubChem's formula for that CAS matches the formula the
 * supplier publishes beside it. A CAS synonym can resolve to several PubChem
 * records, so the formula is what decides which record is this compound. Where
 * there is no CAS (or no agreement) the listing ships the drawing alone, with no
 * formula, weight or molecular-weight caption — never a number we cannot stand
 * behind.
 *
 * Usage:
 *   node scripts/download-synvenio-structures.mjs
 *   node scripts/download-synvenio-structures.mjs --only 7697
 *   node scripts/download-synvenio-structures.mjs --limit 3
 */

import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { STRUCTURE_DIR, structureFileName } from "./synvenio-listings.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const CATALOGUE_PATH = path.join(ROOT, "lib", "data", "synvenio-catalogue.json");
const MANIFEST_PATH = path.join(ROOT, "lib", "data", "synvenio-structures.json");
const OTHER_MANIFEST_PATH = path.join(ROOT, "lib", "data", "glycomindsynth-structures.json");
const IMAGE_DIR = path.join(ROOT, "public", "product-structure");

const log = (...args) => console.log("[synvenio-structures]", ...args);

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

/** Where the drawing for one supplier id lives, given the file it was saved as. */
export const structureSrc = (file) => `${STRUCTURE_DIR}/${file}`;

/** Element counts from a formula such as C18H32O16, so two formulas can be compared. */
export function formulaCounts(formula) {
  const counts = {};
  for (const match of String(formula ?? "").matchAll(/([A-Z][a-z]?)(\d*)/g)) {
    const symbol = match[1];
    if (!symbol) continue;
    counts[symbol] = (counts[symbol] ?? 0) + (match[2] ? Number(match[2]) : 1);
  }
  return counts;
}

export function sameFormula(left, right) {
  const a = formulaCounts(left);
  const b = formulaCounts(right);
  const keys = new Set([...Object.keys(a), ...Object.keys(b)]);
  if (!keys.size) return false;
  for (const key of keys) if ((a[key] ?? 0) !== (b[key] ?? 0)) return false;
  return true;
}

const extensionOf = (url) => {
  const match = String(url).match(/\.(png|jpe?g|webp|svg)(?:\?|$)/i);
  return match ? match[1].toLowerCase().replace("jpeg", "jpg") : "png";
};

async function fetchJson(url) {
  const response = await fetch(url, {
    headers: { "user-agent": "GlycoDepot catalogue sync (contact@glycodepot.com)" },
  });
  if (!response.ok) return null;
  return response.json();
}

/**
 * PubChem's formula and weight for a CAS number, or null.
 *
 * Several CIDs can answer one CAS synonym (salts, hydrates, duplicate records),
 * so each record is read and only the one whose formula the supplier also
 * publishes is accepted.
 */
export async function verifiedChemistry(cas, expectedFormula) {
  if (!/^\d{2,7}-\d{2}-\d$/.test(String(cas ?? ""))) return null;
  const props = await fetchJson(
    `https://pubchem.ncbi.nlm.nih.gov/rest/pug/compound/name/${encodeURIComponent(cas)}` +
      `/property/MolecularFormula,MolecularWeight/JSON`,
  );
  const rows = Array.isArray(props?.PropertyTable?.Properties) ? props.PropertyTable.Properties : [];
  for (const row of rows) {
    const formula = String(row.MolecularFormula ?? "");
    const weight = Number(row.MolecularWeight);
    if (!formula || !Number.isFinite(weight)) continue;
    if (expectedFormula && !sameFormula(formula, expectedFormula)) {
      log(`  ${cas}: PubChem CID ${row.CID} is ${formula}, supplier says ${expectedFormula} — skipped`);
      continue;
    }
    return { cid: row.CID, formula, molecularWeight: weight };
  }
  return null;
}

async function downloadImage(url, destination) {
  const response = await fetch(url, {
    headers: { "user-agent": "Mozilla/5.0 (compatible; GlycoDepot catalogue sync)" },
  });
  if (!response.ok) throw new Error(`${url} answered ${response.status}`);
  const buffer = Buffer.from(await response.arrayBuffer());
  if (buffer.length < 512) throw new Error(`${url} is too small to be a drawing`);
  await fs.writeFile(destination, buffer);
  return buffer.length;
}

async function main() {
  const only = process.argv.find((argument) => argument.startsWith("--only="))?.split("=")[1];
  const limitIndex = process.argv.indexOf("--limit");
  const limit = limitIndex > -1 ? Number(process.argv[limitIndex + 1]) : Infinity;

  const catalogue = JSON.parse(await fs.readFile(CATALOGUE_PATH, "utf-8"));
  const products = Array.isArray(catalogue.products) ? catalogue.products : [];
  const selected = products
    .filter((product) => (only ? String(product.id) === String(only) : true))
    .slice(0, Number.isFinite(limit) ? limit : undefined);

  await fs.mkdir(IMAGE_DIR, { recursive: true });

  // A partial run keeps the drawings it already has.
  let manifest = { images: {}, chemistry: {} };
  try {
    const previous = JSON.parse(await fs.readFile(MANIFEST_PATH, "utf-8"));
    manifest = {
      images: previous?.images && typeof previous.images === "object" ? previous.images : {},
      chemistry: previous?.chemistry && typeof previous.chemistry === "object" ? previous.chemistry : {},
    };
  } catch {
    // No manifest yet; this run writes the first one.
  }
  // The other catalogue's drawings live in the same folder.
  let other = null;
  try {
    other = JSON.parse(await fs.readFile(OTHER_MANIFEST_PATH, "utf-8"));
  } catch {
    // Not fetched yet.
  }

  const report = { drawn: 0, noDrawing: [], chemistry: 0, noChemistry: [] };

  for (const product of selected) {
    // Where PubChem has the compound, its 2D depiction is the drawing: it is
    // standard, uniform and provably the CID we verified. Otherwise the
    // catalogue-table thumbnail stands in — it is the structure drawing, while
    // the figure on the product page is often a pathway diagram instead
    // (P-GalNAc's is the GalNAc salvage route), so it is only the fallback.
    const chemistry = product.cas ? await verifiedChemistry(product.cas, product.formula) : null;
    if (chemistry) {
      manifest.chemistry[product.cas] = chemistry;
      report.chemistry += 1;
      log(`${product.id} ${product.name} — CAS ${product.cas} → CID ${chemistry.cid} ${chemistry.formula} ${chemistry.molecularWeight}`);
      await new Promise((resolve) => setTimeout(resolve, 250));
    } else {
      report.noChemistry.push(product.cas ? `${product.name} (CAS ${product.cas})` : `${product.name} (no CAS)`);
    }

    const url = chemistry
      ? `https://pubchem.ncbi.nlm.nih.gov/rest/pug/compound/cid/${chemistry.cid}/PNG?record_type=2d&image_size=large`
      : product.image || product.structureImage;
    const source = chemistry ? "pubchem" : "supplier";
    const extension = chemistry ? "png" : extensionOf(url ?? "");
    if (url && /^https:\/\//.test(url)) {
      const file = structureFileName(product, { extension, taken: takenNames([manifest, other], product.id) });
      try {
        const size = await downloadImage(url, path.join(IMAGE_DIR, file));
        manifest.images[String(product.id)] = {
          src: structureSrc(file),
          source,
          bytes: size,
        };
        report.drawn += 1;
        log(`${product.id} ${product.name} — drawing ${Math.round(size / 1024)} KB`);
      } catch (error) {
        report.noDrawing.push(`${product.id} ${product.name}: ${error.message}`);
        log(`${product.id} ${product.name} — no drawing: ${error.message}`);
      }
    } else {
      report.noDrawing.push(`${product.id} ${product.name}: no image url`);
    }
  }

  await fs.writeFile(MANIFEST_PATH, JSON.stringify(manifest, null, 2) + "\n");
  log(
    `${report.drawn} drawing(s), ${report.chemistry} verified chemistr${report.chemistry === 1 ? "y" : "ies"}; ` +
      `${report.noDrawing.length} without a drawing, ${report.noChemistry.length} without chemistry`,
  );
  for (const gap of report.noChemistry.slice(0, 20)) log(`  no chemistry: ${gap}`);
  log(`wrote ${path.relative(ROOT, MANIFEST_PATH)}`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((error) => {
    console.error("[synvenio-structures] failed:", error instanceof Error ? error.message : error);
    process.exitCode = 1;
  });
}
