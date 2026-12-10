#!/usr/bin/env node
/**
 * The shape of a Ruixi Biotech nucleotide-sugar listing on the storefront.
 *
 * Ruixi publishes a family of nucleotide sugars. This module holds the eleven
 * compounds from it that the catalogue did not yet carry — the UDP-sugars first,
 * then the GDP- and CDP-sugars found by the full-catalogue scan — and is the one
 * place that decides what one of them becomes:
 *
 *   name          the compound name, which is also how the catalogue names them
 *   slug          the name, plus `-cas-<number>` when a real CAS is known
 *   variants      one per pack size the supplier quotes, with no storefront price
 *   attributes    purity, plus the two internal supplier fields (numbers, price)
 *   seo           title, description, focus keyword and the About copy
 *
 * The copy follows the same template as the Glyco MindSynth listings
 * (scripts/glycomindsynth-listings.mjs), so a nucleotide sugar reads like the
 * rest of the catalogue: white-label, quote-only, with the lot's CoA named.
 *
 * Supplier identity is internal: no customer-visible string names the supplier.
 * Prices go into the internal "supplier price" attribute, which
 * lib/seo/product-text.ts filters out of every page and lib/vendors drafts from.
 *
 * Nothing here talks to the network or the database, so the copy can be tested
 * directly (tests/ruixi-listings.test.mjs).
 */

import { STRUCTURE_DIR, cardSrc, isValidCas, slugify } from "./synvenio-listings.mjs";

export const ID_PREFIX = "rxi_";
export const CATEGORY_SLUG = "sugar-nucleotides";

/**
 * One entry per compound. Where two catalogue rows turned out to be the same
 * compound under two numbers, both numbers are kept on the one listing and the
 * pack sizes from both rows are merged, so nothing quoted is lost.
 */
export const PRODUCTS = [
  {
    key: "R-R-0219",
    name: "UDP-mannose",
    cas: "",
    purity: ">90%",
    catalogs: ["R-R-0219", "R-C-7162"],
    packs: [{ label: "10 mg", usd: 1000 }],
    image: null,
  },
  {
    key: "R-R-0220",
    name: "UDP-fucose",
    cas: "",
    purity: ">90%",
    catalogs: ["R-R-0220", "R-C-7163"],
    packs: [
      { label: "5 mg", usd: 735 },
      { label: "10 mg", usd: 950 },
    ],
    image: "udp-fucose.png",
  },
  {
    key: "R-R-0245",
    name: "UDP-glucosamine",
    cas: "",
    purity: ">90%",
    catalogs: ["R-R-0245"],
    packs: [{ label: "10 mg", usd: 550 }],
    image: "udp-glucosamine.png",
  },
  {
    key: "R-C-7161",
    name: "UDP-6-biotinyl-GlcNAc",
    cas: "",
    purity: ">90%",
    catalogs: ["R-C-7161"],
    packs: [{ label: "10 mg", usd: 980 }],
    image: null,
  },
  {
    key: "R-C-7113",
    name: "UDP-2-allyl-GlcNAc",
    cas: "",
    purity: "",
    catalogs: ["R-C-7113"],
    packs: [{ label: "10 mg", usd: 950 }],
    image: null,
  },
  {
    key: "R-L-037",
    name: "UDP-L-arabinose",
    cas: "",
    purity: ">90%",
    catalogs: ["R-L-037"],
    packs: [{ label: "10 mg", usd: 985 }],
    image: null,
  },
  {
    key: "R-R-0070",
    name: "UDP-6-azido-glucose",
    cas: "537039-67-1",
    purity: ">90%",
    catalogs: ["R-R-0070"],
    packs: [
      { label: "5 mg", usd: 385 },
      { label: "10 mg", usd: 580 },
      { label: "20 mg", usd: 1045 },
    ],
    image: null,
  },
  {
    key: "R-R-0226",
    name: "GDP-L-galactose",
    cas: "",
    purity: ">90%",
    catalogs: ["R-R-0226"],
    packs: [{ label: "4 mg", usd: 410 }],
    image: null,
  },
  {
    key: "R-R-0266",
    name: "GDP-4-keto-6-deoxymannose",
    cas: "18186-48-6",
    purity: ">90%",
    catalogs: ["R-R-0266"],
    packs: [{ label: "10 mg", usd: 630 }],
    image: null,
  },
  {
    key: "R-C-7539",
    name: "GDP-glucose",
    cas: "103301-72-0",
    purity: "",
    catalogs: ["R-C-7539"],
    packs: [
      { label: "10 mg", usd: 620 },
      { label: "25 mg", usd: 965 },
    ],
    image: null,
  },
  {
    key: "R-C-7540",
    name: "CDP-glucose",
    cas: "102601-30-9",
    purity: "",
    catalogs: ["R-C-7540"],
    packs: [
      { label: "10 mg", usd: 625 },
      { label: "25 mg", usd: 960 },
    ],
    image: null,
  },
];

const usd = (amount) => `$${Number(amount).toFixed(2)}`;

/** The internal price label, in the same format as the other catalogue fills. */
export const supplierPriceLabel = (packs) =>
  packs.map((pack) => `${usd(pack.usd)} (${pack.label})`).join("; ");

export const supplierCatalogLabel = (product) => (product.catalogs ?? []).join("; ");

/** "10 mg" or "5 mg and 10 mg" — a sentence that reads for one pack too. */
export function packSentence(packs) {
  const labels = packs.map((pack) => pack.label);
  if (labels.length <= 1) return labels[0] ?? "";
  return `${labels.slice(0, -1).join(", ")} and ${labels.at(-1)}`;
}

/** What the compound is, in one word, for the first line of the About copy. */
export const FAMILY_NOUN = "nucleotide sugar";

/** The slug: the compound name, plus the CAS number when one is real. */
export const listingSlug = (product) =>
  `${slugify(product.name).slice(0, 80).replace(/-+$/, "")}${isValidCas(product.cas) ? `-cas-${product.cas}` : ""}`;

/** The public URL of the compound's drawing, or null when none was published. */
export const structureSrc = (product) => (product.image ? `${STRUCTURE_DIR}/${product.image}` : null);

export const structureAlt = (product) =>
  `${product.name}${isValidCas(product.cas) ? `, CAS ${product.cas}` : ""} — chemical structure`;

export function attributesFor(product) {
  return {
    ...(product.purity ? { Purity: product.purity } : {}),
    "supplier catalog number": supplierCatalogLabel(product),
    "supplier price": supplierPriceLabel(product.packs),
  };
}

/** The long About copy for one listing. Every sentence is true of the row. */
export function describeListing(product, { packs } = {}) {
  const packList = packs ?? product.packs;
  const purity = String(product.purity ?? "").trim();
  return [
    `${product.name}${isValidCas(product.cas) ? ` (CAS ${product.cas})` : ""} is a ${FAMILY_NOUN} ` +
      `supplied to order by GlycoDepot for laboratory research.`,
    `${purity ? `Purity ${purity} as specified. ` : ""}Supplied in ${packSentence(packList)}. ` +
      `Every quotation is confirmed against the batch on hand, and the lot-specific certificate of analysis — identity, ` +
      `purity and the analytical method behind the figure — travels with the shipment.`,
    `The catalogue name is the compound's short name, so an abbreviation in it is ` +
      `part of the specification rather than a description of the pack.`,
    `Pricing is by quotation instead of a list price: the pack you need and the batch on the shelf both move the figure. ` +
      `Ask for the pack size you want and GlycoDepot comes back with price, lead time and the CoA for that lot.`,
    `For research use only. Not for human or veterinary diagnostic or therapeutic use.`,
  ].join("\n\n");
}

/**
 * Supplier identity is internal: no customer-visible string names the supplier.
 * True when a stored row's copy still does, so the importer can rewrite it.
 */
export const SUPPLIER_WORDING = /ruixi/i;

export function namesSupplier(stored) {
  return SUPPLIER_WORDING.test(
    `${stored?.description ?? ""} ${stored?.short_description ?? ""} ${stored?.seo_description ?? ""} ` +
      `${stored?.shortDescription ?? ""} ${stored?.seoDescription ?? ""}`,
  );
}

export function shortDescriptionFor(product, { packs } = {}) {
  const packList = packs ?? product.packs;
  const purity = String(product.purity ?? "").trim();
  return (
    `${product.name}${isValidCas(product.cas) ? ` (CAS ${product.cas})` : ""} — ` +
    `${purity ? `${purity} purity, ` : ""}${packSentence(packList)}. Quote-based pricing with a lot-specific CoA.`
  );
}

export const seoTitleFor = (product) =>
  `${product.name}${isValidCas(product.cas) ? `, CAS ${product.cas}` : ""} | GlycoDepot`;

/** Meta description: 158 characters, cut at a word, never mid-token. */
export function seoDescriptionFor(product, { packs } = {}) {
  const packList = packs ?? product.packs;
  const purity = String(product.purity ?? "").trim();
  const lead = isValidCas(product.cas) ? `CAS ${product.cas}: ` : "";
  const text =
    `${lead}${product.name}. ${purity ? `${purity} pure, ` : ""}${packSentence(packList)}. ` +
    `Request a quote with a lot-specific CoA from GlycoDepot.`;
  const clean = text.replace(/\s+/g, " ").trim();
  if (clean.length <= 158) return clean;
  const cut = clean.slice(0, 158);
  const space = cut.lastIndexOf(" ");
  return `${(space > 90 ? cut.slice(0, space) : cut).replace(/[,;:.]$/, "")}…`;
}

export const focusKeywordFor = (product) =>
  isValidCas(product.cas) ? `CAS ${product.cas}` : product.name;

/** Everything the importer writes for one compound, resolved once. */
export function buildListing(product) {
  const slug = listingSlug(product);
  const image = structureSrc(product);
  return {
    id: `${ID_PREFIX}${product.key}`,
    name: product.name,
    slug,
    cas: isValidCas(product.cas) ? product.cas : "",
    categorySlug: CATEGORY_SLUG,
    packs: product.packs,
    attributes: attributesFor(product),
    shortDescription: shortDescriptionFor(product),
    description: describeListing(product),
    seoTitle: seoTitleFor(product),
    seoDescription: seoDescriptionFor(product),
    focusKeyword: focusKeywordFor(product),
    images: [
      { src: cardSrc(slug), alt: product.name },
      ...(image ? [{ src: image, alt: structureAlt(product) }] : []),
    ],
  };
}

export const LISTINGS = PRODUCTS.map(buildListing);
