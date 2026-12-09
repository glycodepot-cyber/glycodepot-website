import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import {
  asDisplayName,
  buildListing,
  cardSrc,
  categorySlugFor,
  describeListing,
  isCarried,
  isCompound,
  isValidCas,
  listingId,
  listingPacks,
  listingSlug,
  namesSupplier,
  seoDescriptionFor,
  seoTitleFor,
  selectUnlisted,
  shortDescriptionFor,
  previousCategorySlugFor,
  structureFileName,
  structureSrc,
  supplierPriceLabel,
} from "../scripts/synvenio-listings.mjs";
import { cardImageSrc } from "../lib/catalog/card.ts";
import { sameFormula } from "../scripts/download-synvenio-structures.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

const product = (overrides = {}) => ({
  id: "3581",
  name: "P-GalNAc",
  cas: "76375-60-5",
  purity: "> 95%",
  formula: "C16H23NO10",
  molecularWeight: "389.35",
  storageTemperature: "-20°C",
  shippingTemperature: "20°C",
  leadTime: "1-3 days",
  functions: ["Natural monosaccharide"],
  categories: ["/product-category/carbohydrates/", "/product-category/carbohydrates/carbohydrates-glcnac-galnac/"],
  summary: "Control compound for experiments utilizing galactosamine derivatives",
  packs: [
    { label: "1 mg", eur: 75 },
    { label: "5 mg", eur: 100 },
    { label: "10 mg", eur: 125 },
  ],
  ...overrides,
});

test("a CAS number is only trusted when its check digit matches", () => {
  assert.equal(isValidCas("76375-60-5"), true);
  assert.equal(isValidCas("32694-82-9"), true);
  assert.equal(isValidCas("76375-60-4"), false);
  // The supplier's own two-number and annotated cells never reach here as one id.
  assert.equal(isValidCas("2152-85-4, 5188-48-7"), false);
  assert.equal(isValidCas(""), false);
  assert.equal(isValidCas("NA"), false);
});

test("the slug carries the CAS so two packs of one name cannot collide", () => {
  assert.equal(listingSlug(product()), "p-galnac-cas-76375-60-5");
  assert.equal(listingSlug(product({ cas: "" })), "p-galnac");
  assert.equal(listingSlug(product({ name: "3'-Galactosyllactose 13C6", cas: "" })), "3-galactosyllactose-13c6");
  assert.equal(listingId(product()), "syn_3581");
});

test("the supplier's name is published as written, without trailing punctuation", () => {
  assert.equal(asDisplayName("3'-Galactosyllactose 13C6"), "3'-Galactosyllactose 13C6");
  assert.equal(asDisplayName("1,3-β-Galactobiose"), "1,3-β-Galactobiose");
  assert.equal(asDisplayName("  BiotinAz - "), "BiotinAz");
});

test("pack sizes keep the supplier's order and its EUR figures, duplicates dropped", () => {
  const packs = listingPacks(
    product({ packs: [{ label: "1 mg", eur: 75 }, { label: "5 mg", eur: null }, { label: "1 MG", eur: 80 }] }),
  );
  assert.deepEqual(packs, [
    { label: "1 mg", eur: 75 },
    { label: "5 mg", eur: null },
  ]);
  assert.equal(supplierPriceLabel(packs), "€75.00 (1 mg); inquire (5 mg)");
});

test("the category follows what the compound is: handles, protected sugars, then free sugars by size", () => {
  // An azide, an alkyne, a TCO or a biotin tag makes it a labelling reagent,
  // whatever family the supplier files it in.
  assert.equal(
    categorySlugFor(
      product({ name: "P-GlcNAz", categories: ["/product-category/carbohydrates/carbohydrates-n-glycans/"] }),
    ),
    "labelling-reagents",
  );
  assert.equal(categorySlugFor(product({ name: "P-GlcNAlk" })), "labelling-reagents");
  assert.equal(categorySlugFor(product({ name: "P-GalNAc6Az" })), "labelling-reagents");
  assert.equal(categorySlugFor(product({ name: "Neu5Ac9Az" })), "labelling-reagents");
  assert.equal(categorySlugFor(product({ name: "P-ManNDAz" })), "labelling-reagents");
  assert.equal(categorySlugFor(product({ name: "BiotinAz" })), "labelling-reagents");
  assert.equal(categorySlugFor(product({ name: "(exo)-sTCO-COOEt" })), "labelling-reagents");

  // A protected sugar is a building block, whether it is per-O-acetylated,
  // benzylated or carrying a protected amine.
  assert.equal(categorySlugFor(product({ name: "P-GalNAc" })), "building-blocks");
  assert.equal(categorySlugFor(product({ name: "P-Fuc2F" })), "building-blocks");
  assert.equal(categorySlugFor(product({ name: "BnGalNAc" })), "building-blocks");
  assert.equal(categorySlugFor(product({ name: "Neu5NPoc" })), "building-blocks");
  assert.equal(categorySlugFor(product({ name: "P-GlcNTFA" })), "building-blocks");

  // A free sugar goes by size.
  assert.equal(categorySlugFor(product({ name: "Fuc2F", categories: ["/product-category/carbohydrates/carbohydrates-fucose/"] })), "monosaccharides");
  assert.equal(
    categorySlugFor(product({ name: "Legionaminic acid", categories: ["/product-category/carbohydrates/carbohydrates-sialic-acids/"] })),
    "monosaccharides",
  );
  assert.equal(
    categorySlugFor(product({ name: "6'-Galactosyllactose", categories: ["/product-category/carbohydrates/human-oligosaccharide-hmo/"] })),
    "oligosaccharides",
  );
  assert.equal(
    categorySlugFor(product({ name: "Tn antigen", categories: ["/product-category/carbohydrates/carbohydrates-o-glycans/"] })),
    "oligosaccharides",
  );
  assert.equal(categorySlugFor(product({ name: "1,3-β-Galactobiose", categories: ["/product-category/carbohydrates/"] })), "disaccharides");
  assert.equal(
    categorySlugFor(product({ name: "XylPNP", categories: ["/product-category/carbohydrates/carbohydrates-proteoglycans/"] })),
    "glycosaminoglycans-gags",
  );
});

test("the category an earlier build gave a listing is still recognised, so it can be moved", () => {
  assert.equal(
    previousCategorySlugFor(
      product({ name: "P-GlcNAz", categories: ["/product-category/carbohydrates/carbohydrates-n-glycans/"] }),
    ),
    "n-glycans",
  );
  assert.equal(
    previousCategorySlugFor(product({ name: "P-ManNAz", categories: ["/product-category/carbohydrates/carbohydrates-glycolipids/"] })),
    "glycolipid-oligosaccharides",
  );
  // The first build filed a free HMO by its family, the new rule by its size.
  assert.equal(
    previousCategorySlugFor(product({ name: "6'-Galactosyllactose", categories: ["/product-category/carbohydrates/human-oligosaccharide-hmo/"] })),
    "human-milk-oligosaccharides",
  );
});

test("the landing entry that names no compound is not imported", () => {
  assert.equal(isCompound(product()), true);
  assert.equal(isCompound(product({ cas: "", formula: "" })), false);
  const rows = selectUnlisted(
    [product({ id: "1", name: "Click reagents", cas: "", formula: "" }), product({ id: "2" })],
    { names: [], slugs: [], text: [] },
  );
  assert.deepEqual(rows.map((row) => row.id), ["2"]);
});

test("a row already on the storefront is not listed twice, by name or by CAS", () => {
  const catalogue = {
    names: ["ManNAc", "3'-Galactosyllactose ,  b-D-Gal-(1→3)-b-D-Gal-(1→4)-D-Glc", "1,3,4,6-tetra-O-acetyl-b-D-GlcNAc"],
    slugs: ["b-d-galactosaminepentaacetate-cas-76375-60-5"],
    text: [
      "ManNAc ManNAc",
      "3'-Galactosyllactose ,  b-D-Gal-(1→3)-b-D-Gal-(1→4)-D-Glc 3-galactosyllactose-b-d-gal",
      "1,3,4,6-tetra-O-acetyl-b-D-GlcNAc 13-4-6-tetra-o-acetyl-b-d-glcnac",
      "b-D-galactosaminepentaacetate, CAS:76375-60-5 b-d-galactosaminepentaacetate-cas-76375-60-5",
    ],
  };
  assert.equal(isCarried(product({ name: "ManNAc", cas: "7772-94-3" }), catalogue), true);
  assert.equal(isCarried(product({ name: "3'-Galactosyllactose", cas: "32694-82-9" }), catalogue), true);
  // Same compound, different supplier shorthand: the CAS is what proves it.
  assert.equal(isCarried(product(), catalogue), true);
  // A name that merely shares a prefix is a different compound.
  assert.equal(isCarried(product({ name: "1,3-β-Galactobiose", cas: "" }), catalogue), false);
  assert.equal(isCarried(product({ name: "P-GlcNAz", cas: "857677-98-6" }), catalogue), false);
});

test("the About copy says only what the row supports", () => {
  const chemistry = { formula: "C16H23NO10", molecularWeight: 389.35 };
  const copy = describeListing(product(), { packs: listingPacks(product()), chemistry, name: "P-GalNAc" });
  assert.match(copy, /P-GalNAc \(CAS 76375-60-5\) is a natural monosaccharide, supplied to order by GlycoDepot/);
  assert.match(copy, /The catalogue describes it as: “Control compound for experiments utilizing galactosamine derivatives\.”/);
  assert.match(copy, /Purity > 95% as specified\./);
  assert.match(copy, /molecular formula C16H23NO10, molecular weight 389\.35 g\/mol/);
  assert.match(copy, /Ships in 1-3 days; storage guidance for the product is -20°C\./);
  assert.match(copy, /For research use only\./);
  // The supplier is back-office only: no customer-visible string names it.
  assert.doesNotMatch(copy, /synvenio/i);
  // The article follows the role: an internal standard, not a internal standard.
  assert.match(
    describeListing(product({ functions: ["Internal standard"] }), { packs: listingPacks(product()) }),
    /is an internal standard, supplied to order by GlycoDepot/,
  );

  // No verified chemistry means no formula and no weight anywhere in the copy.
  const bare = describeListing(product({ cas: "" }), { packs: listingPacks(product({ cas: "" })) });
  assert.doesNotMatch(bare, /molecular formula/);
  assert.doesNotMatch(bare, /g\/mol/);
});

test("a listing stored by an earlier build that names the supplier is rewritten", () => {
  assert.equal(namesSupplier({ description: "P-GalNAc is in the Synvenio carbohydrate catalogue." }), true);
  assert.equal(namesSupplier({ short_description: "P-GalNAc (CAS 76375-60-5) — > 95% purity." }), false);
  assert.equal(namesSupplier({ seo_description: "Synvenio supplies P-GalNAc." }), true);
  assert.equal(namesSupplier(undefined), false);
});

test("the SEO fields fit the search result and never exceed the meta budget", () => {
  assert.equal(seoTitleFor(product()), "P-GalNAc, CAS 76375-60-5 | GlycoDepot");
  const description = seoDescriptionFor(product());
  assert.ok(description.length <= 158, description);
  assert.match(description, /^CAS 76375-60-5: P-GalNAc\./);
  const short = shortDescriptionFor(product());
  assert.match(short, /P-GalNAc \(CAS 76375-60-5\) — Control compound/);
  assert.match(short, /> 95% purity, 1 mg, 5 mg and 10 mg\./);
});

test("a listing carries the card, then the drawing, and the internal supplier fields", async () => {
  const structures = {
    images: { 3581: { src: "/product-structure/76375-60-5.png", source: "supplier" } },
    chemistry: { "76375-60-5": { cid: 1234, formula: "C16H23NO10", molecularWeight: 389.35 } },
  };
  const listing = await buildListing(product(), structures);
  assert.equal(listing.id, "syn_3581");
  assert.equal(listing.slug, "p-galnac-cas-76375-60-5");
  assert.equal(listing.categorySlug, "building-blocks");
  // Where the first build put it, kept so a stale placement can be corrected.
  assert.equal(listing.previousCategorySlug, "monosaccharides");
  assert.deepEqual(listing.image, {
    src: "/product-structure/76375-60-5.png",
    alt: "P-GalNAc, CAS 76375-60-5 — chemical structure",
    source: "supplier",
  });
  assert.equal(listing.attributes.Purity, "> 95%");
  assert.equal(listing.attributes.Storage, "-20°C");
  assert.equal(listing.attributes["supplier catalog number"], "3581");
  assert.equal(listing.attributes["supplier price"], "€75.00 (1 mg); €100.00 (5 mg); €125.00 (10 mg)");
  // The card URL is the one lib/catalog/card.ts serves.
  assert.equal(cardSrc("p-galnac-cas-76375-60-5"), cardImageSrc("p-galnac-cas-76375-60-5"));
});

test("a drawing is named by its CAS number, or by the compound name when the CAS is not real", () => {
  assert.equal(structureSrc(product()), "/product-structure/76375-60-5.png");
  assert.equal(structureSrc(product({ cas: "" })), "/product-structure/p-galnac.png");
  // A name another listing already holds gets the catalogue number, so one
  // drawing never overwrites another.
  const taken = new Set(["76375-60-5.png"]);
  assert.equal(structureFileName(product(), { taken }), "76375-60-5-3581.png");
  // The supplier is never part of the URL a page serves.
  assert.doesNotMatch(structureSrc(product({ cas: "" }), undefined), /synvenio/i);
});

test("every committed drawing in the manifest is on disk, under a neutral name", () => {
  const manifest = JSON.parse(fs.readFileSync(path.join(ROOT, "lib", "data", "synvenio-structures.json"), "utf-8"));
  const entries = Object.entries(manifest.images ?? {});
  assert.ok(entries.length > 0, "no drawings in the manifest");
  for (const [id, image] of entries) {
    assert.match(image.src, /^\/product-structure\/[^/]+\.(png|jpg|webp|svg)$/, `${id} has an unexpected src`);
    assert.doesNotMatch(image.src, /synvenio|mindsynth/i, `${id} names the supplier in its URL`);
    assert.ok(fs.existsSync(path.join(ROOT, "public", image.src)), `${image.src} is missing`);
  }
  for (const [cas, chemistry] of Object.entries(manifest.chemistry ?? {})) {
    assert.equal(isValidCas(cas), true, `${cas} is not a CAS number`);
    assert.ok(chemistry.formula && Number(chemistry.molecularWeight) > 0, `${cas} has no formula or weight`);
  }
});

test("a PubChem formula only counts as the same compound when the elements agree", () => {
  assert.equal(sameFormula("C18H32O16", "C18H32O16"), true);
  assert.equal(sameFormula("C16H22N4O10", "C16H22N4O11"), false);
  assert.equal(sameFormula("C16H23NO10", "C16H23NO1"), false);
  assert.equal(sameFormula("", "C6H12O6"), false);
});
