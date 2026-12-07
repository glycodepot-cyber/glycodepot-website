#!/usr/bin/env node
/**
 * Put back the characters the old store's export destroyed in product names.
 *
 * The catalogue that came over from the WordPress store lost every non-ASCII
 * character the supplier used: anomeric letters became "?", primes became "?",
 * glycosidic arrows became "?", and some degree signs went the same way — so a
 * listing reads "?-Lactose" instead of "α-Lactose", or
 * "b-D-Gal-(1?3)-b-D-Gal" instead of "b-D-Gal-(1→3)-b-D-Gal".
 *
 * The loss is not reversible from the data we hold, so this script applies only
 * restorations the surrounding text proves, taken from
 * lib/data/product-name-repairs.json:
 *
 *   - a prime in a locant (2,3,3′,4,6,6′-)
 *   - a glycosidic linkage arrow ((1→3))
 *   - a degree sign (160-161 °C) and [α] in optical rotation
 *   - an α/β that the product's own copy spells out ("…beta-D-galactopyranoside")
 *
 * It never guesses an anomer. The names that still need one are written to
 * docs/alpha-beta-review.csv for the supplier to confirm; add a row to the
 * repairs file and the next deploy applies it.
 *
 * Runs from `prebuild`, after the catalogue prebake:
 *  - lib/data/catalog.json is patched in place (the build reads it from disk),
 *  - the same strings are updated in Postgres, which the storefront reads.
 *
 * Without DATABASE_URL it still patches the file and exits 0, so a catalogue
 * repair can never fail a deployment.
 *
 * Usage:
 *   DATABASE_URL=postgres://… node scripts/repair-product-names.mjs
 *   node scripts/repair-product-names.mjs --dry-run
 */

import fs from "node:fs/promises";
import path from "node:path";
import process from "node:process";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const MAP_PATH = path.join(ROOT, "lib", "data", "product-name-repairs.json");
const CATALOG_PATH = path.join(ROOT, "lib", "data", "catalog.json");

const log = (message) => console.log(`[name-repairs] ${message}`);

async function loadRepairs() {
  const map = JSON.parse(await fs.readFile(MAP_PATH, "utf-8"));
  return Object.entries(map)
    .map(([from, to]) => [String(from), String(to)])
    .filter(([from, to]) => from && to && from !== to)
    // Longest first: a full name is occasionally the opening words of a longer
    // one, and the longer name has to be rewritten before its prefix is.
    .sort(([a], [b]) => b.length - a.length);
}

/** Rewrite every place a product's own name is stored in the prebaked catalog. */
async function patchCatalog(repairs) {
  const payload = JSON.parse(await fs.readFile(CATALOG_PATH, "utf-8"));
  const products = Array.isArray(payload.products) ? payload.products : [];
  let touched = 0;

  const fix = (value) => {
    if (typeof value !== "string" || !value.includes("?")) return value;
    let out = value;
    for (const [from, to] of repairs) if (out.includes(from)) out = out.split(from).join(to);
    return out;
  };

  for (const product of products) {
    let changed = false;
    for (const field of ["name", "shortDescription", "description"]) {
      const before = product[field];
      const after = fix(before);
      if (after !== before) {
        product[field] = after;
        changed = true;
      }
    }
    for (const image of Array.isArray(product.images) ? product.images : []) {
      const after = fix(image.alt);
      if (after !== image.alt) {
        image.alt = after;
        changed = true;
      }
    }
    for (const variant of Array.isArray(product.variants) ? product.variants : []) {
      const after = fix(variant.name);
      if (after !== variant.name) {
        variant.name = after;
        changed = true;
      }
    }
    if (changed) touched += 1;
  }

  if (touched) {
    // Match the prebake's compact write so the diff stays a diff, not a reformat.
    await fs.writeFile(CATALOG_PATH, JSON.stringify(payload));
  }
  log(`catalog: ${touched} product(s) renamed`);
  return touched;
}

/** The storefront reads Postgres, so the same strings have to land there too. */
async function patchDatabase(sql, repairs) {
  let names = 0;
  let copy = 0;
  let alts = 0;
  let variants = 0;

  for (const [from, to] of repairs) {
    const renamed = await sql`UPDATE products SET name = ${to}, updated_at = now()
      WHERE name = ${from} RETURNING id`;
    names += renamed.length;

    for (const [column, table] of [
      ["short_description", "products"],
      ["description", "products"],
      ["alt", "product_images"],
      ["name", "product_variants"],
    ]) {
      const statement =
        column === "short_description"
          ? sql`UPDATE products SET short_description = replace(short_description, ${from}, ${to})
              WHERE short_description LIKE ${`%${from}%`} RETURNING id`
          : column === "description"
            ? sql`UPDATE products SET description = replace(description, ${from}, ${to})
                WHERE description LIKE ${`%${from}%`} RETURNING id`
            : column === "alt"
              ? sql`UPDATE product_images SET alt = replace(alt, ${from}, ${to})
                  WHERE alt LIKE ${`%${from}%`} RETURNING id`
              : sql`UPDATE product_variants SET name = replace(name, ${from}, ${to})
                  WHERE name LIKE ${`%${from}%`} RETURNING id`;
      const rows = await statement;
      if (column === "alt") alts += rows.length;
      else if (column === "name" && table === "product_variants") variants += rows.length;
      else copy += rows.length;
    }
  }

  log(`database: ${names} name(s), ${copy} description(s), ${alts} image alt(s), ${variants} variant name(s)`);
}

async function main() {
  const repairs = await loadRepairs();
  if (!repairs.length) {
    log("nothing to repair");
    return;
  }

  const dryRun = process.argv.includes("--dry-run");
  if (dryRun) log(`dry run: ${repairs.length} mapping(s) loaded`);
  else await patchCatalog(repairs);

  if (!process.env.DATABASE_URL) {
    log("DATABASE_URL is not set — the database was left untouched");
    return;
  }
  const { neon } = await import("@neondatabase/serverless");
  if (dryRun) {
    log(`dry run: would update ${repairs.length} name(s) in the database`);
    return;
  }
  await patchDatabase(neon(process.env.DATABASE_URL), repairs);
}

await main();
