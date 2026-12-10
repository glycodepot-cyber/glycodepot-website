#!/usr/bin/env node
/**
 * The N-glycan standards the storefront lists under the names analysts search.
 *
 * The catalogue already carries a large N-glycan library, but under house codes
 * (`N-Glycan-CG-N6000`) and without the names used in glycan analysis (G0F,
 * G1F, G2F, G2S2 …). A customer looking for G0F cannot find it, and the
 * GlyTouCan accession — the public identifier for the structure — sits inside
 * the description instead of being a field of its own.
 *
 * `lib/data/nglycan-standards.json` is the reconciled structure table: one row
 * per structure, with the common name and the Oxford name side by side, the
 * GlyTouCan accession, the names in use elsewhere (FA2, NGA2F, F(6)A2 …) and
 * the forms the structure is quoted in. The rows were taken from the supplier's
 * catalogue pages, and each accession was checked against GlyTouCan before it
 * went in.
 *
 * This module turns one row into one listing:
 *
 *   name          "G0F N-glycan (FA2, G80858MF)"
 *   slug          the name, so the URL reads like the name
 *   variants      one per form and pack: free reducing (OH), Asn, Asn-Fmoc,
 *                 2-AB, APTS, BrAc, oxazoline — the choice customers quote by
 *   attributes    purity, GlyTouCan, alternative names, plus the internal
 *                 supplier fields (catalogue numbers, price) that never render
 *   seo           title, description, focus keyword and the About copy
 *
 * Supplier identity is internal: no customer-visible string names the supplier.
 * Nothing here talks to the network or the database, so the copy can be tested
 * directly (tests/nglycan-listings.test.mjs).
 */

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { cardSrc, slugify } from "./synvenio-listings.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const DATA_PATH = path.join(ROOT, "lib", "data", "nglycan-standards.json");

export const ID_PREFIX = "ngc_";
export const CATEGORY_SLUG = "n-glycans";
export const FREE_REDUCING = "Free reducing (OH)";

/** The form names as a customer reads them, keyed by the catalogue's shorthand. */
export const FORM_LABELS = {
  "Asn-Fmoc": "Asn-Fmoc",
  Asn: "Asn",
  AcBr: "BrAc (bromoacetamide)",
  Oxazoline: "Oxazoline",
  "2-AB": "2-AB labelled",
  APTS: "APTS labelled",
};

/** One row per structure, in the order the catalogue groups them. */
export const STANDARDS = JSON.parse(fs.readFileSync(DATA_PATH, "utf8"));

/** "a, b and c" — a sentence that reads for two items as well as for seven. */
export function sentenceList(items) {
  if (items.length <= 1) return items[0] ?? "";
  return `${items.slice(0, -1).join(", ")} and ${items.at(-1)}`;
}

export const formLabels = (record) => [
  FREE_REDUCING,
  ...new Set(record.forms.map((form) => FORM_LABELS[form.form] ?? form.form)),
];

/** The name a customer searches for: common name first, accession in the tail. */
export function listingName(record) {
  return `${record.common} N-glycan (${record.oxford}${record.gtc ? `, ${record.gtc}` : ""})`;
}

/** Stable id: the GlyTouCan accession, or the structure when there is none. */
export function listingId(record) {
  return `${ID_PREFIX}${(record.gtc || slugify(record.oxford)).toLowerCase()}`;
}

export const listingSlug = (record) => slugify(listingName(record)).slice(0, 90).replace(/-+$/, "");

/**
 * The quote options: the free reducing glycan, then every derivatised form the
 * catalogue lists, each with the pack sizes it is sold in. Where a form has no
 * pack size of its own, the form alone is the option.
 */
export function variantLabels(record) {
  const labels = [`${FREE_REDUCING} · 1 mg`];
  for (const form of record.forms) {
    const label = FORM_LABELS[form.form] ?? form.form;
    if (form.packs.length) {
      for (const pack of form.packs) labels.push(`${label} · ${pack}`);
    } else {
      labels.push(label);
    }
  }
  return [...new Set(labels)];
}

export function attributesFor(record) {
  const catalogs = record.forms
    .map((form) => `${form.catalogs.join("/")} (${form.form})`)
    .filter((entry) => entry.trim() !== "(undefined)");
  return {
    Purity: record.purity,
    ...(record.gtc ? { GlyTouCan: record.gtc } : {}),
    ...(record.synonyms.length ? { "Alternative names": record.synonyms.join(", ") } : {}),
    // Internal: lib/seo/product-text.ts keeps these two keys off the page.
    "supplier catalog number": catalogs.join("; ") || "custom synthesis",
    "supplier price": "quotation only",
  };
}

/** The long About copy for one listing. Every sentence is true of the row. */
export function describeListing(record) {
  const name = listingName(record);
  const forms = sentenceList(formLabels(record));
  // The common and Oxford names already head the listing; the sentence adds the
  // other names in use (F(6)A2, NGA2F …) without repeating them.
  const other = record.synonyms.filter(
    (name) =>
      name.toLowerCase() !== record.common.toLowerCase() &&
      name.toLowerCase() !== record.oxford.toLowerCase(),
  );
  const synonyms = other.length ? sentenceList(other) : "";
  return [
    `${name} is a defined N-glycan standard supplied to order by GlycoDepot for laboratory research.`,
    `The glycan is the ${record.oxford} structure, known in the short naming as ${record.common}. ` +
      `Purity ${record.purity} as specified, and the lot-specific certificate of analysis — identity, ` +
      `purity and the analytical method behind the figure — travels with the shipment.`,
    `Quote the form the analysis needs: ${forms}. ` +
      (record.gtc
        ? `GlyTouCan accession ${record.gtc} identifies the structure${synonyms ? `, and the same glycan is also sold as ${synonyms}` : ""}. `
        : "This structure has no GlyTouCan accession; the name and the sequence in the specification identify it. ") +
      `Pack sizes differ by form, so state the amount you need when you ask.`,
    `Pricing is by quotation instead of a list price: the form, the pack and the batch on hand all move ` +
      `the figure. Ask for the form and the pack size you want and GlycoDepot comes back with price, ` +
      `lead time and the CoA for that lot.`,
    `For research use only. Not for human or veterinary diagnostic or therapeutic use.`,
  ].join("\n\n");
}

export function shortDescriptionFor(record) {
  return (
    `${listingName(record)} — ${record.purity} purity, free reducing or labelled. ` +
    `Quote-based pricing with a lot-specific CoA.`
  );
}

export const seoTitleFor = (record) => `${listingName(record)} | GlycoDepot`;

/** Meta description: 158 characters, cut at a word, never mid-token. */
export function seoDescriptionFor(record) {
  const closing = "Request a quote with a lot-specific CoA from GlycoDepot.";
  const lead = record.gtc ? `${record.gtc}: ` : "";
  const body = `${lead}${listingName(record)}. ${record.purity} pure N-glycan standard in free reducing, Asn and labelled forms.`
    .replace(/\s+/g, " ")
    .trim();
  const full = `${body} ${closing}`;
  if (full.length <= 158) return full;
  const allowance = 158 - closing.length - 3;
  const cut = body.slice(0, allowance);
  const space = cut.lastIndexOf(" ");
  const head = (space > 30 ? cut.slice(0, space) : cut).replace(/[,;:.]$/, "");
  return `${head} … ${closing}`;
}

export const focusKeywordFor = (record) => `${record.common} N-glycan`;

/** Everything the importer writes for one structure, resolved once. */
export function buildListing(record) {
  const slug = listingSlug(record);
  const name = listingName(record);
  return {
    id: listingId(record),
    gtc: record.gtc,
    common: record.common,
    oxford: record.oxford,
    name,
    slug,
    categorySlug: CATEGORY_SLUG,
    variantLabels: variantLabels(record),
    attributes: attributesFor(record),
    shortDescription: shortDescriptionFor(record),
    description: describeListing(record),
    seoTitle: seoTitleFor(record),
    seoDescription: seoDescriptionFor(record),
    focusKeyword: focusKeywordFor(record),
    images: [{ src: cardSrc(slug), alt: name }],
  };
}

export const LISTINGS = STANDARDS.map(buildListing);
