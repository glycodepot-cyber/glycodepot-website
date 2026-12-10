#!/usr/bin/env node
/**
 * The shape of a Ruixi Biotech nucleotide-sugar listing on the storefront.
 *
 * Ruixi publishes a family of UDP-sugars. This module holds the five compounds
 * from it that the catalogue did not yet carry, and is the one place that
 * decides what one of them becomes:
 *
 *   name          the compound name, which is also how the catalogue names them
 *   slug          the name, plus `-cas-<number>` when a real CAS is known
 *   variants      one per pack size the supplier quotes, with no storefront price
 *   attributes    purity, storage, the published formula and weight, plus the two
 *                 internal supplier fields (catalogue numbers and USD figures)
 *
 * Supplier identity is internal: nothing here names the supplier, and no copy
 * refers to "the supplier". Prices go into the internal "supplier price"
 * attribute, which lib/seo/product-text.ts filters out of every page and
 * lib/vendors drafts from.
 *
 * Nothing here talks to the network or the database, so the copy can be tested
 * directly (tests/ruixi-listings.test.mjs).
 */

import { STRUCTURE_DIR, cardSrc, isValidCas, slugify } from "./synvenio-listings.mjs";

export const ID_PREFIX = "rxi_";
export const CATEGORY_SLUG = "sugar-nucleotides";

/**
 * One entry per compound. Where two catalogue rows turned out to be the same
 * compound under two numbers, both numbers are kept on the one listing, and the
 * pack sizes from both rows are merged, so nothing the supplier quotes is lost.
 */
export const PRODUCTS = [
  {
    key: "R-R-0219",
    name: "UDP-mannose",
    cas: "",
    purity: ">90%",
    storage: "-20 °C, protected from light and moisture",
    formula: "",
    molecularWeight: "",
    catalogs: ["R-R-0219", "R-C-7162"],
    packs: [{ label: "10 mg", usd: 1000 }],
    image: null,
    summary: "Mannose donor for mannosyltransferase reactions studied in vitro.",
    about: [
      "UDP-mannose is the nucleotide sugar in which mannose is activated by uridine diphosphate. It is the mannose donor that mannosyltransferases and mannose-1-phosphate guanylyltransferase assays are run against, and it is used as a standards-grade reference for nucleotide-sugar analysis.",
      "The same compound is listed in the catalogue under a second name and number, which is why one listing carries both; the pack size, purity and storage guidance below apply to either.",
    ],
  },
  {
    key: "R-R-0220",
    name: "UDP-fucose",
    cas: "",
    purity: ">90%",
    storage: "-20 °C, protected from light and moisture",
    formula: "C15H24N2O16P2",
    molecularWeight: "550.30",
    catalogs: ["R-R-0220", "R-C-7163"],
    packs: [
      { label: "5 mg", usd: 735 },
      { label: "10 mg", usd: 950 },
    ],
    image: "udp-fucose.png",
    summary: "Fucose donor for in vitro fucosylation and glycosyltransferase work.",
    about: [
      "UDP-fucose is a nucleotide sugar in which fucose is activated by uridine diphosphate. It is used as the fucose donor in in vitro fucosyltransferase reactions and as a reference compound when fucosylated nucleotides are measured.",
      "In mammalian cells the fucose donor is GDP-fucose, so this compound suits bacterial, plant and enzymatic systems in which UDP-fucose is the donor. Check the acceptor requirements of the enzyme in use before the assay is set up.",
    ],
  },
  {
    key: "R-R-0245",
    name: "UDP-glucosamine",
    cas: "",
    purity: ">90%",
    storage: "-20 °C, protected from light and moisture",
    formula: "C15H25N3O16P2",
    molecularWeight: "565.31",
    catalogs: ["R-R-0245"],
    packs: [{ label: "10 mg", usd: 550 }],
    image: "udp-glucosamine.png",
    summary: "Amino-sugar nucleotide used in glucosamine metabolism and enzymatic studies.",
    about: [
      "UDP-glucosamine is a nucleotide sugar built from uridine diphosphate and glucosamine. It sits in amino-sugar metabolism, where the 2-amino group is what separates it from UDP-glucose, and it is used as a substrate and reference compound in enzyme work on glucosamine utilisation.",
      "The compound is supplied as the free nucleotide rather than a sodium salt; keep it dry and cold, because the diphosphate is the part that hydrolyses first.",
    ],
  },
  {
    key: "R-C-7161",
    name: "UDP-6-biotinyl-GlcNAc",
    cas: "",
    purity: ">90%",
    storage: "-20 °C, protected from light and moisture",
    formula: "",
    molecularWeight: "",
    catalogs: ["R-C-7161"],
    packs: [{ label: "10 mg", usd: 980 }],
    image: null,
    summary: "Biotin-tagged UDP-GlcNAc for transfer assays and streptavidin detection.",
    about: [
      "UDP-6-biotinyl-GlcNAc is UDP-N-acetylglucosamine with a biotin tag on the 6-position of the sugar. The nucleotide end still fits the donor site of GlcNAc transferases, so the tag travels into the product of the reaction and can be read with streptavidin or an anti-biotin antibody.",
      "It is used to follow GlcNAc transfer, to label acceptor glycans and to pull down biotinylated products on streptavidin resin.",
    ],
  },
  {
    key: "R-C-7113",
    name: "UDP-2-allyl-GlcNAc",
    cas: "",
    purity: "",
    storage: "-20 °C, protected from light and moisture",
    formula: "",
    molecularWeight: "",
    catalogs: ["R-C-7113"],
    packs: [{ label: "10 mg", usd: 950 }],
    image: null,
    summary: "Allyl-handled UDP-GlcNAc for further chemical functionalisation.",
    about: [
      "UDP-2-allyl-GlcNAc carries an allyl group at the 2-position of the sugar, in place of the N-acetyl group of UDP-GlcNAc. The allyl handle can be functionalised after the nucleotide sugar has been transferred, which is what makes the compound useful for tagged-glycan work.",
      "It is also sold under the shorthand UDP-GlcNAI. The purity of this lot is not stated by the manufacturer, so it is confirmed against the batch before the lot is released.",
    ],
  },
];

const usd = (amount) => `$${Number(amount).toFixed(2)}`;

/** The internal price label, in the same format as the other catalogue fills. */
export const supplierPriceLabel = (packs) =>
  packs.map((pack) => `${usd(pack.usd)} (${pack.label})`).join("; ");

export const supplierCatalogLabel = (product) => (product.catalogs ?? []).join("; ");

/** The slug: the compound name, plus the CAS number when one is real. */
export const listingSlug = (product) =>
  `${slugify(product.name)}${isValidCas(product.cas) ? `-cas-${product.cas}` : ""}`;

/** The public URL of the compound's drawing, or null when none was published. */
export const structureSrc = (product) => (product.image ? `${STRUCTURE_DIR}/${product.image}` : null);

export const structureAlt = (product) =>
  `${product.name}${isValidCas(product.cas) ? `, CAS ${product.cas}` : ""} — chemical structure`;

export function attributesFor(product) {
  return {
    ...(product.purity ? { Purity: product.purity } : {}),
    ...(product.storage ? { Storage: product.storage } : {}),
    ...(product.formula ? { "Molecular formula": product.formula } : {}),
    ...(product.molecularWeight ? { "Molecular weight": product.molecularWeight } : {}),
    "supplier catalog number": supplierCatalogLabel(product),
    "supplier price": supplierPriceLabel(product.packs),
  };
}

const packSentence = (packs) => {
  const labels = packs.map((pack) => pack.label);
  return labels.length <= 1 ? (labels[0] ?? "") : `${labels.slice(0, -1).join(", ")} and ${labels.at(-1)}`;
};

export function shortDescriptionFor(product) {
  return (
    `${product.name} — ${product.summary} ` +
    `${product.purity ? `${product.purity} purity, ` : ""}supplied in ${packSentence(product.packs)}. ` +
    `Quote-based pricing with a lot-specific CoA.`
  );
}

export function describeListing(product) {
  return [
    `${product.name} is supplied to order by GlycoDepot for laboratory research. ${product.summary}`,
    product.about.join("\n\n"),
    `Supplied in ${packSentence(product.packs)}.` +
      `${product.purity ? ` Purity ${product.purity} as stated.` : ""} ` +
      `A lot-specific certificate of analysis — identity, purity and the method behind the figure — travels with the shipment.`,
    `Pricing is by quotation rather than a list price: the pack size and the batch on hand both move the figure. ` +
      `Ask for the size you need and GlycoDepot comes back with price, lead time and the CoA for that lot.`,
    `For research use only. Not for human or veterinary diagnostic or therapeutic use.`,
  ].join("\n\n");
}

export const seoTitleFor = (product) =>
  `${product.name}${isValidCas(product.cas) ? `, CAS ${product.cas}` : ""} | GlycoDepot`;

export function seoDescriptionFor(product) {
  const text =
    `${product.name}. ${product.summary} ` +
    `${packSentence(product.packs)}${product.purity ? `, ${product.purity} pure` : ""}. ` +
    `Request a quote with a lot-specific CoA from GlycoDepot.`;
  const clean = text.replace(/\s+/g, " ").trim();
  if (clean.length <= 158) return clean;
  const cut = clean.slice(0, 158);
  const space = cut.lastIndexOf(" ");
  return `${(space > 90 ? cut.slice(0, space) : cut).replace(/[,;:.]$/, "")}…`;
}

export const focusKeywordFor = (product) => product.name;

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

/** The copy names no supplier; the test asserts it, and the importer relies on it. */
export const SUPPLIER_WORDING = /ruixi|supplier/i;
