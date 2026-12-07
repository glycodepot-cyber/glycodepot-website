#!/usr/bin/env node
/**
 * Read the Glyco MindSynth carbohydrate catalogue into a CSV the import can use.
 *
 * Source: https://glycomindsynth.com/carbohydrate_compounds — the Carbohydrate
 * section, split into monosaccharides, disaccharides and trisaccharides for
 * each sugar family. Each listing row carries the CAS number, the compound
 * name (with the anomer spelled `a-` / `b-`), a purity and a pricing popup with
 * the USD figure for each pack size.
 *
 * Why the CSV is committed: the importer runs in `prebuild`, where it must not
 * depend on the supplier's site being up, slow or unchanged. Re-running this
 * script is how the data is refreshed.
 *
 * Usage:
 *   node scripts/scrape-glycomindsynth.mjs            # write docs/glycomindsynth-products.csv
 *   node scripts/scrape-glycomindsynth.mjs --dry-run   # print what would be written
 */

import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const OUT_PATH = path.join(ROOT, "docs", "glycomindsynth-products.csv");
const ORIGIN = "https://glycomindsynth.com";

// The Carbohydrate section's sugar families, as the supplier lists them.
const CATEGORIES = [
  "Sialic acid",
  "Glucosamine",
  "Galactosamine",
  "Mannose",
  "Galactose",
  "Glucose",
  "Iduronic Acid",
  "Glucoronic Acid",
  "Galactutonic Acid",
  "Fucose",
  "Xylose",
  "Arabinose",
  "Ribose",
];
const SUBCATEGORIES = ["Monosaccharide", "Disaccharide", "Trisaccharide"];

const HEADERS = [
  "product id",
  "product name",
  "cas no.",
  "purity",
  "pack prices",
  "category",
  "subcategory",
  "product url",
  "structure image",
];

const decode = (text) =>
  String(text ?? "")
    .replace(/&#(\d+);/g, (_, code) => String.fromCodePoint(Number(code)))
    .replace(/&#x([0-9a-f]+);/gi, (_, code) => String.fromCodePoint(parseInt(code, 16)))
    .replace(/&amp;/g, "&")
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&nbsp;/g, " ")
    .replace(/\s+/g, " ")
    .trim();

const csvCell = (value) => {
  const text = String(value ?? "");
  return /[",\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
};

async function fetchPage(url) {
  const response = await fetch(url, {
    headers: { "user-agent": "Mozilla/5.0 (compatible; GlycoDepot catalogue sync)" },
  });
  if (!response.ok) throw new Error(`${url} answered ${response.status}`);
  return response.text();
}

/**
 * One listed compound. The pricing lives in a Bootstrap modal inside the same
 * table row, one form per pack size, in `value=… name=…` attribute order.
 */
export function parseListingRow(chunk) {
  const packs = [];
  const seen = new Set();
  for (const match of chunk.matchAll(/value="(\d+)"\s+name="quantity\[\]"/g)) {
    const window = chunk.slice(match.index, match.index + 1200);
    const unit = window.match(/value="([^"]*)"\s+name="product_unit\[\]"/);
    const price = window.match(/value="([^"]*)"\s+name="usd_price\[\]"/);
    if (!unit || !price || !unit[1].trim()) continue;
    const label = `${match[1]} ${unit[1].trim()}`;
    if (seen.has(label)) continue;
    seen.add(label);
    // "$ Inquiry" is the supplier's ask-us entry, not a figure.
    const usd = Number(price[1]);
    packs.push({ label, usd: Number.isFinite(usd) ? usd : null });
  }
  return packs;
}

/** Every compound on one sub-category page, in page order. */
export function parsePage(html, { category, subcategory }) {
  const rowStarts = [];
  const pattern =
    /<th\s*[^>]*>([^<]*)<\/th>\s*<td[^>]*>\s*<a href="https:\/\/glycomindsynth\.com\/product_detail\/(\d+)\/[^"]*"[^>]*>([\s\S]*?)<\/a>/g;
  for (const match of html.matchAll(pattern)) {
    rowStarts.push({
      index: match.index,
      cas: decode(match[1]),
      id: match[2],
      name: decode(match[3]),
    });
  }

  return rowStarts.map((row, index) => {
    const end = index + 1 < rowStarts.length ? rowStarts[index + 1].index : html.length;
    const chunk = html.slice(row.index, end);
    const purity = chunk.match(/<td style="width:8%">([\s\S]*?)<\/td>/);
    const image = chunk.match(/<img src="([^"]+)"/);
    return {
      id: row.id,
      name: row.name,
      cas: row.cas === "N.A" ? "" : row.cas,
      purity: purity ? decode(purity[1]) : "",
      packs: parseListingRow(chunk),
      category,
      subcategory,
      url: `${ORIGIN}/product_detail/${row.id}/${encodeURIComponent(subcategory)}`,
      image: image ? image[1] : "",
    };
  });
}

export async function scrape({ log = console.log } = {}) {
  const offerings = [];
  for (const category of CATEGORIES) {
    for (const subcategory of SUBCATEGORIES) {
      const url = `${ORIGIN}/carb_sub_cat_list/${encodeURIComponent(subcategory)}/${encodeURIComponent(category)}`;
      const html = await fetchPage(url);
      const rows = parsePage(html, { category, subcategory });
      offerings.push(...rows);
      log(`${subcategory} / ${category}: ${rows.length}`);
    }
  }

  // A compound can be filed under more than one sugar family; the first row wins
  // so the import matches on a stable catalogue id.
  const byId = new Map();
  for (const offering of offerings) if (!byId.has(offering.id)) byId.set(offering.id, offering);

  const rows = [...byId.values()].map((offering) => [
    offering.id,
    offering.name,
    offering.cas,
    offering.purity,
    offering.packs
      .map((pack) => (pack.usd === null ? `${pack.label} inquire` : `${pack.label} $${pack.usd}`))
      .join("; "),
    offering.category,
    offering.subcategory,
    offering.url,
    offering.image,
  ]);
  return { rows, offerings };
}

export function toCsv(rows) {
  return [HEADERS, ...rows].map((row) => row.map(csvCell).join(",")).join("\n") + "\n";
}

async function main() {
  const dryRun = process.argv.includes("--dry-run");
  const { rows, offerings } = await scrape();
  const csv = toCsv(rows);
  const priced = offerings.filter((offering) => offering.packs.some((pack) => pack.usd !== null)).length;
  console.log(
    `[glycomindsynth] ${rows.length} compounds, ${priced} with a USD price, ` +
      `${offerings.filter((offering) => offering.cas).length} with a CAS number`,
  );
  if (dryRun) {
    console.log(csv.split("\n").slice(0, 6).join("\n"));
    console.log("[glycomindsynth] dry run: nothing written");
    return;
  }
  await fs.writeFile(OUT_PATH, csv);
  console.log(`[glycomindsynth] wrote ${path.relative(ROOT, OUT_PATH)}`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((error) => {
    console.error("[glycomindsynth] scrape failed:", error instanceof Error ? error.message : error);
    process.exitCode = 1;
  });
}
