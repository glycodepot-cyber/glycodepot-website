#!/usr/bin/env node
/**
 * The shape of a Synvenio listing on the storefront.
 *
 * Synvenio publishes 51 products in its Carbohydrate section. This module is the
 * one place that decides what one of them becomes:
 *
 *   name          the supplier's catalogue name, as published
 *   slug          name plus `-cas-<number>`, so the CAS is in the URL and the card
 *   variants      one per pack size Synvenio sells, with no storefront price
 *   attributes    purity and storage, plus the two internal supplier fields
 *   seo           title, description, focus keyword and the About copy
 *
 * Two products are never imported twice. A row is carried when the storefront
 * already lists the same name, or when its CAS number is already on a listing
 * there — Synvenio's shorthand (`P-GalNAc`) and the catalogue's chemical name
 * (`b-D-galactosaminepentaacetate, CAS:76375-60-5`) are the same compound, and
 * the CAS is what proves it. A row with neither a CAS nor a formula is not a
 * single compound (`Click reagents` is a landing entry), so it is not imported.
 *
 * Nothing here talks to the network or the database, so the copy can be tested
 * directly (tests/synvenio-listings.test.mjs).
 */

import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const CATALOGUE_PATH = path.join(ROOT, "lib", "data", "catalog.json");
const SUPPLIER_PATH = path.join(ROOT, "lib", "data", "synvenio-catalogue.json");
const STRUCTURES_PATH = path.join(ROOT, "lib", "data", "synvenio-structures.json");

export const ID_PREFIX = "syn_";
export const STRUCTURE_DIR = "/product-structure";
export const CARD_SRC_PREFIX = "/product-image";

export const cardSrc = (slug) => `${CARD_SRC_PREFIX}/${slug}.png`;

/** The supplier's catalogue name as it should read on the page. */
export function asDisplayName(value) {
  return String(value ?? "")
    .normalize("NFKC")
    .replace(/ß/g, "β")
    .replace(/\s+/g, " ")
    .replace(/[\s,;:-]+$/, "")
    .trim();
}

/** True when a CAS number's check digit matches, so it is a real registry number. */
export function isValidCas(cas) {
  if (!/^\d{2,7}-\d{2}-\d$/.test(String(cas ?? ""))) return false;
  const digits = String(cas).replace(/-/g, "");
  const body = digits.slice(0, -1).split("").reverse();
  const sum = body.reduce((acc, digit, index) => acc + (index + 1) * Number(digit), 0);
  return sum % 10 === Number(digits.at(-1));
}

export const slugify = (value) =>
  String(value ?? "")
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");

/** The product id: one per supplier catalogue row, stable across rebuilds. */
export const listingId = (product) => `${ID_PREFIX}${String(product.id).trim()}`;

/** The slug: the name, cut to 80 characters, followed by the CAS when it is real. */
export function listingSlug(product) {
  const base = slugify(asDisplayName(product.name)).slice(0, 80).replace(/-+$/, "");
  return `${base}${isValidCas(product.cas) ? `-cas-${product.cas}` : ""}`;
}

/**
 * A row worth listing: it names one compound. The one entry that names none —
 * "Click reagents", with no CAS, no formula and no weight — is a landing page
 * for a family, not a product.
 */
export function isCompound(product) {
  return Boolean(String(product?.formula ?? "").trim() || isValidCas(product?.cas));
}

/** The pack sizes as variant labels, in the supplier's order, with the EUR figure. */
export function listingPacks(product) {
  const seen = new Set();
  const packs = [];
  for (const pack of Array.isArray(product?.packs) ? product.packs : []) {
    const label = String(pack?.label ?? "").trim();
    if (!label) continue;
    const key = label.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    packs.push({ label, eur: typeof pack.eur === "number" ? pack.eur : null });
  }
  return packs;
}

/** "1 mg, 5 mg, 10 mg and 25 mg" — a sentence that reads for one pack too. */
export function packSentence(packs) {
  const labels = packs.map((pack) => pack.label);
  if (labels.length <= 1) return labels[0] ?? "";
  return `${labels.slice(0, -1).join(", ")} and ${labels.at(-1)}`;
}

const euro = (amount) => `€${Number(amount).toFixed(2)}`;

/** The internal supplier-price label, in the format the other fills use. */
export function supplierPriceLabel(packs) {
  return packs
    .map((pack) => `${pack.eur === null ? "inquire" : euro(pack.eur)} (${pack.label})`)
    .join("; ");
}

/**
 * The storefront category, taken from the supplier's own filing.
 *
 * Ordered most specific first: a product filed under both Metabolic labelling
 * and Sialic acids belongs with the labels, and one filed under HMO belongs with
 * the human milk oligosaccharides whatever else it also carries.
 */
const CATEGORY_BY_PATH = [
  ["human-oligosaccharide-hmo", "oligosaccharides"],
  ["carbohydrates-n-glycans", "n-glycans"],
  ["carbohydrates-o-glycans", "oligosaccharides"],
  ["carbohydrates-glycolipids", "glycolipid-oligosaccharides"],
  ["carbohydrates-sialic-acids", "monosaccharides"],
  ["carbohydrates-fucose", "monosaccharides"],
  ["carbohydrates-glcnac-galnac", "monosaccharides"],
  ["carbohydrates-proteoglycans", "glycosaminoglycans-gags"],
  ["carbohydrates-metabolic-labeling", "building-blocks"],
];

/**
 * The one compound Synvenio files at the root of the section and nowhere else.
 * A galactobiose is by definition two galactose units, so the patient name is
 * the classification; nothing about the structure is being guessed.
 */
const ROOT_ONLY_CATEGORY = {
  "1,3-β-Galactobiose": "disaccharides",
};

/**
 * Where the first build of this fill put a listing: Synvenio's own tree, mapped
 * one-to-one. It is kept apart from the rule below because a listing already in
 * the database has to be recognised at the category it actually sits in, even
 * after this mapping changes.
 */
const PREVIOUS_CATEGORY_BY_PATH = [
  ["human-oligosaccharide-hmo", "human-milk-oligosaccharides"],
  ["carbohydrates-n-glycans", "n-glycans"],
  ["carbohydrates-o-glycans", "oligosaccharides"],
  ["carbohydrates-glycolipids", "glycolipid-oligosaccharides"],
  ["carbohydrates-sialic-acids", "monosaccharides"],
  ["carbohydrates-fucose", "monosaccharides"],
  ["carbohydrates-glcnac-galnac", "monosaccharides"],
  ["carbohydrates-proteoglycans", "glycosaminoglycans-gags"],
  ["carbohydrates-metabolic-labeling", "building-blocks"],
];

const matchPath = (product, table) => {
  const paths = (Array.isArray(product?.categories) ? product.categories : []).map((entry) =>
    String(entry).replace("/product-category/", "").replace(/\/$/, ""),
  );
  for (const [needle, slug] of table) {
    if (paths.some((entry) => entry === needle || entry.endsWith(`/${needle}`))) return slug;
  }
  return null;
};

/** The category the previous build gave this listing, or null. */
export function previousCategorySlugFor(product) {
  return matchPath(product, PREVIOUS_CATEGORY_BY_PATH) ?? ROOT_ONLY_CATEGORY[asDisplayName(product?.name)] ?? null;
}

/** Where Synvenio itself files the product, mapped onto a storefront category. */
export function supplierCategorySlugFor(product) {
  return matchPath(product, CATEGORY_BY_PATH) ?? ROOT_ONLY_CATEGORY[asDisplayName(product?.name)] ?? null;
}

/**
 * A bioorthogonal handle: an azide (`…Az`, `9Az`, `6Az`), an alkyne (`…Alk`), a
 * strained trans-cyclooctene (`TCO`) or a biotin affinity tag. A diazirine shows
 * up as `DAz` and is caught by the azide test. These are the reagents that make
 * a sugar visible or conjugatable, so they are filed as labelling reagents
 * whatever else their name carries.
 */
const LABELLING_HANDLE = /Az|Alk|TCO|Biotin/;

/** A sugar whose hydroxyls or amine are carried as a synthesis protecting group. */
const PROTECTED_SUGAR = /^P-|^Bn|NPoc|TFA/;

/**
 * The storefront category, decided by what the compound is:
 *
 *   labelling reagents   azide, alkyne, TCO and biotin handles
 *   building blocks      protected sugars (per-O-acetyl `P-`, benzyl `Bn-`,
 *                        `NPoc`- and `TFA`-protected amines)
 *   free sugars          by size, from the family Synvenio files them in
 *
 * Synvenio's own filing is used only for the last group, where it settles which
 * free sugar family a compound belongs to; it is not used to place the reagents,
 * because it files a peracetylated label under the glycans it labels.
 */
export function categorySlugFor(product) {
  const name = asDisplayName(product?.name);
  if (LABELLING_HANDLE.test(name)) return "labelling-reagents";
  if (PROTECTED_SUGAR.test(name)) return "building-blocks";
  return supplierCategorySlugFor(product);
}

/** The role the supplier files the product under, with the article it takes. */
export function roleSentence(product) {
  const functions = (Array.isArray(product?.functions) ? product.functions : [])
    .map((entry) => String(entry).trim())
    .filter(Boolean);
  if (!functions.length) return "a carbohydrate reagent";
  const listed = functions.map((entry) => entry.toLowerCase());
  const joined = listed.length === 1 ? listed[0] : `${listed.slice(0, -1).join(", ")} and ${listed.at(-1)}`;
  // "an internal standard", "a metabolic label" — the article follows the sound.
  return `${/^[aeiou]/i.test(joined) ? "an" : "a"} ${joined}`;
}

const sentence = (text) => {
  const clean = String(text ?? "").trim().replace(/\s+/g, " ");
  if (!clean) return "";
  return /[.!?]$/.test(clean) ? clean : `${clean}.`;
};

/** The long About copy for one listing. Every sentence is true of the row. */
export function describeListing(product, { packs, chemistry, name } = {}) {
  const shownName = name ?? asDisplayName(product.name);
  const packList = packs ?? listingPacks(product);
  const cas = isValidCas(product.cas) ? product.cas : "";
  const purity = String(product.purity ?? "").trim();
  const storage = String(product.storageTemperature ?? "").trim();
  const lead = String(product.leadTime ?? "").trim();
  const chemistryText = chemistry
    ? `Reference data: molecular formula ${chemistry.formula}, molecular weight ${chemistry.molecularWeight} g/mol, from the compound's PubChem record. `
    : "";
  return [
    `${shownName}${cas ? ` (CAS ${cas})` : ""} is ${roleSentence(product)}, ` +
      `supplied to order by GlycoDepot for laboratory research.` +
      (String(product.summary ?? "").trim() ? ` The catalogue describes it as: “${sentence(product.summary)}”` : ""),
    `${purity ? `Purity ${purity} as specified. ` : ""}Supplied in ${packSentence(packList)}. ` +
      `Every quotation is confirmed against the batch on hand, and the lot-specific certificate of analysis — ` +
      `identity, purity and the analytical method behind the figure — travels with the shipment.`,
    `${chemistryText}` +
      `The catalogue name carries the chemistry as published, so an abbreviation in it is part ` +
      `of the specification rather than a description of the pack.`,
    (lead || storage
      ? `${lead ? `Ships in ${lead}` : "Supplied to order"}` +
        `${storage ? `; storage guidance for the product is ${storage}` : ""}. ` +
        `Confirm both against the lot documentation before the material is booked in. `
      : "") +
      `Pricing is by quotation instead of a list price: the pack you need and the batch on the shelf both move the figure. ` +
      `Ask for the pack size you want and GlycoDepot comes back with price, lead time and the CoA for that lot.`,
    `For research use only. Not for human or veterinary diagnostic or therapeutic use.`,
  ].join("\n\n");
}

/**
 * Supplier identity is internal: no customer-visible string names the supplier.
 * True when a stored row's copy still does, so the importer can rewrite it from
 * the builder above. Copy that no longer names the supplier — including copy
 * edited in the admin form — is left untouched.
 */
export const SUPPLIER_WORDING = /synvenio/i;

export function namesSupplier(stored) {
  return SUPPLIER_WORDING.test(
    `${stored?.description ?? ""} ${stored?.short_description ?? ""} ${stored?.seo_description ?? ""} ` +
      `${stored?.shortDescription ?? ""} ${stored?.seoDescription ?? ""}`,
  );
}

export function shortDescriptionFor(product, { packs, name } = {}) {
  const packList = packs ?? listingPacks(product);
  const purity = String(product.purity ?? "").trim();
  const cas = isValidCas(product.cas) ? product.cas : "";
  const role = (Array.isArray(product.functions) ? product.functions : [])
    .map((entry) => String(entry).trim())
    .filter(Boolean)
    .slice(0, 2)
    .join(", ")
    .toLowerCase();
  const summary = sentence(product.summary);
  return (
    `${name ?? asDisplayName(product.name)}${cas ? ` (CAS ${cas})` : ""} — ` +
    `${summary || (role ? `${role}.` : "")} ` +
    `${purity ? `${purity} purity, ` : ""}${packSentence(packList)}. Quote-based pricing with a lot-specific CoA.`
  )
    .replace(/\s+/g, " ")
    .trim();
}

export function seoTitleFor(product, { name } = {}) {
  const shownName = name ?? asDisplayName(product.name);
  return `${shownName}${isValidCas(product.cas) ? `, CAS ${product.cas}` : ""} | GlycoDepot`;
}

/** Meta description: 158 characters, cut at a word, never mid-token. */
export function seoDescriptionFor(product, { packs, name } = {}) {
  const shownName = name ?? asDisplayName(product.name);
  const packList = packs ?? listingPacks(product);
  const purity = String(product.purity ?? "").trim();
  const lead = isValidCas(product.cas) ? `CAS ${product.cas}: ` : "";
  const text =
    `${lead}${shownName}. ${purity ? `${purity} pure, ` : ""}${packSentence(packList)}. ` +
    `Request a quote with a lot-specific CoA from GlycoDepot.`;
  const clean = text.replace(/\s+/g, " ").trim();
  if (clean.length <= 158) return clean;
  const cut = clean.slice(0, 158);
  const space = cut.lastIndexOf(" ");
  return `${(space > 90 ? cut.slice(0, space) : cut).replace(/[,;:.]$/, "")}…`;
}

export function focusKeywordFor(product, { name } = {}) {
  return isValidCas(product.cas) ? `CAS ${product.cas}` : (name ?? asDisplayName(product.name));
}

/** Alt text for the structure drawing: the name and the CAS, which is what an image search matches. */
export function structureAlt(product, { name } = {}) {
  const shownName = name ?? asDisplayName(product.name);
  return `${shownName}${isValidCas(product.cas) ? `, CAS ${product.cas}` : ""} — chemical structure`;
}

/**
 * The file name of one listing's drawing: its CAS number, or the compound name
 * when the catalogue's CAS is not a real registry number. Neither names the
 * supplier, so the URL the page serves says nothing about where it came from.
 *
 * A CAS number can answer to more than one listing — the same compound under two
 * catalogues, or one catalogue reusing a number on two rows — so a name already
 * taken gets the catalogue number appended and one drawing never overwrites
 * another.
 */
export function structureFileName(product, { extension = "png", taken = new Set() } = {}) {
  const stem = isValidCas(product?.cas)
    ? String(product.cas)
    : slugify(asDisplayName(product?.name)).slice(0, 100);
  const file = `${stem}.${extension}`;
  return taken.has(file) ? `${stem}-${String(product?.id ?? "").trim()}.${extension}` : file;
}

export const structureSrc = (product, options) => `${STRUCTURE_DIR}/${structureFileName(product, options)}`;

/** The drawing an earlier run recorded for this listing, or null. */
export const structureSrcFor = (manifest, product) => manifest?.images?.[String(product.id)]?.src ?? null;

export async function readSupplierCatalogue() {
  const payload = JSON.parse(await fs.readFile(SUPPLIER_PATH, "utf-8"));
  return Array.isArray(payload.products) ? payload.products : [];
}

export async function readStructures() {
  try {
    const payload = JSON.parse(await fs.readFile(STRUCTURES_PATH, "utf-8"));
    return {
      images: payload && typeof payload.images === "object" ? payload.images : {},
      chemistry: payload && typeof payload.chemistry === "object" ? payload.chemistry : {},
    };
  } catch {
    // No drawings fetched yet: the listings still import, on their branded card.
    return { images: {}, chemistry: {} };
  }
}

/** Every name the storefront already lists, plus every CAS it already carries. */
export async function readCatalogue() {
  const payload = JSON.parse(await fs.readFile(CATALOGUE_PATH, "utf-8"));
  const products = Array.isArray(payload.products) ? payload.products : [];
  return {
    names: products.map((product) => String(product.name ?? "")).filter(Boolean),
    slugs: products.map((product) => String(product.slug ?? "")).filter(Boolean),
    text: products
      .map((product) => `${product.name ?? ""} ${product.slug ?? ""}`)
      .filter(Boolean),
  };
}

const norm = (value) =>
  String(value ?? "")
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();

/**
 * True when the storefront already lists this supplier row.
 *
 * Two evidence paths, and either is enough: the same name (allowing for a
 * catalogue name that runs on with its residue chain or its CAS), or the same
 * CAS number anywhere in an existing name or slug.
 */
export function isCarried(product, catalogue) {
  const name = norm(asDisplayName(product.name));
  if (name) {
    for (const existing of catalogue.names) {
      const other = norm(existing);
      if (!other) continue;
      if (other === name) return true;
      // "3'-Galactosyllactose , b-D-Gal-(1→3)-…": the same compound, spelled out.
      const rest = existing.trim().slice(asDisplayName(product.name).trim().length).trimStart();
      if (other.startsWith(`${name} `) && /^[,;(]/.test(rest)) return true;
    }
  }
  if (isValidCas(product.cas)) {
    const cas = product.cas;
    if (catalogue.text.some((entry) => entry.includes(cas))) return true;
  }
  return false;
}

/** The supplier rows that are not already a storefront listing. */
export function selectUnlisted(products, catalogue) {
  const seen = new Set();
  const rows = [];
  for (const product of products) {
    if (!isCompound(product)) continue;
    // A listing with no category has no page on this storefront — the product
    // route hangs off its category — so it waits rather than shipping a 404.
    if (!categorySlugFor(product)) continue;
    if (isCarried(product, catalogue)) continue;
    const slug = listingSlug(product);
    if (seen.has(slug)) continue;
    seen.add(slug);
    rows.push(product);
  }
  return rows;
}

export async function readListings() {
  const [products, catalogue] = await Promise.all([readSupplierCatalogue(), readCatalogue()]);
  return selectUnlisted(products, catalogue);
}

/** Everything the importer writes for one supplier row, resolved once. */
export async function buildListing(product, structures) {
  const store = structures ?? (await readStructures());
  const name = asDisplayName(product.name);
  const packs = listingPacks(product);
  const chemistry = isValidCas(product.cas) ? store.chemistry[product.cas] ?? null : null;
  const image = store.images[String(product.id)] ?? null;
  const purity = String(product.purity ?? "").trim();
  const storage = String(product.storageTemperature ?? "").trim();
  return {
    id: listingId(product),
    supplierId: String(product.id),
    name,
    cas: isValidCas(product.cas) ? product.cas : "",
    purity,
    packs,
    categorySlug: categorySlugFor(product),
    previousCategorySlug: previousCategorySlugFor(product),
    slug: listingSlug(product),
    attributes: {
      ...(purity ? { Purity: purity } : {}),
      ...(storage ? { Storage: storage } : {}),
      "supplier catalog number": String(product.id),
      ...(packs.length ? { "supplier price": supplierPriceLabel(packs) } : {}),
    },
    shortDescription: shortDescriptionFor(product, { packs, name }),
    description: describeListing(product, { packs, chemistry, name }),
    seoTitle: seoTitleFor(product, { name }),
    seoDescription: seoDescriptionFor(product, { packs, name }),
    focusKeyword: focusKeywordFor(product, { name }),
    image: image
      ? { src: image.src ?? structureSrcFor(store, product), alt: structureAlt(product, { name }), source: image.source ?? "supplier" }
      : null,
  };
}
