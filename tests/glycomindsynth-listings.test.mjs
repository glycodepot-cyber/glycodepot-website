import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import {
  asDisplayName,
  buildListing,
  isValidCas,
  listingId,
  listingPacks,
  listingSlug,
  namesSupplier,
  seoDescriptionFor,
  selectUnlisted,
  structureAlt,
  structureFileName,
  structureSrc,
  supplierPriceLabel,
} from "../scripts/glycomindsynth-listings.mjs";
import { cardSrc } from "../scripts/import-glycomindsynth-listings.mjs";
import { cardImageSrc } from "../lib/catalog/card.ts";

const offering = (overrides = {}) => ({
  id: "2627",
  name: "Neuraminic acid, N-acetyl-9-azido-9-deoxy",
  cas: "76487-51-9",
  purity: "95 to 98 %",
  packs: [
    { label: "1 g", usd: 960 },
    { label: "5 g", usd: 2790 },
    { label: "25 g", usd: null },
  ],
  category: "Sialic acid",
  subcategory: "Monosaccharide",
  url: "https://glycomindsynth.com/product_detail/2627/Monosaccharide",
  ...overrides,
});

test("the supplier's a-/b- anomer is published as α/β, linkages are left alone", () => {
  assert.equal(asDisplayName("b-D-Mannopyranosyl azide"), "β-D-Mannopyranosyl azide");
  assert.equal(asDisplayName("a-D-Galactopyranosyl azide"), "α-D-Galactopyranosyl azide");
  assert.equal(asDisplayName("Phenyl 2,3,4,5-tetra-O-benzoyl-1-thio-b-D-glucopyranoside"),
    "Phenyl 2,3,4,5-tetra-O-benzoyl-1-thio-β-D-glucopyranoside");
  assert.equal(asDisplayName("Man-(b-1,4)-GlcNAc-(b-1,4)-GlcNAc-OH"), "Man-(b-1,4)-GlcNAc-(b-1,4)-GlcNAc-OH");
  assert.equal(asDisplayName("ß-D-Glucopyranoside"), "β-D-Glucopyranoside");
  assert.equal(asDisplayName("β-D-Galactopyranoside, methyl 2-(acetylamino)-2-deoxy-"),
    "β-D-Galactopyranoside, methyl 2-(acetylamino)-2-deoxy");
});

test("a CAS number is only accepted when its check digit matches", () => {
  assert.equal(isValidCas("76487-51-9"), true);
  assert.equal(isValidCas("76487-51-8"), false);
  assert.equal(isValidCas("NA"), false);
  assert.equal(isValidCas(""), false);
});

test("the listing id is the supplier catalogue row, and the slug carries the CAS", () => {
  assert.equal(listingId(offering()), "gms_2627");
  assert.equal(
    listingSlug(offering()),
    "neuraminic-acid-n-acetyl-9-azido-9-deoxy-cas-76487-51-9",
  );
  assert.equal(listingSlug(offering({ cas: "NA" })), "neuraminic-acid-n-acetyl-9-azido-9-deoxy");
});

test("pack sizes keep the supplier's order, drop repeats and keep the inquire-only ones", () => {
  const packs = listingPacks(
    offering({
      packs: [
        { label: "1 g", usd: 960 },
        { label: "1 g", usd: 960 },
        { label: "5 g", usd: null },
      ],
    }),
  );
  assert.deepEqual(packs, [
    { label: "1 g", usd: 960 },
    { label: "5 g", usd: null },
  ]);
  assert.equal(supplierPriceLabel(packs), "$960.00 (1 g); inquire (5 g)");
});

test("a compound we already list is never imported again, whatever its anomer", () => {
  const rows = selectUnlisted(
    [offering({ id: "1", name: "?-D-Mannopyranosyl azide" }), offering({ id: "2", name: "Neuraminic acid, N-acetyl-9-amino-9-deoxy", cas: "112037-47-5" })],
    ["α-D-Mannopyranosyl azide"],
  );
  assert.deepEqual(rows.map((row) => row.id), ["2"]);
});

test("the same name under two CAS numbers becomes two products", () => {
  const rows = selectUnlisted(
    [
      offering({ id: "10", name: "a-L-Idopyranoside, phenyl 1-thio-", cas: "735326-98-4" }),
      offering({ id: "11", name: "b-L-Idopyranoside, phenyl 1-thio-", cas: "735327-19-2" }),
    ],
    [],
  );
  assert.deepEqual(rows.map((row) => row.id), ["10", "11"]);
  assert.notEqual(listingSlug(rows[0]), listingSlug(rows[1]));
});

test("an exact repeat of name and CAS is one product", () => {
  const rows = selectUnlisted(
    [offering({ id: "20" }), offering({ id: "21" }), offering({ id: "22", cas: "112037-47-5" })],
    [],
  );
  assert.deepEqual(rows.map((row) => row.id), ["20", "22"]);
});

test("the copy names the compound, its CAS and its packs, and never leaks the supplier fields", async () => {
  const listing = await buildListing(offering(), { images: {}, chemistry: {} });
  assert.equal(listing.name, "Neuraminic acid, N-acetyl-9-azido-9-deoxy");
  assert.equal(listing.categorySlug, "monosaccharides");
  assert.equal(listing.packs.length, 3);
  assert.match(listing.description, /CAS 76487-51-9/);
  assert.match(listing.description, /1 g, 5 g and 25 g/);
  assert.match(listing.description, /supplied to order by GlycoDepot for laboratory research/);
  assert.match(listing.description, /For research use only/);
  // The supplier is back-office only: no customer-visible string names it.
  assert.doesNotMatch(listing.description, /mindsynth/i);
  assert.doesNotMatch(listing.shortDescription, /mindsynth/i);
  assert.doesNotMatch(listing.seoDescription, /mindsynth/i);
  assert.match(listing.seoTitle, /CAS 76487-51-9 \| GlycoDepot$/);
  assert.match(listing.shortDescription, /95 to 98 % purity/);
  assert.ok(listing.seoDescription.length <= 159, listing.seoDescription);
  assert.equal(listing.attributes["supplier catalog number"], "2627");
  assert.equal(listing.attributes["supplier price"], "$960.00 (1 g); $2790.00 (5 g); inquire (25 g)");
  assert.equal(listing.attributes.Purity, "95 to 98 %");
  assert.equal(listing.image, null);
});

test("a listing stored by an earlier build that names the supplier is rewritten", () => {
  assert.equal(namesSupplier({ description: "… from the Glyco MindSynth carbohydrate catalogue." }), true);
  assert.equal(namesSupplier({ description: "… the GlycoMindSynth catalogue." }), true);
  assert.equal(namesSupplier({ description: "… supplied to order by GlycoDepot." }), false);
  assert.equal(namesSupplier(undefined), false);
});

test("the reference chemistry is used in the copy when PubChem had a record", async () => {
  const listing = await buildListing(offering(), {
    images: {},
    chemistry: { "76487-51-9": { formula: "C11H18N4O8", molecularWeight: 334.28 } },
  });
  assert.match(listing.description, /molecular formula C11H18N4O8/);
  assert.match(listing.description, /334\.28 g\/mol/);
});

test("the structure drawing keeps its own alt text and path", async () => {
  const listing = await buildListing(offering(), {
    images: { "2627": { src: "/product-structure/76487-51-9-2627.png", source: "pubchem" } },
    chemistry: {},
  });
  assert.equal(listing.image.src, "/product-structure/76487-51-9-2627.png");
  assert.equal(listing.image.alt, structureAlt(offering()));
  assert.match(listing.image.alt, /CAS 76487-51-9/);
});

test("the meta description is cut at a word, not mid-name", () => {
  const long = seoDescriptionFor(
    offering({
      name: "(2S,4S,5R,6R)-5-acetamido-2-(((2S,3R,4S,5S,6R)-2-(((2R,3S,4R,5R,6R)-5-acetamido-6-((5-azidopentyl)oxy)-4-hydroxy-2-(hydroxymethyl)tetrahydro-2H-pyran-3-yl)oxy)",
    }),
    { packs: [{ label: "10 g", usd: null }] },
  );
  assert.ok(long.length <= 159, String(long.length));
  assert.ok(long.endsWith("…"), long);
  assert.ok(!/\s\.\.\.|\s…$/.test(long.slice(-3, -1)), long);
});

test("the card URL is the one the image route serves", () => {
  assert.equal(cardSrc("some-slug"), cardImageSrc("some-slug"));
});

test("a drawing is named by its CAS number, or by the compound name when the CAS is not real", () => {
  assert.equal(structureSrc(offering()), "/product-structure/76487-51-9.png");
  assert.equal(structureSrc(offering({ cas: "NA" })),
    "/product-structure/neuraminic-acid-n-acetyl-9-azido-9-deoxy.png");
  // A name another listing already holds gets the catalogue number, so two
  // compounds sharing one CAS number never overwrite each other's drawing.
  assert.equal(
    structureFileName(offering(), { taken: new Set(["76487-51-9.png"]) }),
    "76487-51-9-2627.png",
  );
  assert.doesNotMatch(structureSrc(offering()), /mindsynth/i);
});

test("every committed drawing in the manifest is on disk, under a neutral name", () => {
  const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
  const manifest = JSON.parse(
    fs.readFileSync(path.join(root, "lib", "data", "glycomindsynth-structures.json"), "utf-8"),
  );
  const entries = Object.entries(manifest.images ?? {});
  assert.ok(entries.length > 0, "no drawings in the manifest");
  for (const [id, image] of entries) {
    assert.match(image.src, /^\/product-structure\/[^/]+\.(png|jpg|webp|svg)$/, `${id} has an unexpected src`);
    assert.doesNotMatch(image.src, /synvenio|mindsynth/i, `${id} names the supplier in its URL`);
    assert.ok(fs.existsSync(path.join(root, "public", image.src)), `${image.src} is missing`);
  }
});
