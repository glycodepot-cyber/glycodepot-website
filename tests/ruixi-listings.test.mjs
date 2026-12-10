import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import {
  CATEGORIES,
  CATEGORY_SLUG,
  FAMILY_NOUN,
  LISTINGS,
  PRODUCTS,
  attributesFor,
  buildListing,
  describeListing,
  focusKeywordFor,
  listingSlug,
  nounFor,
  packSentence,
  seoDescriptionFor,
  seoTitleFor,
  shortDescriptionFor,
  structureAlt,
  structureSrc,
  supplierCatalogLabel,
  supplierPriceLabel,
} from "../scripts/ruixi-listings.mjs";
import { slugify } from "../scripts/synvenio-listings.mjs";
import { describeListing as glycomindsynthListing } from "../scripts/glycomindsynth-listings.mjs";
import { VENDOR } from "../scripts/import-ruixi-listings.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

const NUCLEOTIDE_SUGARS = [
  "CDP-glucose",
  "GDP-4-keto-6-deoxymannose",
  "GDP-L-galactose",
  "GDP-glucose",
  "TDP-glucose",
  "UDP-2-allyl-GlcNAc",
  "UDP-2-azido-glucose",
  "UDP-6-azido-glucose",
  "UDP-6-biotinyl-GlcNAc",
  "UDP-L-arabinose",
  "UDP-fucose",
  "UDP-glucosamine",
  "UDP-mannose",
  "UDP-xylose disodium salt",
];

test("every compound is listed once, with its category", () => {
  assert.equal(PRODUCTS.length, 100);
  assert.equal(new Set(PRODUCTS.map((product) => product.key)).size, 100);
  assert.equal(new Set(LISTINGS.map((listing) => listing.id)).size, 100);
  assert.equal(new Set(LISTINGS.map((listing) => listing.slug)).size, 100);
  for (const product of PRODUCTS) {
    assert.ok(product.category ?? CATEGORY_SLUG in CATEGORIES, product.name);
  }
});

test("the fourteen nucleotide sugars go to sugar-nucleotides", () => {
  const names = LISTINGS.filter((listing) => listing.categorySlug === "sugar-nucleotides").map((l) => l.name).sort();
  assert.deepEqual(names, NUCLEOTIDE_SUGARS.slice().sort());
  assert.equal(CATEGORY_SLUG, "sugar-nucleotides");
});

test("polysaccharides, oligosaccharides and building blocks use the existing categories", () => {
  const byCategory = (slug) => LISTINGS.filter((listing) => listing.categorySlug === slug).map((listing) => listing.name).sort();
  const has = (slug, names) => {
    const present = byCategory(slug);
    for (const name of names) assert.ok(present.includes(name), `${name} is not in ${slug}`);
  };
  has("polysaccharides", [
    "Agarose",
    "CNBr-activated agarose",
    "Dextran sulfate sodium salt",
    "Glucan",
    "Yeast glucan sulfate",
    "β-D-Glucan (barley)",
    // The second sweep: three polysaccharides and the functionalised ones.
    "Poria cocos polysaccharide",
    "Astragalus polysaccharide",
    "Zymosan A",
    "Dextran-amine",
    "Dextran-thiol",
    "Hyaluronate-amine",
    "Alginate-amine",
    "Fucoidan-biotin",
  ]);
  assert.equal(byCategory("polysaccharides").length, 28);
  has("oligosaccharides", [
    "G2 glycan",
    "Hyaluronate decasaccharide",
    "Hyaluronate octasaccharide",
    "Maltodecaose",
    "Maltotriose hydrate",
    "Neoagarotetraose",
    "Neoagarobiose",
    "Biotin-neoagarohexaose",
    "D-(+)-Cellotriose",
  ]);
  assert.equal(byCategory("oligosaccharides").length, 9);
  has("building-blocks", [
    "Fmoc-Thr(GalNAc(Ac)3-α-D)-OH",
    "Glucose-6-phosphate disodium salt",
    "N-(4-pentynoyl)-glucosamine tetraacetate",
    "Fmoc-Ser(Ac3GalNAcα)-OH",
    "GalNAz-1-phosphate",
    "Swainsonine",
    "N-Nonyldeoxynojirimycin",
    "Uridine 5′-diphosphate",
  ]);
  assert.equal(byCategory("building-blocks").length, 16);
  // Two categories the second sweep added: glycosidase substrates and cyclodextrins.
  assert.deepEqual(byCategory("fluorogenic-substrates"), [
    "4-Chloromethyl-6,8-difluoroumbelliferyl β-D-galactopyranoside",
    "4-Methylumbelliferyl-N-acetyl-α-D-neuraminic acid sodium salt",
    "4-Nitrophenyl 2-acetamido-2-deoxy-β-D-glucopyranoside",
    "5-Bromo-4-chloro-3-indolyl N-acetyl-β-D-glucosaminide",
    "6-Fluoro-3-indoxyl β-D-galactopyranoside",
    "Fluorescein di-β-D-galactopyranoside",
    "Indoxyl β-D-glucoside",
  ]);
  assert.deepEqual(byCategory("cyclodextrins"), [
    "CD-NHS",
    "NHS-β-CD",
    "PBA-β-CD",
    "β-CD-CHO",
    "β-CD-FA",
    "β-CD-SH",
  ]);
  assert.deepEqual(byCategory("monosaccharides"), [
    "2-Keto-D-gluconic acid hemicalcium salt monohydrate",
    "5-Ketofructose",
    "Adonitol",
    "L-Psicose",
    "L-Sorbose",
  ]);
  assert.equal(nounFor("fluorogenic-substrates"), "glycosidase substrate");
  assert.equal(nounFor("cyclodextrins"), "cyclodextrin derivative");
  assert.equal(nounFor("monosaccharides"), "monosaccharide");
  // Every category a listing sits in is declared, so the importer can create it.
  for (const listing of LISTINGS) assert.ok(listing.categorySlug in CATEGORIES, listing.categorySlug);
  // Two categories are new: a polysaccharide home and a glycolipid home.
  assert.equal(CATEGORIES.polysaccharides.name, "Polysaccharides");
  assert.equal(nounFor("polysaccharides"), "polysaccharide");
  assert.equal(CATEGORIES.glycolipids.name, "Glycolipids");
  assert.equal(nounFor("glycolipids"), "glycolipid conjugate");
  assert.equal(nounFor("oligosaccharides"), "oligosaccharide");
  assert.equal(nounFor("building-blocks"), "building block");
  assert.equal(nounFor("sugar-nucleotides"), "nucleotide sugar");
});

test("the sugar-lipid conjugates go to glycolipids, named as one PEG series", () => {
  const names = LISTINGS.filter((listing) => listing.categorySlug === "glycolipids").map((listing) => listing.name).sort();
  assert.deepEqual(names, [
    "DSPE-Galactosamine",
    "DSPE-Mannose",
    "DSPE-PEG350-Glucose",
    "DSPE-PEG350-Lactosyl",
    "DSPE-PEG350-Maltose",
    "DSPE-PEG350-Maltotriose hydrate",
    "DSPE-PEG350-Mannose",
    "DSPE-PEG350-Rhamnose",
    "DSPE-PEG350-Sialic acid",
    "DSPE-PEG350-Sucrose",
    "DSPE-PEG350-β-CD",
    "DSPE-PEG4-Tri-α-GalNAc3",
    "Maltose-cholesterol",
    "Mannose-cholesterol",
    "Mannose-octadecylamine",
  ]);
  for (const listing of LISTINGS.filter((entry) => entry.categorySlug === "glycolipids")) {
    // None of the conjugates has a registry number, so no slug claims one.
    assert.equal(listing.cas, "");
    assert.doesNotMatch(listing.slug, /-cas-/);
    assert.ok(listing.packs.length >= 1);
  }
  const galactosamine = PRODUCTS.find((product) => product.name === "DSPE-Galactosamine");
  assert.deepEqual(attributesFor(galactosamine), {
    Purity: ">90%",
    "supplier catalog number": "R-C-6961",
    "supplier price": "$695.00 (500 mg); $1250.00 (1 g)",
  });
  const galnac = PRODUCTS.find((product) => product.name === "DSPE-PEG4-Tri-α-GalNAc3");
  assert.equal(galnac.purity, "");
  assert.equal("Purity" in attributesFor(galnac), false);
  assert.equal(listingSlug(galnac), "dspe-peg4-tri-alpha-galnac3");
  // Greek letters become words in the URL, so no percent-encoding appears.
  assert.equal(
    listingSlug(PRODUCTS.find((product) => product.name === "DSPE-PEG350-β-CD")),
    "dspe-peg350-beta-cd",
  );
});

test("a slug is the compound name, plus its CAS number when one is valid", () => {
  for (const product of PRODUCTS) {
    const slug = listingSlug(product);
    assert.match(slug, /^[a-z0-9]+(-[a-z0-9]+)*$/, slug);
    const stem = slug.replace(/-cas-\d{2,7}-\d{2}-\d$/, "");
    assert.ok(stem.length > 3, slug);
    // The name is in the slug, so the URL reads like the compound.
    const firstToken = slugify(product.slugSource ?? product.name).split("-")[0];
    assert.ok(slug.startsWith(firstToken), `${slug} should start with ${firstToken}`);
  }
  assert.equal(listingSlug(PRODUCTS.find((p) => p.name === "UDP-6-biotinyl-GlcNAc")), "udp-6-biotinyl-glcnac");
  assert.equal(
    listingSlug(PRODUCTS.find((p) => p.name === "GDP-glucose")),
    "gdp-glucose-cas-103301-72-0",
  );
  // Greek letters are spelled out, so the URL keeps the stereochemistry.
  assert.match(listingSlug(PRODUCTS.find((p) => p.name === "β-D-Glucan (barley)")), /^beta-d-glucan-barley/);
  assert.match(listingSlug(PRODUCTS.find((p) => p.name.startsWith("Fmoc-Thr"))), /^fmoc-thr-galnac-ac-3-alpha-d-oh/);
  // Every published CAS number is a real registry number, so the URL and the
  // card file name carry a number that checks out.
  for (const listing of LISTINGS) {
    if (listing.cas) assert.match(listing.slug, new RegExp(`-cas-${listing.cas}$`));
  }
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
  }
  assert.ok(supplierCatalogLabel(PRODUCTS[0]).length > 0);
  assert.ok(supplierPriceLabel(PRODUCTS[0].packs).startsWith("$"));
});

test("the About copy follows the Glyco MindSynth template", () => {
  const reference = glycomindsynthListing({
    name: "D-Glucose",
    cas: "50-99-7",
    purity: ">98%",
    subcategory: "Monosaccharide",
    packs: [{ label: "1 g", usd: 20 }],
  }).split("\n\n");
  for (const listing of LISTINGS) {
    const paragraphs = listing.description.split("\n\n");
    assert.equal(paragraphs.length, reference.length, listing.name);
    assert.equal(paragraphs.at(-1), reference.at(-1));
    assert.equal(paragraphs.at(-2), reference.at(-2));
    assert.match(listing.description, /Supplied in /);
    assert.match(listing.description, /lot-specific certificate of analysis/);
    // The opening line names what the compound is: its category's noun.
    const noun = nounFor(listing.categorySlug);
    assert.match(
      paragraphs[0],
      new RegExp(`^${listing.name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}( \\(CAS [\\d-]+\\))? is a ${noun} supplied to order`),
    );
  }
  assert.equal(FAMILY_NOUN, "nucleotide sugar");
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
