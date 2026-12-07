#!/usr/bin/env node
/**
 * Read the Synvenio carbohydrate catalogue into the two files the import uses.
 *
 * Source: https://synvenio.com/product-category/carbohydrates/ — the Carbohydrate
 * section and each of its sub-categories. Every product row carries the name,
 * the functions it is filed under, a one-line description, the lead time and a
 * pack selector with the EUR figure for each pack size. The product page itself
 * carries the chemical information: CAS number, SMILES, formula, molecular
 * weight, purity, identity method and the storage temperatures.
 *
 * Two outputs, both committed, because the importer runs in `prebuild` where it
 * must not depend on the supplier's site being up or unchanged:
 *
 *   docs/synvenio-products.csv        the human-reviewable snapshot
 *   lib/data/synvenio-catalogue.json  the records the import reads
 *
 * Re-running this script is how the data is refreshed.
 *
 * Usage:
 *   node scripts/scrape-synvenio.mjs              # write both files
 *   node scripts/scrape-synvenio.mjs --dry-run     # report only
 */

import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const CSV_PATH = path.join(ROOT, "docs", "synvenio-products.csv");
const JSON_PATH = path.join(ROOT, "lib", "data", "synvenio-catalogue.json");
const ORIGIN = "https://synvenio.com";

/** The Carbohydrate tree as the supplier files it. Root first, then children. */
export const CATEGORY_PATHS = [
  "/product-category/carbohydrates/",
  "/product-category/carbohydrates/carbohydrates-fucose/",
  "/product-category/carbohydrates/carbohydrates-glcnac-galnac/",
  "/product-category/carbohydrates/carbohydrates-glycolipids/",
  "/product-category/carbohydrates/carbohydrates-metabolic-labeling/",
  "/product-category/carbohydrates/carbohydrates-metabolic-labeling/carbohydrates-metabolic-labeling-click-probes/",
  "/product-category/carbohydrates/carbohydrates-metabolic-labeling/carbohydrates-metabolic-labeling-glcnac-galnac/",
  "/product-category/carbohydrates/carbohydrates-metabolic-labeling/carbohydrates-metabolic-labeling-mannac/",
  "/product-category/carbohydrates/carbohydrates-metabolic-labeling/carbohydrates-metabolic-labeling-sialic-acids/",
  "/product-category/carbohydrates/carbohydrates-n-glycans/",
  "/product-category/carbohydrates/carbohydrates-o-glycans/",
  "/product-category/carbohydrates/carbohydrates-proteoglycans/",
  "/product-category/carbohydrates/carbohydrates-sialic-acids/",
  "/product-category/carbohydrates/human-oligosaccharide-hmo/",
];

const HEADERS = [
  "product id",
  "product name",
  "cas no.",
  "purity",
  "pack prices",
  "categories",
  "product url",
  "structure image",
];

const decode = (text) =>
  String(text ?? "")
    .replace(/<sub>|<\/sub>|<sup>|<\/sup>/gi, "")
    .replace(/<[^>]+>/g, "")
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

async function fetchPage(url, attempt = 1) {
  const response = await fetch(url, {
    headers: { "user-agent": "Mozilla/5.0 (compatible; GlycoDepot catalogue sync)" },
  });
  if (response.status === 404) return null;
  if (!response.ok) {
    if (attempt < 3) {
      await new Promise((resolve) => setTimeout(resolve, 800 * attempt));
      return fetchPage(url, attempt + 1);
    }
    throw new Error(`${url} answered ${response.status}`);
  }
  return response.text();
}

/** Every product row on one category page, in page order. */
export function parseListingPage(html) {
  const rows = [];
  // One <tr> per product; the recommended-products table at the bottom repeats
  // the same markup, so only rows carrying a product id are kept.
  for (const chunk of String(html ?? "").split("<tr").slice(1)) {
    const id = chunk.match(/name="product_id"\s+value="(\d+)"/);
    if (!id) continue;
    const link = chunk.match(/<a class="text-blue" href="(https:\/\/synvenio\.com\/products\/[^"]+)">([^<]*)<\/a>/);
    if (!link) continue;
    const image = chunk.match(/<img[^>]*\ssrc="([^"]+)"[^>]*\salt="([^"]*)"/);
    const lead = chunk.match(/<p class="mb-1">([^<]*)<\/p>/);
    const functions = [...chunk.matchAll(/href="https:\/\/synvenio\.com\/function\/[^"]*">([^<]*)<\/a>/g)]
      .map((match) => decode(match[1]))
      .filter(Boolean);
    const packs = [];
    for (const option of chunk.matchAll(/<option data-price="([^"]*)"[^>]*>([^<]*)<\/option>/g)) {
      const euro = decode(option[1]).replace(/[^\d.,]/g, "").replace(",", ".");
      const label = decode(option[2]);
      if (!label) continue;
      const amount = Number(euro);
      packs.push({ label, eur: Number.isFinite(amount) ? amount : null });
    }
    rows.push({
      id: id[1],
      name: decode(link[2]),
      url: link[1],
      image: image ? image[1] : "",
      imageAlt: image ? decode(image[2]) : "",
      leadTime: lead ? decode(lead[1]) : "",
      functions,
      packs,
    });
  }
  return rows;
}

/** The product page's chemical information and its own structure figure. */
export function parseProductPage(html) {
  const text = String(html ?? "");
  const field = (pattern) => {
    const match = text.match(pattern);
    return match ? decode(match[1]) : "";
  };
  const description = field(/<meta name="description" content="([^"]*)"/);
  // The figure that sits in the product body, not the thumbnail in the header.
  // A few pages print a PHP warning where the URL should be, so the source has
  // to look like an uploaded image before it is believed.
  const figure = text.match(/<figure class="border rounded-lg border-blue[^"]*">\s*<img[^>]*\ssrc="([^"]+)"/);
  const figureSrc = figure && /^https:\/\/synvenio\.com\/wp-content\/uploads\/.+\.(?:png|jpe?g|webp|svg)$/i.test(figure[1]) ? figure[1] : "";
  const body = text.match(/<div class="[^"]*\bproduct-details\b[\s\S]*?<\/div>/);
  const firstParagraph = body ? body[0].match(/<p[^>]*>([\s\S]*?)<\/p>/) : null;
  return {
    cas: field(/CAS No\.?:\s*([^<]+)/),
    smiles: field(/SMILES:\s*([^<]+)/),
    formula: field(/Chemical formula:\s*([\s\S]*?)<br/),
    molecularWeight: field(/Molecular weight:\s*([\d.]+)/),
    purity: field(/Purity:\s*([^<]+)/),
    identity: field(/Identity:\s*([^<]+)/),
    shippingTemperature: field(/Shipping temperature:\s*([^<]+)/),
    storageTemperature: field(/Storage temperature:\s*([^<]+)/),
    handling: field(/Handling<\/p>\s*<p[^>]*>([\s\S]*?)<\/p>/),
    applications: field(/Applications<\/p>\s*<p[^>]*>([\s\S]*?)<\/p>/),
    summary: firstParagraph ? decode(firstParagraph[1]) : "",
    metaDescription: description,
    structureImage: figureSrc,
  };
}

/**
 * The CAS number, or nothing.
 *
 * A cell can hold two numbers (the free sugar and a salt), or the free
 * compound's number with "(unlabeled)" after it on an isotopically labelled
 * product. Neither is one identity, so neither becomes the listing's CAS.
 */
export function cleanCas(value) {
  const text = decode(value);
  return /^\d{2,7}-\d{2}-\d$/.test(text) ? text : "";
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

export async function scrape({ log = console.log, delay = 250 } = {}) {
  const byId = new Map();
  for (const categoryPath of CATEGORY_PATHS) {
    let page = 1;
    let listed = 0;
    for (;;) {
      const url = page === 1 ? `${ORIGIN}${categoryPath}` : `${ORIGIN}${categoryPath}page/${page}/`;
      const html = await fetchPage(url);
      if (!html) break;
      const rows = parseListingPage(html);
      const nextPage = `${categoryPath}page/${page + 1}/`;
      for (const row of rows) {
        const existing = byId.get(row.id);
        if (existing) {
          if (!existing.categories.includes(categoryPath)) existing.categories.push(categoryPath);
          if (!existing.packs.length && row.packs.length) existing.packs = row.packs;
          continue;
        }
        byId.set(row.id, { ...row, categories: [categoryPath] });
      }
      listed += rows.length;
      if (!html.includes(nextPage) && !html.includes(`href="${nextPage}"`)) break;
      page += 1;
      if (page > 20) break;
      await sleep(delay);
    }
    log(`${categoryPath.replace("/product-category/", "")}: ${listed}`);
  }

  const products = [...byId.values()].sort((a, b) => a.name.localeCompare(b.name));
  for (const [index, product] of products.entries()) {
    const html = await fetchPage(product.url);
    const detail = html ? parseProductPage(html) : {};
    Object.assign(product, detail);
    product.cas = cleanCas(product.cas);
    product.structureImage = detail.structureImage || product.image;
    if (!product.summary && detail.metaDescription) product.summary = detail.metaDescription;
    log(`${index + 1}/${products.length} ${product.name}${product.cas ? ` · CAS ${product.cas}` : ""}`);
    await sleep(delay);
  }

  return products;
}

export function toCsv(products) {
  const rows = products.map((product) => [
    product.id,
    product.name,
    product.cas,
    product.purity,
    product.packs.map((pack) => `${pack.label} €${pack.eur ?? "inquire"}`).join("; "),
    product.categories.map((path) => path.replace("/product-category/", "").replace(/\/$/, "")).join("; "),
    product.url,
    product.structureImage,
  ]);
  return [HEADERS, ...rows].map((row) => row.map(csvCell).join(",")).join("\n") + "\n";
}

/** The shape the importer reads: chemistry the supplier publishes, per product. */
export function toCatalogue(products) {
  return {
    generatedAt: new Date().toISOString(),
    source: `${ORIGIN}/product-category/carbohydrates/`,
    vendor: {
      id: "vnd_synvenio",
      slug: "synvenio",
      name: "Synvenio",
      legalName: "Synvenio B.V.",
      website: ORIGIN,
      country: "Netherlands",
    },
    products: products.map((product) => ({
      id: product.id,
      name: product.name,
      url: product.url,
      cas: cleanCas(product.cas),
      purity: product.purity,
      formula: product.formula,
      molecularWeight: product.molecularWeight,
      smiles: product.smiles,
      identity: product.identity,
      storageTemperature: product.storageTemperature,
      shippingTemperature: product.shippingTemperature,
      leadTime: product.leadTime,
      functions: product.functions,
      categories: product.categories,
      summary: product.summary,
      structureImage: product.structureImage,
      packs: product.packs,
    })),
  };
}

async function main() {
  const dryRun = process.argv.includes("--dry-run");
  const products = await scrape();
  const priced = products.filter((product) => product.packs.some((pack) => pack.eur !== null)).length;
  console.log(
    `[synvenio] ${products.length} compounds, ${priced} with a EUR price, ` +
      `${products.filter((product) => product.cas && product.cas !== "NA").length} with a CAS number`,
  );
  if (dryRun) {
    console.log(toCsv(products).split("\n").slice(0, 6).join("\n"));
    console.log("[synvenio] dry run: nothing written");
    return;
  }
  await fs.writeFile(CSV_PATH, toCsv(products));
  await fs.writeFile(JSON_PATH, JSON.stringify(toCatalogue(products), null, 2) + "\n");
  console.log(`[synvenio] wrote ${path.relative(ROOT, CSV_PATH)} and ${path.relative(ROOT, JSON_PATH)}`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((error) => {
    console.error("[synvenio] scrape failed:", error instanceof Error ? error.message : error);
    process.exitCode = 1;
  });
}
