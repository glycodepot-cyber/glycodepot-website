import test from "node:test";
import assert from "node:assert/strict";

import { glycanAccession, structureLinks, structureUrls } from "../lib/seo/glycan-links.ts";

const product = (attributes) => ({ id: "p1", attributes });

test("the accession in the GlyTouCan attribute resolves to three structure records", () => {
  const links = structureLinks(product({ GlyTouCan: "G80858MF" }));
  assert.deepEqual(links.map((link) => link.url), [
    "https://glytoucan.org/Structures/Glycans/G80858MF",
    "https://glygen.org/glycan/G80858MF",
    "https://glycosmos.org/glycans/G80858MF",
  ]);
  for (const link of links) assert.match(link.label, /G80858MF/);
});

test("a listing without a valid accession gets no links", () => {
  assert.equal(glycanAccession(product({})), null);
  assert.deepEqual(structureLinks(product({})), []);
  assert.deepEqual(structureLinks(product({ GlyTouCan: "G1234" })), []);
  assert.deepEqual(structureLinks(product({ GlyTouCan: "not an accession" })), []);
  assert.deepEqual(structureUrls(product({})), []);
});

test("a lower-case accession is normalised, not rejected", () => {
  assert.equal(glycanAccession(product({ GlyTouCan: " g78059cc " })), "G78059CC");
});

test("every N-glycan standard with an accession gets the same three databases", async () => {
  const { LISTINGS } = await import("../scripts/nglycan-listings.mjs");
  const withAccession = LISTINGS.filter((listing) => listing.gtc);
  assert.equal(withAccession.length, 63);
  for (const listing of withAccession) {
    assert.equal(structureLinks(product(listing.attributes)).length, 3, listing.gtc);
  }
  const without = LISTINGS.filter((listing) => !listing.gtc);
  for (const listing of without) {
    assert.deepEqual(structureLinks(product(listing.attributes)), [], listing.name);
  }
});
