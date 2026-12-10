import test from "node:test";
import assert from "node:assert/strict";

import {
  CATEGORY_SLUG,
  FORM_LABELS,
  FREE_REDUCING,
  LISTINGS,
  STANDARDS,
  attributesFor,
  describeListing,
  listingId,
  listingName,
  listingSlug,
  seoDescriptionFor,
  shortDescriptionFor,
  variantLabels,
} from "../scripts/nglycan-listings.mjs";

test("the standards table carries every structure once", () => {
  assert.equal(STANDARDS.length, 68);
  const withAccession = STANDARDS.filter((record) => record.gtc);
  assert.equal(withAccession.length, 63);
  assert.equal(new Set(withAccession.map((record) => record.gtc)).size, 63);

  assert.equal(new Set(LISTINGS.map((listing) => listing.id)).size, LISTINGS.length);
  assert.equal(new Set(LISTINGS.map((listing) => listing.slug)).size, LISTINGS.length);
  assert.equal(new Set(LISTINGS.map((listing) => listing.name)).size, LISTINGS.length);
});

test("a listing is named by the common name, the Oxford name and the accession", () => {
  const g0f = STANDARDS.find((record) => record.gtc === "G80858MF");
  assert.equal(listingName(g0f), "G0F N-glycan (FA2, G80858MF)");
  assert.equal(listingId(g0f), "ngc_g80858mf");
  assert.equal(listingSlug(g0f), "g0f-n-glycan-fa2-g80858mf");
});

test("every listing offers the free reducing glycan and at least one labelled form", () => {
  for (const record of STANDARDS) {
    const labels = variantLabels(record);
    assert.ok(labels[0].startsWith(FREE_REDUCING), `${record.common} starts with OH`);
    assert.ok(labels.length >= 2, `${record.common} has a second option`);
    assert.ok(
      labels.some((label) => label !== labels[0]),
      `${record.common} offers a derivatised or labelled form`,
    );
  }
});

test("G0F is quotable as Asn, Asn-Fmoc, BrAc and 2-AB", () => {
  const g0f = LISTINGS.find((listing) => listing.gtc === "G80858MF");
  for (const form of ["Asn · 1 mg", "Asn-Fmoc · 1 mg", "BrAc (bromoacetamide) · 10 mg", "2-AB labelled · 20 pmol"]) {
    assert.ok(g0f.variantLabels.includes(form), `G0F offers ${form}`);
  }
});

test("the accession and the alternative names sit on the listing, not in the copy alone", () => {
  const g0f = LISTINGS.find((listing) => listing.gtc === "G80858MF");
  assert.equal(g0f.attributes.GlyTouCan, "G80858MF");
  assert.match(g0f.attributes["Alternative names"], /NGA2F/);
  assert.equal(g0f.attributes.Purity, "≥ 90% (HPLC)");
  assert.ok(g0f.attributes["supplier catalog number"]);
  assert.ok(g0f.attributes["supplier price"]);
});

test("no customer-facing string names the supplier or its catalogue numbers", () => {
  const supplier = /glytech|GT-\d{5}/i;
  for (const listing of LISTINGS) {
    assert.doesNotMatch(listing.name, supplier);
    assert.doesNotMatch(listing.shortDescription, supplier);
    assert.doesNotMatch(listing.description, supplier);
    assert.doesNotMatch(listing.seoTitle, supplier);
    assert.doesNotMatch(listing.seoDescription, supplier);
    assert.doesNotMatch(listing.focusKeyword, supplier);
  }
});

test("the About copy names the structure, the forms and the GlyTouCan accession", () => {
  const record = STANDARDS.find((item) => item.gtc === "G78059CC");
  const copy = describeListing(record);
  assert.match(copy, /G2F N-glycan \(FA2G2, G78059CC\)/);
  assert.match(copy, /Free reducing \(OH\)/);
  assert.match(copy, /Asn/);
  assert.match(copy, /For research use only/);
  assert.equal(copy.split("\n\n").length, 5);
});

test("the short description and the meta description keep the quote wording", () => {
  for (const record of STANDARDS) {
    assert.match(shortDescriptionFor(record), /lot-specific CoA/);
    const seo = seoDescriptionFor(record);
    assert.ok(seo.length <= 158, `${record.common} meta description is ${seo.length} characters`);
    assert.match(seo, /Request a quote with a lot-specific CoA from GlycoDepot\.$/);
  }
});

test("the listings land on the N-Glycans shelf", () => {
  assert.equal(CATEGORY_SLUG, "n-glycans");
  for (const listing of LISTINGS) {
    assert.equal(listing.categorySlug, CATEGORY_SLUG);
    assert.equal(listing.images[0].src, `/product-image/${listing.slug}.png`);
  }
});

test("a form is never left with an empty label", () => {
  for (const listing of LISTINGS) {
    for (const label of listing.variantLabels) {
      assert.ok(label.trim().length > 0);
    }
  }
  assert.ok(Object.values(FORM_LABELS).includes("2-AB labelled"));
  assert.equal(attributesFor(STANDARDS[0]).GlyTouCan, STANDARDS[0].gtc);
});
