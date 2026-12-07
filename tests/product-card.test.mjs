import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  CARD_IMAGE_PREFIX,
  CARD_LABEL,
  CARD_VIAL,
  cardCasFromSlug,
  cardImageSrc,
  cardLabelName,
  cardPacks,
  cardSlug,
  cardTitleFromSlug,
  cardTitleSize,
  cardVials,
  cardVialWidth,
} from "../lib/catalog/card.ts";

const importer = readFileSync(new URL("../scripts/import-glycoscitech.mjs", import.meta.url), "utf8");

test("a listing's card URL is its slug under the card route", () => {
  const src = cardImageSrc("heparin-sodium-salt-cas-9041-08-1");
  assert.equal(src, "/product-image/heparin-sodium-salt-cas-9041-08-1.png");
  assert.equal(cardSlug("heparin-sodium-salt-cas-9041-08-1.png"), "heparin-sodium-salt-cas-9041-08-1");
  assert.equal(cardSlug(encodeURIComponent("a b.png")), "a b");
});

test("the importer writes the same card URL as the route serves", () => {
  assert.ok(
    importer.includes(`const CARD_SRC_PREFIX = "${CARD_IMAGE_PREFIX}";`),
    "scripts/import-glycoscitech.mjs must use the prefix lib/catalog/card.ts serves",
  );
  assert.ok(importer.includes("cardSrc(slug)"), "the importer must point product_images at the card");
  assert.ok(
    !importer.includes("IMAGE_SRC_PREFIX"),
    "the shared pack shots must not be written as product images any more",
  );
});

test("the card reads the CAS from the slug when the listing has one", () => {
  assert.equal(cardCasFromSlug("heparin-sodium-salt-cas-9041-08-1"), "9041-08-1");
  assert.equal(cardCasFromSlug("heparinase-ii"), "");
  assert.equal(cardCasFromSlug("some-product-cas-1234-56-7-2"), "");
});

test("the card name steps down as the name grows", () => {
  const short = cardTitleSize("Heparin sodium salt");
  const long = cardTitleSize("Fluorescein Chondroitin sulfate B sodium salt; Fluorescein Dermatan sulfate sodium salt (DS-Flu)");
  assert.equal(short, 52);
  assert.ok(long < short);
  assert.ok(long >= 34, "the longest catalogue name must still fit beside the bottle");
  assert.equal(cardTitleSize("a".repeat(96)), 34);
});

test("the bottle label keeps a readable name, cut at a word boundary", () => {
  assert.equal(cardLabelName("Heparin sodium salt"), "Heparin sodium salt");
  const long = cardLabelName(
    "Fluorescein Chondroitin sulfate B sodium salt; Fluorescein Dermatan sulfate sodium salt (DS-Flu)",
  );
  assert.ok(long.length <= 54, long);
  assert.ok(long.endsWith("…"), long);
  assert.ok(!/\s…$/.test(long), long);
});

test("pack sizes are trimmed, de-duplicated and capped", () => {
  assert.deepEqual(cardPacks(["2 g", " 10 g ", "2 G", "", null, undefined]), {
    labels: ["2 g", "10 g"],
    more: 0,
  });
  assert.deepEqual(cardPacks(["1 g", "5 g", "10 g", "25 g", "100 g"]), {
    labels: ["1 g", "5 g", "10 g", "25 g"],
    more: 1,
  });
  assert.deepEqual(cardPacks([]), { labels: [], more: 0 });
});

test("pack sizes read smallest first, weights before packs", () => {
  assert.deepEqual(cardPacks(["10 g", "2 g"]).labels, ["2 g", "10 g"]);
  assert.deepEqual(cardPacks(["50 mg", "10 mg", "1 g"]).labels, ["10 mg", "50 mg", "1 g"]);
  assert.deepEqual(cardPacks(["1 pack", "2 g"]).labels, ["2 g", "1 pack"]);
  assert.deepEqual(cardPacks(["1 kg", "500 mg"]).labels, ["500 mg", "1 kg"]);
});

test("the vials stand one per pack size, two at most", () => {
  assert.deepEqual(cardVials(["2 g", "10 g"]), ["2 g", "10 g"]);
  assert.deepEqual(cardVials([" 1 g ", "", null, "5 g", "25 g"]), ["1 g", "5 g"]);
  assert.deepEqual(cardVials([]), []);
  assert.ok(cardVialWidth(2) < cardVialWidth(1), "two bottles must be drawn smaller than one");
});

test("the label box sits inside the vial shot", () => {
  for (const value of Object.values(CARD_LABEL)) assert.ok(value > 0 && value < 1, `${value}`);
  assert.ok(CARD_LABEL.right - CARD_LABEL.left > 0.7, "the label covers most of the bottle's width");
  assert.ok(CARD_LABEL.bottom - CARD_LABEL.top > 0.4, "the label covers most of the bottle's body");
  assert.ok(CARD_VIAL.height > CARD_VIAL.width, "the bottle is taller than it is wide");
});

test("a card without a product record still names the product from its slug", () => {
  assert.equal(
    cardTitleFromSlug("heparin-sodium-salt-from-porcine-intestinal-mucosa-cas-9041-08-1"),
    "Heparin sodium salt from porcine intestinal mucosa",
  );
  assert.equal(cardTitleFromSlug(""), "GlycoDepot product");
});
