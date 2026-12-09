#!/usr/bin/env node
/**
 * The shape of a Glyco MindSynth listing on the storefront.
 *
 * Glyco MindSynth publishes 511 carbohydrate compounds; 293 of them are already
 * listings on the site (matched by name, see scripts/match-glycomindsynth.mjs)
 * and 191 are not. Those 191 are added as quote-only listings by
 * scripts/import-glycomindsynth-listings.mjs, and this module is the one place
 * that decides what a row becomes:
 *
 *   name          the supplier's name with its anomer spelled out (α/β)
 *   slug          name plus `-cas-<number>`, so the CAS is in the URL and on the card
 *   variants      one per pack size the supplier quotes, with no storefront price
 *   attributes    purity, plus the two internal supplier fields (number, price)
 *   seo           title, description, focus keyword and the About copy
 *
 * Two supplier rows sharing a name but carrying different CAS numbers are two
 * products, not a duplicate: they are the α and the β of a compound whose name
 * does not say which, and the catalogue lists both because both are stocked.
 * Only an exact repeat of name *and* CAS is collapsed.
 *
 * Nothing here talks to the network or the database, so the copy can be tested
 * directly (tests/glycomindsynth-listings.test.mjs).
 */

import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { anomerKey, readOfferings } from "./match-glycomindsynth.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const CATALOG_PATH = path.join(ROOT, "lib", "data", "catalog.json");
const STRUCTURES_PATH = path.join(ROOT, "lib", "data", "glycomindsynth-structures.json");

export const ID_PREFIX = "gms_";
export const STRUCTURE_DIR = "/product-structure";

/**
 * The file name of one listing's drawing: its CAS number, or the compound name
 * when the catalogue's CAS is not a real registry number. Neither names the
 * supplier, so the URL the page serves says nothing about where it came from.
 *
 * A CAS number can answer to more than one listing — two anomers of one name,
 * the same compound under two catalogues, or one catalogue reusing a number on
 * two rows — so a name already taken gets the catalogue number appended and one
 * drawing never overwrites another.
 */
export function structureFileName(offering, { extension = "png", taken = new Set() } = {}) {
  const stem = isValidCas(offering?.cas)
    ? String(offering.cas)
    : slugify(asDisplayName(offering?.name)).slice(0, 100);
  const file = `${stem}.${extension}`;
  return taken.has(file) ? `${stem}-${String(offering?.id ?? "").trim()}.${extension}` : file;
}

/** Where the compound's structure drawing lives once scripts/fetch-glycomindsynth-structures.mjs has run. */
export const structureSrc = (offering, options) => `${STRUCTURE_DIR}/${structureFileName(offering, options)}`;

/**
 * The supplier's catalogue name as it should read on the page: the anomer it
 * writes as `a-` / `b-` becomes α / β, `ß` becomes β, and the dangling hyphen a
 * truncated catalogue name ends with is dropped. Linkage positions (`b-1,4`)
 * are left alone: only an `a-`/`b-` that introduces a D- or L- sugar is anomer.
 */
export function asDisplayName(value) {
  return String(value ?? "")
    .normalize("NFKC")
    .replace(/ß/g, "β")
    .replace(/(?<![A-Za-z0-9])[ab](?=-[DL]-)/gi, (match) => (match.toLowerCase() === "a" ? "α" : "β"))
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
export const listingId = (offering) => `${ID_PREFIX}${String(offering.id).trim()}`;

/**
 * The slug: the name, cut to 80 characters, followed by the CAS when the
 * number is real. The CAS suffix keeps two anomers of one name apart and puts
 * the number in the URL and in the card file name.
 */
export function listingSlug(offering) {
  const base = slugify(asDisplayName(offering.name)).slice(0, 80).replace(/-+$/, "");
  return `${base}${isValidCas(offering.cas) ? `-cas-${offering.cas}` : ""}`;
}

/** The pack sizes as variant labels, in the supplier's order, smallest first. */
export function listingPacks(offering) {
  const seen = new Set();
  const packs = [];
  for (const pack of Array.isArray(offering.packs) ? offering.packs : []) {
    const label = String(pack?.label ?? "").trim();
    if (!label) continue;
    const key = label.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    packs.push({ label, usd: typeof pack.usd === "number" ? pack.usd : null });
  }
  return packs;
}

/** "1 g, 5 g, 25 g and 100 g" — a sentence that reads for one pack too. */
export function packSentence(packs) {
  const labels = packs.map((pack) => pack.label);
  if (labels.length <= 1) return labels[0] ?? "";
  return `${labels.slice(0, -1).join(", ")} and ${labels.at(-1)}`;
}

const usd = (amount) => `$${Number(amount).toFixed(2)}`;

/** The internal supplier-price label, the same format the matcher writes. */
export function supplierPriceLabel(packs) {
  return packs
    .map((pack) => `${pack.usd === null ? "inquire" : usd(pack.usd)} (${pack.label})`)
    .join("; ");
}

const FAMILY = {
  Monosaccharide: { noun: "monosaccharide", categorySlug: "monosaccharides" },
  Disaccharide: { noun: "disaccharide", categorySlug: "disaccharides" },
  Trisaccharide: { noun: "trisaccharide", categorySlug: "oligosaccharides" },
};

export function familyOf(offering) {
  return FAMILY[offering.subcategory] ?? { noun: "carbohydrate", categorySlug: null };
}

/** The long About copy for one listing. Every sentence is true of the row. */
export function describeListing(offering, { packs, chemistry, name } = {}) {
  const packList = packs ?? listingPacks(offering);
  const shownName = name ?? asDisplayName(offering.name);
  const chemistryText = chemistry
    ? `Reference data: molecular formula ${chemistry.formula}, molecular weight ${chemistry.molecularWeight} g/mol, from the compound's PubChem record. `
    : "";
  const purity = String(offering.purity ?? "").trim();
  return [
    `${shownName}${isValidCas(offering.cas) ? ` (CAS ${offering.cas})` : ""} is a ${familyOf(offering).noun} ` +
      `supplied to order by GlycoDepot for laboratory research.`,
    `${purity ? `Purity ${purity} as specified. ` : ""}Supplied in ${packSentence(packList)}. ` +
      `Every quotation is confirmed against the batch on hand, and the lot-specific certificate of analysis — identity, ` +
      `purity and the analytical method behind the figure — travels with the shipment.`,
    `${chemistryText}` +
      `The catalogue name gives the stereochemistry as published, so an anomeric prefix in the name is ` +
      `part of the specification rather than a description of the pack.`,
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
export const SUPPLIER_WORDING = /glyco\s*mindsynth/i;

export function namesSupplier(stored) {
  return SUPPLIER_WORDING.test(
    `${stored?.description ?? ""} ${stored?.short_description ?? ""} ${stored?.seo_description ?? ""} ` +
      `${stored?.shortDescription ?? ""} ${stored?.seoDescription ?? ""}`,
  );
}

export function shortDescriptionFor(offering, { packs, name } = {}) {
  const packList = packs ?? listingPacks(offering);
  const purity = String(offering.purity ?? "").trim();
  return `${name ?? asDisplayName(offering.name)}${isValidCas(offering.cas) ? ` (CAS ${offering.cas})` : ""} — ` +
    `${purity ? `${purity} purity, ` : ""}${packSentence(packList)}. Quote-based pricing with a lot-specific CoA.`;
}

export function seoTitleFor(offering, { name } = {}) {
  const shownName = name ?? asDisplayName(offering.name);
  return `${shownName}${isValidCas(offering.cas) ? `, CAS ${offering.cas}` : ""} | GlycoDepot`;
}

/** Meta description: 158 characters, cut at a word, never mid-token. */
export function seoDescriptionFor(offering, { packs, name } = {}) {
  const shownName = name ?? asDisplayName(offering.name);
  const packList = packs ?? listingPacks(offering);
  const purity = String(offering.purity ?? "").trim();
  const lead = isValidCas(offering.cas) ? `CAS ${offering.cas}: ` : "";
  const text = `${lead}${shownName}. ${purity ? `${purity} pure, ` : ""}${packSentence(packList)}. ` +
    `Request a quote with a lot-specific CoA from GlycoDepot.`;
  const clean = text.replace(/\s+/g, " ").trim();
  if (clean.length <= 158) return clean;
  const cut = clean.slice(0, 158);
  const space = cut.lastIndexOf(" ");
  return `${(space > 90 ? cut.slice(0, space) : cut).replace(/[,;:.]$/, "")}…`;
}

export function focusKeywordFor(offering, { name } = {}) {
  return isValidCas(offering.cas) ? `CAS ${offering.cas}` : (name ?? asDisplayName(offering.name));
}

/** Alt text for the structure drawing: the name and the CAS, which is what an image search matches. */
export function structureAlt(offering, { name } = {}) {
  const shownName = name ?? asDisplayName(offering.name);
  return `${shownName}${isValidCas(offering.cas) ? `, CAS ${offering.cas}` : ""} — chemical structure`;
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

/**
 * The supplier rows that are not already a storefront listing.
 *
 * A row counts as carried when its name, with the anomeric position blanked,
 * matches a catalogue listing — the same rule the matcher uses, so a compound
 * whose anomer we could not settle is never imported a second time. Exact
 * repeats of name *and* CAS (the supplier's own duplicate rows) are collapsed;
 * the same name under two CAS numbers stays two listings.
 */
export function selectUnlisted(offerings, catalogueNames) {
  const carried = new Set(catalogueNames.map((name) => anomerKey(name)));
  const seen = new Set();
  const rows = [];
  for (const offering of offerings) {
    if (!anomerKey(offering.name)) continue;
    if (carried.has(anomerKey(offering.name))) continue;
    const key = `${anomerKey(offering.name)}|${isValidCas(offering.cas) ? offering.cas : ""}`;
    if (seen.has(key)) continue;
    seen.add(key);
    rows.push(offering);
  }
  return rows;
}

export async function readCatalogueNames() {
  const payload = JSON.parse(await fs.readFile(CATALOG_PATH, "utf-8"));
  const products = Array.isArray(payload.products) ? payload.products : [];
  return products.map((product) => String(product.name ?? "")).filter(Boolean);
}

export async function readListings() {
  const [offerings, names] = await Promise.all([readOfferings(), readCatalogueNames()]);
  return selectUnlisted(offerings, names);
}

/** Everything the importer writes for one supplier row, resolved once. */
export async function buildListing(offering, structures) {
  const images = structures ?? (await readStructures());
  const name = asDisplayName(offering.name);
  const packs = listingPacks(offering);
  const chemistry = isValidCas(offering.cas) ? images.chemistry[offering.cas] ?? null : null;
  const image = images.images[String(offering.id)] ?? null;
  return {
    id: listingId(offering),
    supplierId: String(offering.id),
    name,
    cas: isValidCas(offering.cas) ? offering.cas : "",
    purity: String(offering.purity ?? "").trim(),
    packs,
    categorySlug: familyOf(offering).categorySlug,
    slug: listingSlug(offering),
    attributes: {
      ...(String(offering.purity ?? "").trim() ? { Purity: String(offering.purity).trim() } : {}),
      "supplier catalog number": String(offering.id),
      ...(packs.length ? { "supplier price": supplierPriceLabel(packs) } : {}),
    },
    shortDescription: shortDescriptionFor(offering, { packs, name }),
    description: describeListing(offering, { packs, chemistry, name }),
    seoTitle: seoTitleFor(offering, { name }),
    seoDescription: seoDescriptionFor(offering, { packs, name }),
    focusKeyword: focusKeywordFor(offering, { name }),
    image: image ? { src: image.src ?? structureSrc(offering.id), alt: structureAlt(offering, { name }), source: image.source ?? "pubchem" } : null,
  };
}
