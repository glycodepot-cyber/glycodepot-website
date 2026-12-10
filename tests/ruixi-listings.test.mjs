import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import {
  CATEGORY_SLUG,
  LISTINGS,
  PRODUCTS,
  attributesFor,
  buildListing,
  describeListing,
  listingSlug,
  seoDescriptionFor,
  seoTitleFor,
  shortDescriptionFor,
  supplierCatalogLabel,
  supplierPriceLabel,
} from "../scripts/ruixi-listings.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

test("the five missing UDP-sugars are listed once each", () => {
  assert.equal(PRODUCTS.length, 5);
  assert.equal(new Set(PRODUCTS.map((product) => product.key)).size, 5);
  assert.deepEqual(
    PRODUCTS.map((product) => product.name).sort(),
    ["UDP-2-allyl-GlcNAc", "UDP-6-biotinyl-GlcNAc", "UDP-fucose", "UDP-glucosamine", "UDP-mannose"],
  );
  assert.equal(new Set(LISTINGS.map((listing) => listing.id)).size, 5);
  assert.equal(new Set(LISTINGS.map((listing) => listing.slug)).size, 5);
});

test("a listing's slug is its name, because no compound here has a valid CAS", () => {
  for (const product of PRODUCTS) {
    assert.equal(listingSlug(product), product.name.toLowerCase());
  }
  const listing = LISTINGS.find((entry) => entry.name === "UDP-6-biotinyl-GlcNAc");
  assert.equal(listing.slug, "udp-6-biotinyl-glcnac");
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

test("the supplier fields stay internal and carry a USD figure per pack", () => {
  const product = PRODUCTS.find((entry) => entry.name === "UDP-fucose");
  const attributes = attributesFor(product);
  assert.equal(attributes["supplier catalog number"], "R-R-0220; R-C-7163");
  assert.equal(attributes["supplier price"], "$735.00 (5 mg); $950.00 (10 mg)");
  assert.equal(attributes.Purity, ">90%");
  assert.equal(attributes["Molecular formula"], "C15H24N2O16P2");
  for (const listing of LISTINGS) {
    assert.equal("price" in listing, false);
    assert.equal("priceCents" in listing, false);
    assert.match(listing.attributes["supplier price"], /\$\d+\.\d{2} \(/);
    assert.ok(supplierCatalogLabel(PRODUCTS[0]).length > 0);
    assert.ok(supplierPriceLabel(PRODUCTS[0].packs).startsWith("$"));
  }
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
});

test("copy and meta descriptions stay in the storefront's voice and length", () => {
  for (const listing of LISTINGS) {
    assert.ok(listing.shortDescription.length > 60);
    assert.ok(listing.seoDescription.length <= 158, listing.seoDescription);
    assert.ok(listing.seoTitle.endsWith("| GlycoDepot"));
    assert.ok(listing.description.includes("For research use only"));
    assert.ok(listing.description.includes("lot-specific certificate of analysis"));
    assert.doesNotMatch(listing.description, /https?:\/\//);
  }
  const product = PRODUCTS[0];
  assert.equal(seoTitleFor(product), "UDP-mannose | GlycoDepot");
  assert.match(shortDescriptionFor(product), /Quote-based pricing/);
  assert.match(describeListing(product), /supplied to order by GlycoDepot/);
  assert.ok(seoDescriptionFor(product).includes("UDP-mannose"));
  assert.equal(buildListing(product).id, "rxi_R-R-0219");
});
