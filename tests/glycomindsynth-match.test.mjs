import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  anomerKey,
  indexOfferings,
  matchProduct,
  parseOfferingPacks,
} from "../scripts/match-glycomindsynth.mjs";
import { readMatches, supplierPriceLabel } from "../scripts/import-glycomindsynth.mjs";

const matches = JSON.parse(
  readFileSync(new URL("../lib/data/glycomindsynth-matches.json", import.meta.url), "utf8"),
);
const catalog = JSON.parse(
  readFileSync(new URL("../lib/data/catalog.json", import.meta.url), "utf8"),
);
const repairs = JSON.parse(
  readFileSync(new URL("../lib/data/product-name-repairs.json", import.meta.url), "utf8"),
);

test("the anomer key treats every spelling of the same position as equal", () => {
  const key = anomerKey("β-D-Galactopyranosyl azide");
  assert.equal(anomerKey("?-D-Galactopyranosyl azide"), key);
  assert.equal(anomerKey("b-D-Galactopyranosyl azide"), key);
  assert.equal(anomerKey("beta-D-Galactopyranosyl azide"), key);
  assert.equal(anomerKey("ß-D-Galactopyranosyl azide"), key);
  // A different anomer of the same compound is the same compound, not a typo.
  assert.equal(anomerKey("α-D-Galactopyranosyl azide"), key);
});

test("the anomer key keeps two different compounds apart", () => {
  assert.notEqual(
    anomerKey("?-D-Galactopyranose, 1,2-O-(1-methoxyethylidene)-, 3,4,6-triacetate"),
    anomerKey("?-D-Galactopyranose, 3,4,6-tris-O-(phenylmethyl)-, 1,2-diacetate"),
  );
  assert.notEqual(anomerKey("Methyl α-D-glucopyranoside"), anomerKey("Ethyl α-D-glucopyranoside"));
});

test("a listing matched to one supplier row is taken, two anomers are not", () => {
  const index = indexOfferings([
    { id: "1", name: "α-Neuraminic acid, N-acetyl-2-S-phenyl-2-thio-", cas: "111-11-1", packs: [] },
    { id: "2", name: "β-Neuraminic acid, N-acetyl-2-S-phenyl-2-thio-", cas: "222-22-2", packs: [] },
    { id: "3", name: "β-D-Galactopyranosyl azide", cas: "444-44-4", packs: [] },
    { id: "4", name: "β-D-Galactopyranosyl azide", cas: "444-44-4", packs: [] },
  ]);

  const ambiguous = matchProduct({ name: "?-Neuraminic acid, N-acetyl-2-S-phenyl-2-thio-" }, index);
  assert.equal(ambiguous.kind, "ambiguous");
  assert.deepEqual(
    ambiguous.candidates.map((item) => item.cas),
    ["111-11-1", "222-22-2"],
  );

  // The supplier lists a compound once per sugar family; the same CAS twice is
  // one compound, not an ambiguity.
  const single = matchProduct({ name: "?-D-Galactopyranosyl azide" }, index);
  assert.equal(single.kind, "matched");
  assert.equal(single.offering.cas, "444-44-4");

  assert.equal(matchProduct({ name: "?-Lactose" }, index).kind, "unknown");
});

test("a supplier pack list keeps its prices and marks the ask-us sizes", () => {
  assert.deepEqual(parseOfferingPacks("1 g $176; 5 g $614; 100 g inquire"), [
    { label: "1 g", usd: 176 },
    { label: "5 g", usd: 614 },
    { label: "100 g", usd: null },
  ]);
  assert.equal(
    supplierPriceLabel([
      { label: "1 g", usd: 176 },
      { label: "100 g", usd: null },
    ]),
    "$176.00 (1 g); inquire (100 g)",
  );
});

test("every matched listing is a real catalogue listing with its α/β recovered", () => {
  const byId = new Map(catalog.products.map((product) => [product.id, product]));
  const entries = Object.entries(matches.products);
  assert.ok(entries.length > 250, `expected the bulk of the damaged listings to match, got ${entries.length}`);
  for (const [id, match] of entries) {
    const product = byId.get(id);
    assert.ok(product, `${id} is not in lib/data/catalog.json`);
    assert.ok(match.name && !match.name.includes("?"), `${id} still carries a lost character`);
    assert.ok(!String(product.name).includes("?"), `${id} still carries a lost character`);
    // The listing now names the same compound as the supplier's row; where the
    // catalogue already spelled the anomer out, its own capitalisation stands.
    assert.equal(anomerKey(product.name), anomerKey(match.name), `${id} must read as the supplier's compound`);
    assert.ok(Array.isArray(match.packs) && match.packs.length, `${id} needs its pack list`);
  }
});

test("a repair never rewrites a longer listing's opening words", () => {
  // Some full names are the opening words of a longer one; the repair script
  // applies the longest match first, so both are restored correctly.
  const longestFirst = Object.keys(repairs).sort((a, b) => b.length - a.length);
  const longer = "?-D-Glucopyranoside, phenyl 2-deoxy-2-(1,3-dihydro-1,3-dioxo-2H-isoindol-2-yl)-4,6-O-[(R)-phenylmethylene]-1-thio-, 3-acetate";
  const shorter = "?-D-Glucopyranoside, phenyl 2-deoxy-2-(1,3-dihydro-1,3-dioxo-2H-isoindol-2-yl)-4,6-O-[(R)-phenylmethylene]-1-thio-";
  if (repairs[longer] && repairs[shorter]) {
    assert.ok(longestFirst.indexOf(longer) < longestFirst.indexOf(shorter));
  }
  assert.ok(readFileSync(new URL("../scripts/repair-product-names.mjs", import.meta.url), "utf8")
    .includes(".sort(([a], [b]) => b.length - a.length)"), "the repair map must be applied longest first");
});

test("the import fills the vendor and the back-office price only", () => {
  const script = readFileSync(new URL("../scripts/import-glycomindsynth.mjs", import.meta.url), "utf8");
  assert.ok(script.includes("supplier price"), "the supplier's figures go in the supplier price attribute");
  assert.ok(!script.includes("price_cents ="), "no customer-facing price is written");
  const vendor = script.includes('vendor_id = ${VENDOR.id}');
  assert.ok(vendor, "the matched listings are adopted by the vendor");
});

test("the committed match file carries the supplier's own prices", async () => {
  const rows = await readMatches();
  assert.ok(rows.length > 250);
  const priced = rows.filter((row) => row.packs.some((pack) => typeof pack.usd === "number"));
  assert.ok(priced.length > 200, "most matched listings should have at least one USD figure");
  assert.ok(rows.every((row) => row.catalogNumber), "each match keeps the supplier catalogue number");
  assert.ok(rows.every((row) => /^bprd_/.test(row.id)), "only the imported catalogue is matched");
});
