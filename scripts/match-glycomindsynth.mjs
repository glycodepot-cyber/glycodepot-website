#!/usr/bin/env node
/**
 * Match the storefront catalogue against the Glyco MindSynth carbohydrate
 * catalogue and write what the build needs from the matches.
 *
 * Why this is a separate, run-by-hand step: the match is an editorial decision
 * (which of our listings is the supplier's compound, and which anomer it is),
 * not something a deploy should silently recompute. It writes three files that
 * are reviewed and committed:
 *
 *   lib/data/glycomindsynth-matches.json  product id → supplier record + prices
 *   docs/glycomindsynth-review.csv        what could not be decided, and why
 *   lib/data/product-name-repairs.json    the recovered α/β, merged in
 *
 * The match itself is by name, with the anomer position blanked on both sides,
 * because the old WordPress export turned every α/β into "?" and the supplier
 * catalogue spells the same position `a-` / `b-` / `α-` / `β-`. Two supplier
 * rows that differ only by anomer are a real ambiguity — they have different
 * CAS numbers — so such a listing is left alone and lands in the review sheet.
 *
 * Usage:
 *   node scripts/match-glycomindsynth.mjs            # write the three files
 *   node scripts/match-glycomindsynth.mjs --dry-run   # report only
 */

import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const OFFERINGS_PATH = path.join(ROOT, "docs", "glycomindsynth-products.csv");
const CATALOG_PATH = path.join(ROOT, "lib", "data", "catalog.json");
const MATCHES_PATH = path.join(ROOT, "lib", "data", "glycomindsynth-matches.json");
const REPAIRS_PATH = path.join(ROOT, "lib", "data", "product-name-repairs.json");
const REVIEW_PATH = path.join(ROOT, "docs", "glycomindsynth-review.csv");

export const VENDOR_ID = "vnd_glyco_mindsynth";

const log = (...args) => console.log("[glycomindsynth]", ...args);

/** A CSV row split on commas, honouring quoted cells. */
export function splitCsvLine(line) {
  const cells = [];
  let cell = "";
  let quoted = false;
  for (let i = 0; i < line.length; i += 1) {
    const char = line[i];
    if (quoted) {
      if (char === '"') {
        if (line[i + 1] === '"') {
          cell += '"';
          i += 1;
        } else quoted = false;
      } else cell += char;
    } else if (char === '"') quoted = true;
    else if (char === ",") {
      cells.push(cell);
      cell = "";
    } else cell += char;
  }
  cells.push(cell);
  return cells;
}

/**
 * The name with every anomeric position replaced by "~", so that
 * α-D-, β-D-, b-D-, a-D- and the destroyed "?-D-" all compare equal.
 *
 * Only a `?` that introduces a `-D-` / `-L-` anomer is substituted. Any other
 * lost character (a prime in a locant, a hyphen) is dropped from the key on
 * both sides, so a listing still matches once everything else agrees.
 */
export function anomerKey(value) {
  return String(value ?? "")
    .normalize("NFKC")
    .replace(/[αβ]/g, "~")
    .replace(/ß/g, "~")
    .replace(/\balpha\b/gi, "~")
    .replace(/\bbeta\b/gi, "~")
    .replace(/(?<![A-Za-z0-9])[ab](?=[-–—])/gi, "~")
    .replace(/(?<![A-Za-z0-9])\?(?=[-–—])/g, "~")
    .toLowerCase()
    .replace(/[^a-z0-9~]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/** The supplier occasionally writes a beta as the German ß; publish β. */
export const asAlphaBeta = (name) => String(name ?? "").replace(/ß/g, "β");

/** "1 g $176; 5 g $614; 100 g inquire" → [{ label: "1 g", usd: 176 }, …] */
export function parseOfferingPacks(cell) {
  return String(cell ?? "")
    .split(";")
    .map((piece) => piece.trim())
    .filter(Boolean)
    .map((piece) => {
      const match = piece.match(/^(.*?)\s+\$([\d.]+)$/);
      if (match) return { label: match[1].trim(), usd: Number(match[2]) };
      return { label: piece.replace(/\s+inquire$/i, "").trim(), usd: null };
    })
    .filter((pack) => pack.label);
}

export async function readOfferings() {
  const text = await fs.readFile(OFFERINGS_PATH, "utf-8");
  const [header, ...records] = text.trim().split("\n");
  const headers = splitCsvLine(header).map((name) => name.trim().toLowerCase());
  const rows = records.map((line) => {
    const cells = splitCsvLine(line);
    return Object.fromEntries(headers.map((name, index) => [name, cells[index] ?? ""]));
  });
  return rows.map((row) => ({
    id: row["product id"],
    name: asAlphaBeta(row["product name"]),
    cas: row["cas no."],
    purity: row["purity"],
    packs: parseOfferingPacks(row["pack prices"]),
    category: row["category"],
    subcategory: row["subcategory"],
    url: row["product url"],
  }));
}

const csvCell = (value) => {
  const text = String(value ?? "");
  return /[",\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
};

/** Group the supplier catalogue by anomer-insensitive name. */
export function indexOfferings(offerings) {
  const index = new Map();
  for (const offering of offerings) {
    const key = anomerKey(offering.name);
    if (!index.has(key)) index.set(key, []);
    index.get(key).push(offering);
  }
  // The supplier lists a compound once per sugar family, so the same CAS can
  // come back twice; that is one compound, not an ambiguity.
  for (const [key, list] of index) {
    index.set(key, [...new Map(list.map((item) => [item.cas || `${item.id}`, item])).values()]);
  }
  return index;
}

/**
 * Decide the fate of one catalogue listing: matched, ambiguous (the supplier
 * lists both anomers) or unknown (not in the supplier catalogue at all).
 */
export function matchProduct(product, index) {
  const candidates = index.get(anomerKey(product.name)) ?? [];
  if (candidates.length === 1) return { kind: "matched", offering: candidates[0] };
  if (candidates.length > 1) return { kind: "ambiguous", candidates };
  return { kind: "unknown" };
}

async function main() {
  const dryRun = process.argv.includes("--dry-run");
  const [offerings, catalog, repairs] = await Promise.all([
    readOfferings(),
    fs.readFile(CATALOG_PATH, "utf-8").then(JSON.parse),
    fs.readFile(REPAIRS_PATH, "utf-8").then(JSON.parse),
  ]);
  const index = indexOfferings(offerings);
  const products = Array.isArray(catalog.products) ? catalog.products : [];
  const allNames = products.map((product) => String(product.name ?? ""));

  const matches = {};
  const matchedOfferingIds = new Set();
  const review = [];
  const added = {};
  const renameCount = { repaired: 0, alreadyFine: 0 };
  let ambiguous = 0;
  let unknown = 0;

  for (const product of products) {
    const name = String(product.name ?? "");
    const result = matchProduct(product, index);
    if (result.kind === "matched") {
      const offering = result.offering;
      matchedOfferingIds.add(offering.id);
      matches[product.id] = {
        catalogNumber: offering.id,
        cas: offering.cas,
        purity: offering.purity,
        name: offering.name,
        url: offering.url,
        packs: offering.packs,
      };
      if (name !== offering.name && name.includes("?")) {
        // The supplier spells the position we lost, so this is a repair the
        // text itself proves. Names that also open a longer listing are fine:
        // repair-product-names.mjs applies the longest match first.
        if (allNames.some((other) => other !== name && other.includes(name))) {
          log(`note: "${name}" also opens a longer listing; the longest match wins`);
        }
        added[name] = offering.name;
        renameCount.repaired += 1;
      } else renameCount.alreadyFine += 1;
      continue;
    }
    if (result.kind === "ambiguous") {
      ambiguous += 1;
      review.push([
        "catalogue",
        name,
        "(lost)",
        `supplier lists ${result.candidates.length} anomers`,
        result.candidates.map((item) => `${item.name} [CAS ${item.cas || "none"}]`).join(" | "),
      ]);
      for (const item of result.candidates) matchedOfferingIds.add(item.id);
      continue;
    }
    if (name.includes("?")) {
      unknown += 1;
      review.push(["catalogue", name, "(lost)", "not in the supplier catalogue", ""]);
    }
  }

  const unlisted = offerings.filter((offering) => !matchedOfferingIds.has(offering.id));
  for (const offering of unlisted) {
    review.push([
      "supplier",
      offering.name,
      offering.cas,
      "not listed on the storefront",
      `${offering.subcategory} / ${offering.category} · ${offering.url}`,
    ]);
  }

  const matched = Object.keys(matches).length;
  log(
    `${products.length} catalogue listings read; ${matched} matched to Glyco MindSynth ` +
      `(${renameCount.repaired} names repaired, ${renameCount.alreadyFine} already spelled out); ` +
      `${ambiguous} ambiguous, ${unknown} unmatched`,
  );
  log(
    `${offerings.length} supplier compounds; ${offerings.length - unlisted.length} of them listed on the storefront, ${unlisted.length} not`,
  );

  if (dryRun) {
    log("dry run: nothing written");
    return;
  }

  const payload = {
    generatedAt: new Date().toISOString(),
    source: "https://glycomindsynth.com/carbohydrate_compounds",
    vendorId: VENDOR_ID,
    products: matches,
  };
  await fs.writeFile(MATCHES_PATH, JSON.stringify(payload, null, 2) + "\n");
  // Existing entries keep their place and new ones are appended, so a diff
  // shows exactly which names this run recovered.
  await fs.writeFile(REPAIRS_PATH, JSON.stringify({ ...repairs, ...added }, null, 2) + "\n");
  const reviewCsv = [["side", "name", "cas", "reason", "detail"], ...review]
    .map((row) => row.map(csvCell).join(","))
    .join("\n");
  await fs.writeFile(REVIEW_PATH, reviewCsv + "\n");
  log(
    `wrote ${path.relative(ROOT, MATCHES_PATH)}, ${path.relative(ROOT, REPAIRS_PATH)} ` +
      `and ${path.relative(ROOT, REVIEW_PATH)} (${review.length} rows)`,
  );
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((error) => {
    console.error("[glycomindsynth] match failed:", error instanceof Error ? error.message : error);
    process.exitCode = 1;
  });
}
