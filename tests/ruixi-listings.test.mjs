import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import {
  CATEGORY_SLUG,
  FAMILY_NOUN,
  LISTINGS,
  PRODUCTS,
  attributesFor,
  buildListing,
  describeListing,
  focusKeywordFor,
  listingSlug,
  packSentence,
  seoDescriptionFor,
  seoTitleFor,
  shortDescriptionFor,
  structureAlt,
  structureSrc,
  supplierCatalogLabel,
  supplierPriceLabel,
} from "../scripts/ruixi-listings.mjs";
import { describeListing as glycomindsynthListing } from "../scripts/glycomindsynth-listings.mjs";
import { VENDOR } from "../scripts/import-ruixi-listings.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

test("the missing nucleotide sugars are listed once each", () => {
  assert.equal(PRODUCTS.length, 11);
  assert.equal(new Set(PRODUCTS.map((product) => product.key)).size, 11);
  assert.deepEqual(
    PRODUCTS.map((product) => product.name).sort(),
    [
      "CDP-glucose",
      "GDP-4-keto-6-deoxymannose",
      "GDP-L-galactose",
      "GDP-glucose",
      "UDP-2-allyl-GlcNAc",
      "UDP-6-azido-glucose",
      "UDP-6-biotinyl-GlcNAc",
      "UDP-L-arabinose",
      "UDP-fucose",
      "UDP-glucosamine",
      "UDP-mannose",
    ],
  );
  assert.equal(new Set(LISTINGS.map((listing) => listing.id)).size, 11);
  assert.equal(new Set(LISTINGS.map((listing) => listing.slug)).size, 11);
});

test("a slug is the compound name, plus its CAS number when one is valid", () => {
  for (const product of PRODUCTS) {
    const expected = `${product.name.toLowerCase()}${product.cas ? `-cas-${product.cas}` : ""}`;
    assert.equal(listingSlug(product), expected);
  }
  assert.equal(listingSlug(PRODUCTS.find((p) => p.name === "UDP-6-biotinyl-GlcNAc")), "udp-6-biotinyl-glcnac");
  assert.equal(
    listingSlug(PRODUCTS.find((p) => p.name === "GDP-glucose")),
    "gdp-glucose-cas-103301-72-0",
  );
  // Every published CAS number is a real registry number, so the URL and the
  // card file name carry a number that checks out.
  for (const listing of LISTINGS) {
    if (listing.cas) assert.match(listing.slug, new RegExp(`-cas-${listing.cas}$`));
  }
});

test("every listing is filed under sugar-nucleotides", () => {
  for (const listing of LISTINGS) assert.equal(listing.categorySlug, CATEGORY_SLUG);
  assert.equal(CATEGORY_SLUG, "sugar-nucleotides");
});

test("no customer-visible text names the supplier", () => {
  const wording = /ruixi|supplier/i;
  for (const listing of LISTINGS) {
    for (const value of [
      listing.name,
      listing.shortDescription,
      listing.description,
      listing.seoTitle,
      listing.seoDescription,
      ...listing.images.map((image) => image.alt),
      ...listing.images.map((image) => image.src),
    ]) {
      assert.doesNotMatch(value, wording, value);
    }
  }
});

test("the back-office fields match the Glyco MindSynth listing shape", () => {
  const product = PRODUCTS.find((entry) => entry.name === "UDP-fucose");
  const attributes = attributesFor(product);
  assert.deepEqual(Object.keys(attributes).sort(), ["Purity", "supplier catalog number", "supplier price"]);
  assert.equal(attributes["supplier catalog number"], "R-R-0220; R-C-7163");
  assert.equal(attributes["supplier price"], "$735.00 (5 mg); $950.00 (10 mg)");
  assert.equal(attributes.Purity, ">90%");
  for (const listing of LISTINGS) {
    assert.equal("price" in listing, false);
    assert.equal("priceCents" in listing, false);
    assert.match(listing.attributes["supplier price"], /\$\d+\.\d{2} \(/);
    assert.ok(supplierCatalogLabel(PRODUCTS[0]).length > 0);
    assert.ok(supplierPriceLabel(PRODUCTS[0].packs).startsWith("$"));
  }
});

test("the About copy follows the Glyco MindSynth template", () => {
  const listing = LISTINGS.find((entry) => entry.name === "UDP-mannose");
  const paragraphs = listing.description.split("\n\n");
  const reference = glycomindsynthListing({
    name: "D-Glucose",
    cas: "50-99-7",
    purity: ">98%",
    subcategory: "Monosaccharide",
    packs: [{ label: "1 g", usd: 20 }],
  }).split("\n\n");
  assert.equal(paragraphs.length, reference.length);
  // The opening line and the closing lines are the same template as the rest of the catalogue.
  assert.match(paragraphs[0], / is a nucleotide sugar supplied to order by GlycoDepot for laboratory research\.$/);
  assert.equal(FAMILY_NOUN, "nucleotide sugar");
  assert.equal(paragraphs.at(-1), reference.at(-1));
  assert.equal(paragraphs.at(-2), reference.at(-2));
  assert.match(listing.description, /Supplied in 10 mg\./);
  assert.match(listing.description, /lot-specific certificate of analysis/);
});

test("short description, SEO fields and pack wording follow the same pattern", () => {
  const product = PRODUCTS.find((entry) => entry.name === "UDP-fucose");
  assert.equal(
    shortDescriptionFor(product),
    "UDP-fucose — >90% purity, 5 mg and 10 mg. Quote-based pricing with a lot-specific CoA.",
  );
  assert.equal(packSentence(product.packs), "5 mg and 10 mg");
  assert.equal(packSentence([{ label: "10 mg" }]), "10 mg");
  assert.equal(seoTitleFor(product), "UDP-fucose | GlycoDepot");
  assert.equal(focusKeywordFor(product), "UDP-fucose");
  assert.equal(structureSrc(product), "/product-structure/udp-fucose.png");
  assert.equal(structureAlt(product), "UDP-fucose — chemical structure");
  for (const listing of LISTINGS) {
    assert.ok(listing.seoDescription.length <= 158, listing.seoDescription);
    assert.ok(listing.seoDescription.endsWith("Request a quote with a lot-specific CoA from GlycoDepot."));
    assert.match(listing.description, new RegExp(`^${listing.name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}( \\(CAS [\\d-]+\\))? is a nucleotide sugar`));
  }
  assert.doesNotMatch(describeListing(product), /ruixi|supplier/i);
});

test("the back-office vendor record carries the contact details", () => {
  assert.equal(VENDOR.id, "vnd_ruixi");
  assert.equal(VENDOR.legalName, "Ruixi Biotech Co., Ltd.");
  assert.equal(VENDOR.website, "https://www.ruixibiotech.com");
  assert.match(VENDOR.contactEmail, /^[^@\s]+@ruixibiotech\.com$/);
  assert.match(VENDOR.phone, /^\+86 \d{2} \d{4} \d{4}$/);
});

test("each listing has its pack sizes, a card image and its structure drawing", () => {
  for (const listing of LISTINGS) {
    assert.ok(listing.packs.length >= 1);
    assert.equal(listing.images[0].src, `/product-image/${listing.slug}.png`);
  }
  const withDrawing = LISTINGS.filter((listing) => listing.images.length > 1);
  assert.deepEqual(
    withDrawing.map((listing) => listing.images[1].src).sort(),
    ["/product-structure/udp-fucose.png", "/product-structure/udp-glucosamine.png"],
  );
  for (const listing of withDrawing) {
    const file = path.join(ROOT, "public", listing.images[1].src.replace(/^\//, ""));
    assert.ok(fs.existsSync(file), `${file} is missing`);
    assert.match(listing.images[1].alt, /chemical structure$/);
  }
  assert.equal(buildListing(PRODUCTS[0]).id, "rxi_R-R-0219");
});
