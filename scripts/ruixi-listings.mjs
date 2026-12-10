#!/usr/bin/env node
/**
 * The shape of a Ruixi Biotech nucleotide-sugar listing on the storefront.
 *
 * Ruixi publishes a wide catalogue. This module holds the compounds from it that
 * our catalogue did not yet carry: the nucleotide sugars, a batch of
 * polysaccharides, oligosaccharides and building blocks, then the sugar-lipid
 * conjugates, all found by the full-catalogue scan. It is the one place that
 * decides what one of them becomes:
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

/**
 * The categories a listing can sit in. Two already exist on the storefront;
 * `polysaccharides` is added because agarose, dextran sulfate and glucans had
 * no home (the closest one, glycosaminoglycans, is a different family), and
 * `glycolipids` because a sugar linked to a lipid is a family of its own.
 * Each noun is what the compound is called in the opening line of its copy.
 */
export const CATEGORIES = {
  "sugar-nucleotides": { name: "Sugar Nucleotides", noun: "nucleotide sugar" },
  "oligosaccharides": { name: "Oligosaccharides", noun: "oligosaccharide" },
  "building-blocks": { name: "Building Blocks", noun: "building block" },
  polysaccharides: {
    name: "Polysaccharides",
    noun: "polysaccharide",
    description:
      "Agarose, dextran sulfate and glucans supplied to order for laboratory research, with a lot-specific CoA.",
  },
  glycolipids: {
    name: "Glycolipids",
    noun: "glycolipid conjugate",
    description:
      "DSPE, DOPE and cholesterol conjugates of mannose, glucose, lactose, sialic acid and other sugars, " +
      "supplied to order for targeted liposome and nanoparticle work.",
  },
};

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
  // Polysaccharides. None of the storefront categories carried agarose, dextran
  // sulfate or a glucan, so they go into the new `polysaccharides` category.
  {
    key: "R-C-5520",
    name: "Agarose",
    cas: "9012-36-6",
    purity: "",
    category: "polysaccharides",
    catalogs: ["R-C-5520"],
    packs: [{ label: "100 g", usd: 450 }],
    image: null,
  },
  {
    key: "R-C-5521",
    name: "CNBr-activated agarose",
    cas: "68987-32-6",
    purity: "",
    category: "polysaccharides",
    catalogs: ["R-C-5521"],
    packs: [{ label: "5 g", usd: 790 }],
    image: null,
  },
  {
    key: "R-C-4872",
    name: "Dextran sulfate sodium salt",
    cas: "9011-18-1",
    purity: "",
    category: "polysaccharides",
    catalogs: ["R-C-4872"],
    packs: [
      { label: "100 mg", usd: 440 },
      { label: "250 mg", usd: 920 },
      { label: "500 mg", usd: 1785 },
    ],
    image: null,
  },
  {
    key: "R-C-4935",
    name: "Glucan",
    cas: "9012-72-0",
    purity: "",
    category: "polysaccharides",
    catalogs: ["R-C-4935"],
    packs: [
      { label: "500 mg", usd: 160 },
      { label: "5 g", usd: 582 },
      { label: "25 g", usd: 1090 },
    ],
    image: null,
  },
  {
    key: "R-C-7300",
    name: "β-D-Glucan (barley)",
    slugSource: "beta-D-Glucan (barley)",
    cas: "9041-22-9",
    purity: "80%",
    category: "polysaccharides",
    catalogs: ["R-C-7300"],
    packs: [
      { label: "1 g", usd: 320 },
      { label: "5 g", usd: 856 },
    ],
    image: null,
  },
  {
    key: "R-R-0262",
    name: "Yeast glucan sulfate",
    cas: "",
    purity: ">90%",
    category: "polysaccharides",
    catalogs: ["R-R-0262"],
    packs: [{ label: "1 g", usd: 1000 }],
    image: null,
  },
  // Oligosaccharides: one N-glycan standard and two hyaluronate oligomers.
  {
    key: "R-C-7998",
    name: "G2 glycan",
    cas: "71496-53-2",
    purity: "95%",
    category: "oligosaccharides",
    catalogs: ["R-C-7998"],
    packs: [
      { label: "1 mg", usd: 650 },
      { label: "2 mg", usd: 1095 },
    ],
    image: null,
  },
  {
    key: "R-C-8038",
    name: "Hyaluronate decasaccharide",
    cas: "57282-62-9",
    purity: "",
    category: "oligosaccharides",
    catalogs: ["R-C-8038"],
    packs: [
      { label: "1 mg", usd: 685 },
      { label: "2 mg", usd: 1085 },
    ],
    image: null,
  },
  {
    key: "R-C-8039",
    name: "Hyaluronate octasaccharide",
    cas: "57323-43-0",
    purity: "",
    category: "oligosaccharides",
    catalogs: ["R-C-8039"],
    packs: [
      { label: "1 mg", usd: 655 },
      { label: "2 mg", usd: 1085 },
    ],
    image: null,
  },
  // Building blocks: a phosphate, an azide-free click precursor and a glycosylated amino acid.
  {
    key: "R-C-4893",
    name: "Glucose-6-phosphate disodium salt",
    cas: "3671-99-6",
    purity: "98%",
    category: "building-blocks",
    catalogs: ["R-C-4893"],
    packs: [
      { label: "5 g", usd: 450 },
      { label: "25 g", usd: 1738 },
    ],
    image: null,
  },
  {
    key: "R-M-2008",
    name: "N-(4-pentynoyl)-glucosamine tetraacetate",
    cas: "1361993-37-4",
    purity: "",
    category: "building-blocks",
    catalogs: ["R-M-2008"],
    packs: [
      { label: "100 mg", usd: 619 },
      { label: "250 mg", usd: 1100 },
    ],
    image: null,
  },
  {
    key: "R-M-1749",
    name: "Fmoc-Thr(GalNAc(Ac)3-α-D)-OH",
    slugSource: "Fmoc-Thr(GalNAc(Ac)3-alpha-D)-OH",
    cas: "116783-35-8",
    purity: "",
    category: "building-blocks",
    catalogs: ["R-M-1749"],
    packs: [{ label: "100 mg", usd: 500 }],
    image: null,
  },
  // Sugar-lipid conjugates: a targeting sugar on a DSPE or cholesterol anchor.
  // None has a registry number, so the slug is the name alone. The PEG350 series
  // is the chain length the supplier quotes for every sugar; longer PEG chains
  // exist for some of them and can follow later.
  {
    key: "R-C-4207",
    name: "DSPE-PEG350-Mannose",
    cas: "",
    purity: ">95%",
    category: "glycolipids",
    catalogs: ["R-C-4207"],
    packs: [
      { label: "100 mg", usd: 750 },
      { label: "500 mg", usd: 1350 },
      { label: "1 g", usd: 2200 },
    ],
    image: null,
  },
  {
    key: "R-C-4255",
    name: "DSPE-PEG350-Glucose",
    cas: "",
    purity: ">95%",
    category: "glycolipids",
    catalogs: ["R-C-4255"],
    packs: [
      { label: "100 mg", usd: 750 },
      { label: "250 mg", usd: 1250 },
      { label: "500 mg", usd: 1975 },
    ],
    image: null,
  },
  {
    key: "R-C-4493",
    name: "DSPE-PEG350-Rhamnose",
    cas: "",
    purity: ">95%",
    category: "glycolipids",
    catalogs: ["R-C-4493"],
    packs: [
      { label: "100 mg", usd: 650 },
      { label: "500 mg", usd: 1350 },
      { label: "1 g", usd: 2200 },
    ],
    image: null,
  },
  {
    key: "R-C-44601",
    name: "DSPE-PEG350-Lactosyl",
    cas: "",
    purity: ">95%",
    category: "glycolipids",
    catalogs: ["R-C-44601"],
    packs: [
      { label: "50 mg", usd: 650 },
      { label: "100 mg", usd: 1150 },
      { label: "500 mg", usd: 2100 },
    ],
    image: null,
  },
  {
    key: "R-C-4490",
    name: "DSPE-PEG350-Maltose",
    cas: "",
    purity: ">95%",
    category: "glycolipids",
    catalogs: ["R-C-4490"],
    packs: [
      { label: "100 mg", usd: 650 },
      { label: "500 mg", usd: 1350 },
      { label: "1 g", usd: 2200 },
    ],
    image: null,
  },
  {
    key: "R-C-5722",
    name: "DSPE-PEG350-Maltotriose hydrate",
    cas: "",
    purity: ">95%",
    category: "glycolipids",
    catalogs: ["R-C-5722"],
    packs: [
      { label: "50 mg", usd: 550 },
      { label: "250 mg", usd: 1150 },
    ],
    image: null,
  },
  {
    key: "R-C-3817",
    name: "DSPE-PEG350-Sialic acid",
    cas: "",
    purity: ">95%",
    category: "glycolipids",
    catalogs: ["R-C-3817"],
    packs: [
      { label: "100 mg", usd: 1200 },
      { label: "250 mg", usd: 2050 },
      { label: "500 mg", usd: 2500 },
    ],
    image: null,
  },
  {
    key: "R-C-3985",
    name: "DSPE-PEG350-Sucrose",
    cas: "",
    purity: ">95%",
    category: "glycolipids",
    catalogs: ["R-C-3985"],
    packs: [
      { label: "50 mg", usd: 850 },
      { label: "100 mg", usd: 1450 },
      { label: "200 mg", usd: 2100 },
    ],
    image: null,
  },
  {
    key: "R-C-3832",
    name: "DSPE-PEG350-β-CD",
    slugSource: "DSPE-PEG350-beta-CD",
    cas: "",
    purity: ">95%",
    category: "glycolipids",
    catalogs: ["R-C-3832"],
    packs: [
      { label: "100 mg", usd: 800 },
      { label: "200 mg", usd: 1450 },
      { label: "500 mg", usd: 2450 },
    ],
    image: null,
  },
  {
    key: "R-C-5479",
    name: "DSPE-Mannose",
    cas: "",
    purity: ">95%",
    category: "glycolipids",
    catalogs: ["R-C-5479"],
    packs: [
      { label: "100 mg", usd: 685 },
      { label: "250 mg", usd: 1150 },
    ],
    image: null,
  },
  {
    key: "R-C-6961",
    name: "DSPE-Galactosamine",
    cas: "",
    purity: ">90%",
    category: "glycolipids",
    catalogs: ["R-C-6961"],
    packs: [
      { label: "500 mg", usd: 695 },
      { label: "1 g", usd: 1250 },
    ],
    image: null,
  },
  {
    key: "R-C-6660",
    name: "Mannose-cholesterol",
    cas: "",
    purity: ">90%",
    category: "glycolipids",
    catalogs: ["R-C-6660"],
    packs: [{ label: "100 mg", usd: 675 }],
    image: null,
  },
  {
    key: "R-R-0044",
    name: "Maltose-cholesterol",
    cas: "",
    purity: ">90%",
    category: "glycolipids",
    catalogs: ["R-R-0044"],
    packs: [{ label: "100 mg", usd: 900 }],
    image: null,
  },
  {
    key: "R-C-7820",
    name: "DSPE-PEG4-Tri-α-GalNAc3",
    slugSource: "DSPE-PEG4-Tri-alpha-GalNAc3",
    cas: "",
    purity: "",
    category: "glycolipids",
    catalogs: ["R-C-7820"],
    packs: [
      { label: "1 mg", usd: 720 },
      { label: "2 mg", usd: 1350 },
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
export const nounFor = (categorySlug) => CATEGORIES[categorySlug]?.noun ?? "carbohydrate";

export const FAMILY_NOUN = CATEGORIES[CATEGORY_SLUG].noun;

/**
 * The slug: the compound name, plus the CAS number when one is real. Where the
 * display name uses a Greek letter, `slugSource` spells it so the URL keeps it
 * (β becomes `beta`, α becomes `alpha`).
 */
export const listingSlug = (product) =>
  `${slugify(product.slugSource ?? product.name).slice(0, 80).replace(/-+$/, "")}` +
  `${isValidCas(product.cas) ? `-cas-${product.cas}` : ""}`;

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
  const noun = nounFor(product.category ?? CATEGORY_SLUG);
  return [
    `${product.name}${isValidCas(product.cas) ? ` (CAS ${product.cas})` : ""} is a ${noun} ` +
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
    categorySlug: product.category ?? CATEGORY_SLUG,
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
