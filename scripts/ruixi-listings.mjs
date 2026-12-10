#!/usr/bin/env node
/**
 * The shape of a Ruixi Biotech nucleotide-sugar listing on the storefront.
 *
 * Ruixi publishes a wide catalogue. This module holds the compounds from it that
 * our catalogue did not yet carry: the nucleotide sugars, a batch of
 * polysaccharides, oligosaccharides and building blocks, then the sugar-lipid
 * conjugates, then every remaining carbohydrate entry in the catalogue — the
 * glycosidase substrates, the cyclodextrin derivatives, more oligo- and
 * monosaccharides, sugar building blocks and the functionalised polysaccharides.
 * It is the one place that decides what one of them becomes:
 *
 *   name          the compound name, which is also how the catalogue names them
 *   slug          the name, plus `-cas-<number>` when a real CAS is known
 *   variants      one per pack size the supplier quotes, with no storefront price
 *   attributes    purity, plus the two internal supplier fields (numbers, price)
 *   seo           title, description, focus keyword and the About copy
 *
 * The copy follows the same template as the Glyco MindSynth listings
 * (scripts/glycomindsynth-listings.mjs), so a nucleotide sugar reads like the
 * rest of the catalogue: white-label, quote-only, with the lot's CoA named.
 *
 * Supplier identity is internal: no customer-visible string names the supplier.
 * Prices go into the internal "supplier price" attribute, which
 * lib/seo/product-text.ts filters out of every page and lib/vendors drafts from.
 *
 * Nothing here talks to the network or the database, so the copy can be tested
 * directly (tests/ruixi-listings.test.mjs).
 */

import { STRUCTURE_DIR, cardSrc, isValidCas, slugify } from "./synvenio-listings.mjs";

export const ID_PREFIX = "rxi_";

/**
 * The categories a listing can sit in. Two already exist on the storefront;
 * `polysaccharides` is added because agarose, dextran sulfate and glucans had
 * no home (the closest one, glycosaminoglycans, is a different family), and
 * `glycolipids` because a sugar linked to a lipid is a family of its own.
 * Each noun is what the compound is called in the opening line of its copy.
 */
export const CATEGORIES = {
  "sugar-nucleotides": { name: "Sugar Nucleotides", noun: "nucleotide sugar" },
  "oligosaccharides": { name: "Oligosaccharides", noun: "oligosaccharide" },
  "building-blocks": { name: "Building Blocks", noun: "building block" },
  polysaccharides: {
    name: "Polysaccharides",
    noun: "polysaccharide",
    description:
      "Agarose, dextran sulfate and glucans supplied to order for laboratory research, with a lot-specific CoA.",
  },
  glycolipids: {
    name: "Glycolipids",
    noun: "glycolipid conjugate",
    description:
      "DSPE, DOPE and cholesterol conjugates of mannose, glucose, lactose, sialic acid and other sugars, " +
      "supplied to order for targeted liposome and nanoparticle work.",
  },
  // Glycosidase and glycosyltransferase substrates: a sugar on a dye or indoxyl
  // leaving group. Two more categories, because a substrate is not an
  // oligosaccharide and a cyclodextrin is a host molecule, not a sugar chain.
  "fluorogenic-substrates": {
    name: "Fluorogenic Substrates",
    noun: "glycosidase substrate",
    description:
      "4-methylumbelliferyl, indoxyl, nitrophenyl and fluorescein glycosides for assay development, " +
      "supplied to order with a lot-specific CoA.",
  },
  cyclodextrins: {
    name: "Cyclodextrins",
    noun: "cyclodextrin derivative",
    description:
      "β-cyclodextrin functionalised with NHS, thiol, aldehyde, folate or phenylboronic acid groups, " +
      "supplied to order for formulation and immobilisation work.",
  },
  // An existing storefront category: declared so the importer can look up its id.
  monosaccharides: {
    name: "Monosaccharides",
    noun: "monosaccharide",
  },
};

export const CATEGORY_SLUG = "sugar-nucleotides";

/**
 * One entry per compound. Where two catalogue rows turned out to be the same
 * compound under two numbers, both numbers are kept on the one listing and the
 * pack sizes from both rows are merged, so nothing quoted is lost.
 */
export const PRODUCTS = [
  {
    key: "R-R-0219",
    name: "UDP-mannose",
    cas: "",
    purity: ">90%",
    catalogs: ["R-R-0219", "R-C-7162"],
    packs: [{ label: "10 mg", usd: 1000 }],
    image: null,
  },
  {
    key: "R-R-0220",
    name: "UDP-fucose",
    cas: "",
    purity: ">90%",
    catalogs: ["R-R-0220", "R-C-7163"],
    packs: [
      { label: "5 mg", usd: 735 },
      { label: "10 mg", usd: 950 },
    ],
    image: "udp-fucose.png",
  },
  {
    key: "R-R-0245",
    name: "UDP-glucosamine",
    cas: "",
    purity: ">90%",
    catalogs: ["R-R-0245"],
    packs: [{ label: "10 mg", usd: 550 }],
    image: "udp-glucosamine.png",
  },
  {
    key: "R-C-7161",
    name: "UDP-6-biotinyl-GlcNAc",
    cas: "",
    purity: ">90%",
    catalogs: ["R-C-7161"],
    packs: [{ label: "10 mg", usd: 980 }],
    image: null,
  },
  {
    key: "R-C-7113",
    name: "UDP-2-allyl-GlcNAc",
    cas: "",
    purity: "",
    catalogs: ["R-C-7113"],
    packs: [{ label: "10 mg", usd: 950 }],
    image: null,
  },
  {
    key: "R-L-037",
    name: "UDP-L-arabinose",
    cas: "",
    purity: ">90%",
    catalogs: ["R-L-037"],
    packs: [{ label: "10 mg", usd: 985 }],
    image: null,
  },
  {
    key: "R-R-0070",
    name: "UDP-6-azido-glucose",
    cas: "537039-67-1",
    purity: ">90%",
    catalogs: ["R-R-0070"],
    packs: [
      { label: "5 mg", usd: 385 },
      { label: "10 mg", usd: 580 },
      { label: "20 mg", usd: 1045 },
    ],
    image: null,
  },
  {
    key: "R-R-0226",
    name: "GDP-L-galactose",
    cas: "",
    purity: ">90%",
    catalogs: ["R-R-0226"],
    packs: [{ label: "4 mg", usd: 410 }],
    image: null,
  },
  {
    key: "R-R-0266",
    name: "GDP-4-keto-6-deoxymannose",
    cas: "18186-48-6",
    purity: ">90%",
    catalogs: ["R-R-0266"],
    packs: [{ label: "10 mg", usd: 630 }],
    image: null,
  },
  {
    key: "R-C-7539",
    name: "GDP-glucose",
    cas: "103301-72-0",
    purity: "",
    catalogs: ["R-C-7539"],
    packs: [
      { label: "10 mg", usd: 620 },
      { label: "25 mg", usd: 965 },
    ],
    image: null,
  },
  {
    key: "R-C-7540",
    name: "CDP-glucose",
    cas: "102601-30-9",
    purity: "",
    catalogs: ["R-C-7540"],
    packs: [
      { label: "10 mg", usd: 625 },
      { label: "25 mg", usd: 960 },
    ],
    image: null,
  },
  // Polysaccharides. None of the storefront categories carried agarose, dextran
  // sulfate or a glucan, so they go into the new `polysaccharides` category.
  {
    key: "R-C-5520",
    name: "Agarose",
    cas: "9012-36-6",
    purity: "",
    category: "polysaccharides",
    catalogs: ["R-C-5520"],
    packs: [{ label: "100 g", usd: 450 }],
    image: null,
  },
  {
    key: "R-C-5521",
    name: "CNBr-activated agarose",
    cas: "68987-32-6",
    purity: "",
    category: "polysaccharides",
    catalogs: ["R-C-5521"],
    packs: [{ label: "5 g", usd: 790 }],
    image: null,
  },
  {
    key: "R-C-4872",
    name: "Dextran sulfate sodium salt",
    cas: "9011-18-1",
    purity: "",
    category: "polysaccharides",
    catalogs: ["R-C-4872"],
    packs: [
      { label: "100 mg", usd: 440 },
      { label: "250 mg", usd: 920 },
      { label: "500 mg", usd: 1785 },
    ],
    image: null,
  },
  {
    key: "R-C-4935",
    name: "Glucan",
    cas: "9012-72-0",
    purity: "",
    category: "polysaccharides",
    catalogs: ["R-C-4935"],
    packs: [
      { label: "500 mg", usd: 160 },
      { label: "5 g", usd: 582 },
      { label: "25 g", usd: 1090 },
    ],
    image: null,
  },
  {
    key: "R-C-7300",
    name: "β-D-Glucan (barley)",
    slugSource: "beta-D-Glucan (barley)",
    cas: "9041-22-9",
    purity: "80%",
    category: "polysaccharides",
    catalogs: ["R-C-7300"],
    packs: [
      { label: "1 g", usd: 320 },
      { label: "5 g", usd: 856 },
    ],
    image: null,
  },
  {
    key: "R-R-0262",
    name: "Yeast glucan sulfate",
    cas: "",
    purity: ">90%",
    category: "polysaccharides",
    catalogs: ["R-R-0262"],
    packs: [{ label: "1 g", usd: 1000 }],
    image: null,
  },
  // Oligosaccharides: one N-glycan standard and two hyaluronate oligomers.
  {
    key: "R-C-7998",
    name: "G2 glycan",
    cas: "71496-53-2",
    purity: "95%",
    category: "oligosaccharides",
    catalogs: ["R-C-7998"],
    packs: [
      { label: "1 mg", usd: 650 },
      { label: "2 mg", usd: 1095 },
    ],
    image: null,
  },
  {
    key: "R-C-8038",
    name: "Hyaluronate decasaccharide",
    cas: "57282-62-9",
    purity: "",
    category: "oligosaccharides",
    catalogs: ["R-C-8038"],
    packs: [
      { label: "1 mg", usd: 685 },
      { label: "2 mg", usd: 1085 },
    ],
    image: null,
  },
  {
    key: "R-C-8039",
    name: "Hyaluronate octasaccharide",
    cas: "57323-43-0",
    purity: "",
    category: "oligosaccharides",
    catalogs: ["R-C-8039"],
    packs: [
      { label: "1 mg", usd: 655 },
      { label: "2 mg", usd: 1085 },
    ],
    image: null,
  },
  // Building blocks: a phosphate, an azide-free click precursor and a glycosylated amino acid.
  {
    key: "R-C-4893",
    name: "Glucose-6-phosphate disodium salt",
    cas: "3671-99-6",
    purity: "98%",
    category: "building-blocks",
    catalogs: ["R-C-4893"],
    packs: [
      { label: "5 g", usd: 450 },
      { label: "25 g", usd: 1738 },
    ],
    image: null,
  },
  {
    key: "R-M-2008",
    name: "N-(4-pentynoyl)-glucosamine tetraacetate",
    cas: "1361993-37-4",
    purity: "",
    category: "building-blocks",
    catalogs: ["R-M-2008"],
    packs: [
      { label: "100 mg", usd: 619 },
      { label: "250 mg", usd: 1100 },
    ],
    image: null,
  },
  {
    key: "R-M-1749",
    name: "Fmoc-Thr(GalNAc(Ac)3-α-D)-OH",
    slugSource: "Fmoc-Thr(GalNAc(Ac)3-alpha-D)-OH",
    cas: "116783-35-8",
    purity: "",
    category: "building-blocks",
    catalogs: ["R-M-1749"],
    packs: [{ label: "100 mg", usd: 500 }],
    image: null,
  },
  // Sugar-lipid conjugates: a targeting sugar on a DSPE or cholesterol anchor.
  // None has a registry number, so the slug is the name alone. The PEG350 series
  // is the chain length the supplier quotes for every sugar; longer PEG chains
  // exist for some of them and can follow later.
  {
    key: "R-C-4207",
    name: "DSPE-PEG350-Mannose",
    cas: "",
    purity: ">95%",
    category: "glycolipids",
    catalogs: ["R-C-4207"],
    packs: [
      { label: "100 mg", usd: 750 },
      { label: "500 mg", usd: 1350 },
      { label: "1 g", usd: 2200 },
    ],
    image: null,
  },
  {
    key: "R-C-4255",
    name: "DSPE-PEG350-Glucose",
    cas: "",
    purity: ">95%",
    category: "glycolipids",
    catalogs: ["R-C-4255"],
    packs: [
      { label: "100 mg", usd: 750 },
      { label: "250 mg", usd: 1250 },
      { label: "500 mg", usd: 1975 },
    ],
    image: null,
  },
  {
    key: "R-C-4493",
    name: "DSPE-PEG350-Rhamnose",
    cas: "",
    purity: ">95%",
    category: "glycolipids",
    catalogs: ["R-C-4493"],
    packs: [
      { label: "100 mg", usd: 650 },
      { label: "500 mg", usd: 1350 },
      { label: "1 g", usd: 2200 },
    ],
    image: null,
  },
  {
    key: "R-C-44601",
    name: "DSPE-PEG350-Lactosyl",
    cas: "",
    purity: ">95%",
    category: "glycolipids",
    catalogs: ["R-C-44601"],
    packs: [
      { label: "50 mg", usd: 650 },
      { label: "100 mg", usd: 1150 },
      { label: "500 mg", usd: 2100 },
    ],
    image: null,
  },
  {
    key: "R-C-4490",
    name: "DSPE-PEG350-Maltose",
    cas: "",
    purity: ">95%",
    category: "glycolipids",
    catalogs: ["R-C-4490"],
    packs: [
      { label: "100 mg", usd: 650 },
      { label: "500 mg", usd: 1350 },
      { label: "1 g", usd: 2200 },
    ],
    image: null,
  },
  {
    key: "R-C-5722",
    name: "DSPE-PEG350-Maltotriose hydrate",
    cas: "",
    purity: ">95%",
    category: "glycolipids",
    catalogs: ["R-C-5722"],
    packs: [
      { label: "50 mg", usd: 550 },
      { label: "250 mg", usd: 1150 },
    ],
    image: null,
  },
  {
    key: "R-C-3817",
    name: "DSPE-PEG350-Sialic acid",
    cas: "",
    purity: ">95%",
    category: "glycolipids",
    catalogs: ["R-C-3817"],
    packs: [
      { label: "100 mg", usd: 1200 },
      { label: "250 mg", usd: 2050 },
      { label: "500 mg", usd: 2500 },
    ],
    image: null,
  },
  {
    key: "R-C-3985",
    name: "DSPE-PEG350-Sucrose",
    cas: "",
    purity: ">95%",
    category: "glycolipids",
    catalogs: ["R-C-3985"],
    packs: [
      { label: "50 mg", usd: 850 },
      { label: "100 mg", usd: 1450 },
      { label: "200 mg", usd: 2100 },
    ],
    image: null,
  },
  {
    key: "R-C-3832",
    name: "DSPE-PEG350-β-CD",
    slugSource: "DSPE-PEG350-beta-CD",
    cas: "",
    purity: ">95%",
    category: "glycolipids",
    catalogs: ["R-C-3832"],
    packs: [
      { label: "100 mg", usd: 800 },
      { label: "200 mg", usd: 1450 },
      { label: "500 mg", usd: 2450 },
    ],
    image: null,
  },
  {
    key: "R-C-5479",
    name: "DSPE-Mannose",
    cas: "",
    purity: ">95%",
    category: "glycolipids",
    catalogs: ["R-C-5479"],
    packs: [
      { label: "100 mg", usd: 685 },
      { label: "250 mg", usd: 1150 },
    ],
    image: null,
  },
  {
    key: "R-C-6961",
    name: "DSPE-Galactosamine",
    cas: "",
    purity: ">90%",
    category: "glycolipids",
    catalogs: ["R-C-6961"],
    packs: [
      { label: "500 mg", usd: 695 },
      { label: "1 g", usd: 1250 },
    ],
    image: null,
  },
  {
    key: "R-C-6660",
    name: "Mannose-cholesterol",
    cas: "",
    purity: ">90%",
    category: "glycolipids",
    catalogs: ["R-C-6660"],
    packs: [{ label: "100 mg", usd: 675 }],
    image: null,
  },
  {
    key: "R-R-0044",
    name: "Maltose-cholesterol",
    cas: "",
    purity: ">90%",
    category: "glycolipids",
    catalogs: ["R-R-0044"],
    packs: [{ label: "100 mg", usd: 900 }],
    image: null,
  },
  {
    key: "R-C-7820",
    name: "DSPE-PEG4-Tri-α-GalNAc3",
    slugSource: "DSPE-PEG4-Tri-alpha-GalNAc3",
    cas: "",
    purity: "",
    category: "glycolipids",
    catalogs: ["R-C-7820"],
    packs: [
      { label: "1 mg", usd: 720 },
      { label: "2 mg", usd: 1350 },
    ],
    image: null,
  },
  // The second full-catalogue sweep: every carbohydrate entry the supplier lists
  // that the storefront did not carry yet — nucleotide sugars, fluorogenic and
  // chromogenic substrates, cyclodextrin derivatives, oligo- and monosaccharides,
  // sugar building blocks, one sugar-lipid conjugate and functionalised
  // polysaccharides. Non-carbohydrate sections (peptides, inhibitors, particles,
  // polymers, dyes) are out of scope.
  {
    key: "R-C-7160",
    name: "UDP-xylose disodium salt",
    cas: "108320-89-4",
    purity: ">90%",
    category: "sugar-nucleotides",
    catalogs: ["R-C-7160","R-PV-006"],
    packs: [
      { label: "25 mg", usd: 950 },
      { label: "50 mg", usd: 360 },
      { label: "100 mg", usd: 695 },
    ],
    image: null,
  },
  {
    key: "R-C-5499",
    name: "UDP-2-azido-glucose",
    cas: "",
    purity: "",
    category: "sugar-nucleotides",
    catalogs: ["R-C-5499"],
    packs: [
      { label: "50 mg", usd: 1520 },
    ],
    image: null,
  },
  {
    key: "R-C-7538",
    name: "TDP-glucose",
    cas: "2196-62-5",
    purity: "",
    category: "sugar-nucleotides",
    catalogs: ["R-C-7538"],
    packs: [
      { label: "10 mg", usd: 505 },
      { label: "20 mg", usd: 836 },
    ],
    image: null,
  },
  {
    key: "R-C-3649",
    name: "4-Methylumbelliferyl-N-acetyl-α-D-neuraminic acid sodium salt",
    slugSource: "4-Methylumbelliferyl-N-acetyl-alpha-D-neuraminic acid sodium salt",
    cas: "76204-02-9",
    purity: ">95%",
    category: "fluorogenic-substrates",
    catalogs: ["R-C-3649"],
    packs: [
      { label: "250 mg", usd: 400 },
      { label: "500 mg", usd: 755 },
      { label: "1 g", usd: 1250 },
    ],
    image: null,
  },
  {
    key: "R-R-4699",
    name: "4-Chloromethyl-6,8-difluoroumbelliferyl β-D-galactopyranoside",
    slugSource: "4-Chloromethyl-6,8-difluoroumbelliferyl beta-D-galactopyranoside",
    cas: "215868-46-5",
    purity: ">90%",
    category: "fluorogenic-substrates",
    catalogs: ["R-R-4699"],
    packs: [
      { label: "10 mg", usd: 600 },
      { label: "25 mg", usd: 1200 },
    ],
    image: null,
  },
  {
    key: "R-R-4701",
    name: "6-Fluoro-3-indoxyl β-D-galactopyranoside",
    slugSource: "6-Fluoro-3-indoxyl beta-D-galactopyranoside",
    cas: "207727-11-5",
    purity: ">90%",
    category: "fluorogenic-substrates",
    catalogs: ["R-R-4701"],
    packs: [
      { label: "1 g", usd: 1650 },
      { label: "2 g", usd: 3000 },
    ],
    image: null,
  },
  {
    key: "R-L-137",
    name: "Fluorescein di-β-D-galactopyranoside",
    slugSource: "Fluorescein di-beta-D-galactopyranoside",
    cas: "17817-20-8",
    purity: ">90%",
    category: "fluorogenic-substrates",
    catalogs: ["R-L-137"],
    packs: [
      { label: "5 mg", usd: 395 },
      { label: "10 mg", usd: 670 },
    ],
    image: null,
  },
  {
    key: "R-C-4898",
    name: "4-Nitrophenyl 2-acetamido-2-deoxy-β-D-glucopyranoside",
    slugSource: "4-Nitrophenyl 2-acetamido-2-deoxy-beta-D-glucopyranoside",
    cas: "3459-18-5",
    purity: "98%",
    category: "fluorogenic-substrates",
    catalogs: ["R-C-4898"],
    packs: [
      { label: "500 mg", usd: 233 },
      { label: "1 g", usd: 314 },
      { label: "5 g", usd: 1450 },
    ],
    image: null,
  },
  {
    key: "R-C-4930",
    name: "5-Bromo-4-chloro-3-indolyl N-acetyl-β-D-glucosaminide",
    slugSource: "5-Bromo-4-chloro-3-indolyl N-acetyl-beta-D-glucosaminide",
    cas: "",
    purity: "95%",
    category: "fluorogenic-substrates",
    catalogs: ["R-C-4930"],
    packs: [
      { label: "100 mg", usd: 315 },
      { label: "250 mg", usd: 558 },
      { label: "500 mg", usd: 920 },
    ],
    image: null,
  },
  {
    key: "R-C-4919",
    name: "Indoxyl β-D-glucoside",
    slugSource: "Indoxyl beta-D-glucoside",
    cas: "487-60-5",
    purity: ">97%",
    category: "fluorogenic-substrates",
    catalogs: ["R-C-4919"],
    packs: [
      { label: "500 mg", usd: 385 },
      { label: "1 g", usd: 745 },
    ],
    image: null,
  },
  {
    key: "R-CD-004",
    name: "CD-NHS",
    cas: "",
    purity: ">95%",
    category: "cyclodextrins",
    catalogs: ["R-CD-004"],
    packs: [
      { label: "500 mg", usd: 430 },
    ],
    image: null,
  },
  {
    key: "R-C-8069",
    name: "β-CD-SH",
    slugSource: "beta-CD-SH",
    cas: "",
    purity: "",
    category: "cyclodextrins",
    catalogs: ["R-C-8069"],
    packs: [
      { label: "200 mg", usd: 605 },
      { label: "500 mg", usd: 1150 },
    ],
    image: null,
  },
  {
    key: "R-C-8097",
    name: "β-CD-CHO",
    slugSource: "beta-CD-CHO",
    cas: "",
    purity: "",
    category: "cyclodextrins",
    catalogs: ["R-C-8097"],
    packs: [
      { label: "250 mg", usd: 450 },
      { label: "500 mg", usd: 820 },
    ],
    image: null,
  },
  {
    key: "R-C-8098",
    name: "NHS-β-CD",
    slugSource: "NHS-beta-CD",
    cas: "",
    purity: "",
    category: "cyclodextrins",
    catalogs: ["R-C-8098"],
    packs: [
      { label: "500 mg", usd: 685 },
      { label: "1 g", usd: 1150 },
    ],
    image: null,
  },
  {
    key: "R-C-8094",
    name: "β-CD-FA",
    slugSource: "beta-CD-FA",
    cas: "",
    purity: "",
    category: "cyclodextrins",
    catalogs: ["R-C-8094"],
    packs: [
      { label: "1 g", usd: 853 },
    ],
    image: null,
  },
  {
    key: "R-PL-0018",
    name: "PBA-β-CD",
    slugSource: "PBA-beta-CD",
    cas: "",
    purity: "",
    category: "cyclodextrins",
    catalogs: ["R-PL-0018"],
    packs: [
      { label: "500 mg", usd: 750 },
      { label: "1 g", usd: 1250 },
    ],
    image: null,
  },
  {
    key: "R-C-7278",
    name: "Maltodecaose",
    cas: "6082-21-9",
    purity: ">95%",
    category: "oligosaccharides",
    catalogs: ["R-C-7278"],
    packs: [
      { label: "10 mg", usd: 1050 },
    ],
    image: null,
  },
  {
    key: "R-C-4900",
    name: "Maltotriose hydrate",
    cas: "1109-28-0",
    purity: "96%",
    category: "oligosaccharides",
    catalogs: ["R-C-4900"],
    packs: [
      { label: "5 g", usd: 325 },
      { label: "10 g", usd: 625 },
      { label: "25 g", usd: 920 },
    ],
    image: null,
  },
  {
    key: "R-C-7400",
    name: "Neoagarotetraose",
    cas: "16033-31-1",
    purity: "",
    category: "oligosaccharides",
    catalogs: ["R-C-7400"],
    packs: [
      { label: "10 mg", usd: 506 },
      { label: "25 mg", usd: 812 },
    ],
    image: null,
  },
  {
    key: "R-C-4937",
    name: "Neoagarobiose",
    cas: "484-58-2",
    purity: ">98%",
    category: "oligosaccharides",
    catalogs: ["R-C-4937"],
    packs: [
      { label: "10 mg", usd: 700 },
    ],
    image: null,
  },
  {
    key: "R-C-7398",
    name: "Biotin-neoagarohexaose",
    cas: "",
    purity: ">90%",
    category: "oligosaccharides",
    catalogs: ["R-C-7398"],
    packs: [
      { label: "10 mg", usd: 653 },
      { label: "25 mg", usd: 965 },
    ],
    image: null,
  },
  {
    key: "R-C-4880",
    name: "D-(+)-Cellotriose",
    cas: "33404-34-1",
    purity: "95%",
    category: "oligosaccharides",
    catalogs: ["R-C-4880"],
    packs: [
      { label: "5 mg", usd: 200 },
      { label: "25 mg", usd: 868 },
      { label: "50 mg", usd: 1680 },
    ],
    image: null,
  },
  {
    key: "R-R-0235",
    name: "L-Psicose",
    cas: "16354-64-6",
    purity: ">90%",
    category: "monosaccharides",
    catalogs: ["R-R-0235"],
    packs: [
      { label: "500 mg", usd: 1100 },
    ],
    image: null,
  },
  {
    key: "R-R-0242",
    name: "5-Ketofructose",
    cas: "1684-29-3",
    purity: ">90%",
    category: "monosaccharides",
    catalogs: ["R-R-0242"],
    packs: [
      { label: "1 g", usd: 110 },
    ],
    image: null,
  },
  {
    key: "R-C-4944",
    name: "Adonitol",
    cas: "488-81-3",
    purity: "99%",
    category: "monosaccharides",
    catalogs: ["R-C-4944"],
    packs: [
      { label: "100 g", usd: 595 },
    ],
    image: null,
  },
  {
    key: "R-C-4905",
    name: "L-Sorbose",
    cas: "87-79-6",
    purity: "98%",
    category: "monosaccharides",
    catalogs: ["R-C-4905"],
    packs: [
      { label: "100 g", usd: 300 },
      { label: "500 g", usd: 1145 },
    ],
    image: null,
  },
  {
    key: "R-C-4925",
    name: "2-Keto-D-gluconic acid hemicalcium salt monohydrate",
    cas: "3470-37-9",
    purity: "99%",
    category: "monosaccharides",
    catalogs: ["R-C-4925"],
    packs: [
      { label: "5 g", usd: 471 },
      { label: "10 g", usd: 845 },
    ],
    image: null,
  },
  {
    key: "R-C-2078",
    name: "Fmoc-Ser(Ac3GalNAcα)-OH",
    slugSource: "Fmoc-Ser(Ac3GalNAcalpha)-OH",
    cas: "120173-57-1",
    purity: ">95%",
    category: "building-blocks",
    catalogs: ["R-C-2078"],
    packs: [
      { label: "100 mg", usd: 550 },
      { label: "200 mg", usd: 730 },
    ],
    image: null,
  },
  {
    key: "R-M-5174",
    name: "GalNAc-SH",
    cas: "",
    purity: ">90%",
    category: "building-blocks",
    catalogs: ["R-M-5174"],
    packs: [
      { label: "50 mg", usd: 685 },
    ],
    image: null,
  },
  {
    key: "R-C-5753",
    name: "Glucose-CHO",
    cas: "",
    purity: "",
    category: "building-blocks",
    catalogs: ["R-C-5753"],
    packs: [
      { label: "100 mg", usd: 295 },
    ],
    image: null,
  },
  {
    key: "R-C-7562",
    name: "Mannose-tetrazine",
    cas: "",
    purity: "",
    category: "building-blocks",
    catalogs: ["R-C-7562"],
    packs: [
      { label: "100 mg", usd: 1450 },
    ],
    image: null,
  },
  {
    key: "R-C-7410",
    name: "Mannose-maleimide",
    cas: "",
    purity: "",
    category: "building-blocks",
    catalogs: ["R-C-7410"],
    packs: [
      { label: "50 mg", usd: 535 },
      { label: "100 mg", usd: 899 },
    ],
    image: null,
  },
  {
    key: "R-C-4927",
    name: "Phenyl α-D-glucopyranoside",
    slugSource: "Phenyl alpha-D-glucopyranoside",
    cas: "4630-62-0",
    purity: ">97%",
    category: "building-blocks",
    catalogs: ["R-C-4927"],
    packs: [
      { label: "1 g", usd: 480 },
    ],
    image: null,
  },
  {
    key: "R-C-7548",
    name: "GalNAz-1-phosphate",
    cas: "1178931-50-4",
    purity: ">90%",
    category: "building-blocks",
    catalogs: ["R-C-7548"],
    packs: [
      { label: "5 mg", usd: 800 },
      { label: "10 mg", usd: 1320 },
    ],
    image: null,
  },
  {
    key: "R-L-120",
    name: "Uridine 5′-diphosphate",
    slugSource: "Uridine 5-diphosphate",
    cas: "",
    purity: ">90%",
    category: "building-blocks",
    catalogs: ["R-L-120"],
    packs: [
      { label: "500 mg", usd: 430 },
      { label: "1 g", usd: 720 },
    ],
    image: null,
  },
  {
    key: "R-R-4800",
    name: "Uridine 3,5-diphosphate",
    cas: "2922-95-4",
    purity: ">90%",
    category: "building-blocks",
    catalogs: ["R-R-4800"],
    packs: [
      { label: "5 mg", usd: 700 },
      { label: "10 mg", usd: 1150 },
    ],
    image: null,
  },
  {
    key: "R-R-2033",
    name: "Swainsonine",
    cas: "72741-87-8",
    purity: ">90%",
    category: "building-blocks",
    catalogs: ["R-R-2033"],
    packs: [
      { label: "1 mg", usd: 280 },
      { label: "2 mg", usd: 460 },
    ],
    image: null,
  },
  {
    key: "R-R-1001",
    name: "N-Nonyldeoxynojirimycin",
    cas: "81117-35-3",
    purity: ">90%",
    category: "building-blocks",
    catalogs: ["R-R-1001"],
    packs: [
      { label: "5 mg", usd: 530 },
      { label: "50 mg", usd: 850 },
      { label: "100 mg", usd: 1370 },
    ],
    image: null,
  },
  {
    key: "R-L-043",
    name: "Biotin-mannose",
    cas: "",
    purity: ">90%",
    category: "building-blocks",
    catalogs: ["R-L-043"],
    packs: [
      { label: "10 mg", usd: 439 },
      { label: "20 mg", usd: 818 },
    ],
    image: null,
  },
  {
    key: "R-L-007",
    name: "Mannose-NHS ester",
    cas: "",
    purity: ">90%",
    category: "building-blocks",
    catalogs: ["R-L-007"],
    packs: [
      { label: "100 mg", usd: 630 },
    ],
    image: null,
  },
  {
    key: "R-OR-575",
    name: "Mannose-octadecylamine",
    cas: "",
    purity: "",
    category: "glycolipids",
    catalogs: ["R-OR-575"],
    packs: [
      { label: "100 mg", usd: 380 },
      { label: "500 mg", usd: 700 },
    ],
    image: null,
  },
  {
    key: "R-C-8053",
    name: "Poria cocos polysaccharide",
    cas: "",
    purity: "",
    category: "polysaccharides",
    catalogs: ["R-C-8053"],
    packs: [
      { label: "250 mg", usd: 550 },
      { label: "500 mg", usd: 895 },
    ],
    image: null,
  },
  {
    key: "R-C-4943",
    name: "Astragalus polysaccharide",
    cas: "89250-26-0",
    purity: ">98%",
    category: "polysaccharides",
    catalogs: ["R-C-4943"],
    packs: [
      { label: "250 mg", usd: 670 },
      { label: "500 mg", usd: 1050 },
    ],
    image: null,
  },
  {
    key: "R-C-4920",
    name: "Zymosan A",
    cas: "58856-93-2",
    purity: "",
    category: "polysaccharides",
    catalogs: ["R-C-4920"],
    packs: [
      { label: "250 mg", usd: 350 },
      { label: "1 g", usd: 500 },
      { label: "2 g", usd: 890 },
    ],
    image: null,
  },
  {
    key: "R-FD-011",
    name: "Dextran-amine",
    cas: "",
    purity: ">90%",
    category: "polysaccharides",
    catalogs: ["R-FD-011"],
    packs: [
      { label: "100 mg", usd: 200 },
      { label: "250 mg", usd: 390 },
      { label: "500 mg", usd: 550 },
    ],
    image: null,
  },
  {
    key: "R-FD-012",
    name: "Dextran-thiol",
    cas: "",
    purity: "",
    category: "polysaccharides",
    catalogs: ["R-FD-012"],
    packs: [
      { label: "500 mg", usd: 700 },
      { label: "1 g", usd: 1150 },
    ],
    image: null,
  },
  {
    key: "R-FD-013",
    name: "Dextran-azide",
    cas: "",
    purity: "",
    category: "polysaccharides",
    catalogs: ["R-FD-013"],
    packs: [
      { label: "100 mg", usd: 1300 },
      { label: "250 mg", usd: 2800 },
    ],
    image: null,
  },
  {
    key: "R-FD-014",
    name: "Dextran-maleimide",
    cas: "",
    purity: ">90%",
    category: "polysaccharides",
    catalogs: ["R-FD-014"],
    packs: [
      { label: "500 mg", usd: 700 },
      { label: "1 g", usd: 1150 },
    ],
    image: null,
  },
  {
    key: "R-FD-015",
    name: "Dextran-alkyne",
    cas: "",
    purity: ">90%",
    category: "polysaccharides",
    catalogs: ["R-FD-015"],
    packs: [
      { label: "100 mg", usd: 400 },
      { label: "500 mg", usd: 850 },
      { label: "1 g", usd: 1350 },
    ],
    image: null,
  },
  {
    key: "R-FD-016",
    name: "Dextran-NHS",
    cas: "",
    purity: ">90%",
    category: "polysaccharides",
    catalogs: ["R-FD-016"],
    packs: [
      { label: "500 mg", usd: 650 },
      { label: "1 g", usd: 1055 },
    ],
    image: null,
  },
  {
    key: "R-FD-017",
    name: "Dextran-biotin",
    cas: "",
    purity: ">90%",
    category: "polysaccharides",
    catalogs: ["R-FD-017"],
    packs: [
      { label: "100 mg", usd: 450 },
      { label: "500 mg", usd: 850 },
      { label: "1 g", usd: 1350 },
    ],
    image: null,
  },
  {
    key: "R-C-7392",
    name: "Dextran-CHO",
    cas: "",
    purity: ">90%",
    category: "polysaccharides",
    catalogs: ["R-C-7392"],
    packs: [
      { label: "1 g", usd: 685 },
    ],
    image: null,
  },
  {
    key: "R-C-7831",
    name: "Dextran 10 kDa carboxyl",
    cas: "",
    purity: ">90%",
    category: "polysaccharides",
    catalogs: ["R-C-7831"],
    packs: [
      { label: "100 mg", usd: 650 },
      { label: "200 mg", usd: 985 },
    ],
    image: null,
  },
  {
    key: "R-C-5143",
    name: "Oxidized dextran 10 kDa",
    cas: "",
    purity: ">95%",
    category: "polysaccharides",
    catalogs: ["R-C-5143"],
    packs: [
      { label: "2 g", usd: 725 },
      { label: "3 g", usd: 1150 },
      { label: "4 g", usd: 1750 },
    ],
    image: null,
  },
  {
    key: "R-M-401",
    name: "Dextran 5 kDa SS-NHS",
    cas: "",
    purity: ">95%",
    category: "polysaccharides",
    catalogs: ["R-M-401"],
    packs: [
      { label: "100 mg", usd: 550 },
    ],
    image: null,
  },
  {
    key: "R-HF-003",
    name: "Hyaluronate-amine",
    cas: "",
    purity: "",
    category: "polysaccharides",
    catalogs: ["R-HF-003"],
    packs: [
      { label: "100 mg", usd: 300 },
      { label: "500 mg", usd: 700 },
    ],
    image: null,
  },
  {
    key: "R-HF-004",
    name: "Hyaluronate-maleimide",
    cas: "",
    purity: "",
    category: "polysaccharides",
    catalogs: ["R-HF-004"],
    packs: [
      { label: "100 mg", usd: 735 },
      { label: "500 mg", usd: 1105 },
    ],
    image: null,
  },
  {
    key: "R-HF-005",
    name: "Hyaluronate-thiol",
    cas: "",
    purity: "",
    category: "polysaccharides",
    catalogs: ["R-HF-005"],
    packs: [
      { label: "100 mg", usd: 700 },
      { label: "500 mg", usd: 1085 },
    ],
    image: null,
  },
  {
    key: "R-HF-007",
    name: "Hyaluronate-biotin",
    cas: "",
    purity: "",
    category: "polysaccharides",
    catalogs: ["R-HF-007"],
    packs: [
      { label: "100 mg", usd: 600 },
      { label: "250 mg", usd: 950 },
    ],
    image: null,
  },
  {
    key: "R-HF-006",
    name: "Hyaluronate-NHS",
    cas: "",
    purity: "",
    category: "polysaccharides",
    catalogs: ["R-HF-006"],
    packs: [
      { label: "100 mg", usd: 300 },
      { label: "500 mg", usd: 700 },
    ],
    image: null,
  },
  {
    key: "R-C-7391",
    name: "Alginate-amine",
    cas: "",
    purity: ">90%",
    category: "polysaccharides",
    catalogs: ["R-C-7391"],
    packs: [
      { label: "1 g", usd: 1050 },
    ],
    image: null,
  },
  {
    key: "R-C-848",
    name: "Alginate-thiol",
    cas: "",
    purity: ">90%",
    category: "polysaccharides",
    catalogs: ["R-C-848"],
    packs: [
      { label: "1 g", usd: 1050 },
    ],
    image: null,
  },
  {
    key: "R-C-7735",
    name: "Fucoidan-biotin",
    cas: "",
    purity: "",
    category: "polysaccharides",
    catalogs: ["R-C-7735"],
    packs: [
      { label: "5 mg", usd: 550 },
      { label: "10 mg", usd: 895 },
    ],
    image: null,
  },
];

const usd = (amount) => `$${Number(amount).toFixed(2)}`;

/** The internal price label, in the same format as the other catalogue fills. */
export const supplierPriceLabel = (packs) =>
  packs.map((pack) => `${usd(pack.usd)} (${pack.label})`).join("; ");

export const supplierCatalogLabel = (product) => (product.catalogs ?? []).join("; ");

/** "10 mg" or "5 mg and 10 mg" — a sentence that reads for one pack too. */
export function packSentence(packs) {
  const labels = packs.map((pack) => pack.label);
  if (labels.length <= 1) return labels[0] ?? "";
  return `${labels.slice(0, -1).join(", ")} and ${labels.at(-1)}`;
}

/** What the compound is, in one word, for the first line of the About copy. */
export const nounFor = (categorySlug) => CATEGORIES[categorySlug]?.noun ?? "carbohydrate";

export const FAMILY_NOUN = CATEGORIES[CATEGORY_SLUG].noun;

/**
 * The slug: the compound name, plus the CAS number when one is real. Where the
 * display name uses a Greek letter, `slugSource` spells it so the URL keeps it
 * (β becomes `beta`, α becomes `alpha`).
 */
export const listingSlug = (product) =>
  `${slugify(product.slugSource ?? product.name).slice(0, 80).replace(/-+$/, "")}` +
  `${isValidCas(product.cas) ? `-cas-${product.cas}` : ""}`;

/** The public URL of the compound's drawing, or null when none was published. */
export const structureSrc = (product) => (product.image ? `${STRUCTURE_DIR}/${product.image}` : null);

export const structureAlt = (product) =>
  `${product.name}${isValidCas(product.cas) ? `, CAS ${product.cas}` : ""} — chemical structure`;

export function attributesFor(product) {
  return {
    ...(product.purity ? { Purity: product.purity } : {}),
    "supplier catalog number": supplierCatalogLabel(product),
    "supplier price": supplierPriceLabel(product.packs),
  };
}

/** The long About copy for one listing. Every sentence is true of the row. */
export function describeListing(product, { packs } = {}) {
  const packList = packs ?? product.packs;
  const purity = String(product.purity ?? "").trim();
  const noun = nounFor(product.category ?? CATEGORY_SLUG);
  return [
    `${product.name}${isValidCas(product.cas) ? ` (CAS ${product.cas})` : ""} is a ${noun} ` +
      `supplied to order by GlycoDepot for laboratory research.`,
    `${purity ? `Purity ${purity} as specified. ` : ""}Supplied in ${packSentence(packList)}. ` +
      `Every quotation is confirmed against the batch on hand, and the lot-specific certificate of analysis — identity, ` +
      `purity and the analytical method behind the figure — travels with the shipment.`,
    `The catalogue name is the compound's short name, so an abbreviation in it is ` +
      `part of the specification rather than a description of the pack.`,
    `Pricing is by quotation instead of a list price: the pack you need and the batch on the shelf both move the figure. ` +
      `Ask for the pack size you want and GlycoDepot comes back with price, lead time and the CoA for that lot.`,
    `For research use only. Not for human or veterinary diagnostic or therapeutic use.`,
  ].join("\n\n");
}

/**
 * Supplier identity is internal: no customer-visible string names the supplier.
 * True when a stored row's copy still does, so the importer can rewrite it.
 */
export const SUPPLIER_WORDING = /ruixi/i;

export function namesSupplier(stored) {
  return SUPPLIER_WORDING.test(
    `${stored?.description ?? ""} ${stored?.short_description ?? ""} ${stored?.seo_description ?? ""} ` +
      `${stored?.shortDescription ?? ""} ${stored?.seoDescription ?? ""}`,
  );
}

export function shortDescriptionFor(product, { packs } = {}) {
  const packList = packs ?? product.packs;
  const purity = String(product.purity ?? "").trim();
  return (
    `${product.name}${isValidCas(product.cas) ? ` (CAS ${product.cas})` : ""} — ` +
    `${purity ? `${purity} purity, ` : ""}${packSentence(packList)}. Quote-based pricing with a lot-specific CoA.`
  );
}

export const seoTitleFor = (product) =>
  `${product.name}${isValidCas(product.cas) ? `, CAS ${product.cas}` : ""} | GlycoDepot`;

/** Meta description: 158 characters, cut at a word, never mid-token. */
export function seoDescriptionFor(product, { packs } = {}) {
  const packList = packs ?? product.packs;
  const purity = String(product.purity ?? "").trim();
  const lead = isValidCas(product.cas) ? `CAS ${product.cas}: ` : "";
  const closing = "Request a quote with a lot-specific CoA from GlycoDepot.";
  const body =
    `${lead}${product.name}. ${purity ? `${purity} pure, ` : ""}${packSentence(packList)}.`
      .replace(/\s+/g, " ")
      .trim();
  const full = `${body} ${closing}`;
  if (full.length <= 158) return full;
  // A long compound name loses its tail, never the closing line: the offer is
  // what the snippet is for.
  const allowance = 158 - closing.length - 3;
  const cut = body.slice(0, allowance);
  const space = cut.lastIndexOf(" ");
  const head = (space > 30 ? cut.slice(0, space) : cut).replace(/[,;:.]$/, "");
  return `${head} … ${closing}`;
}

export const focusKeywordFor = (product) =>
  isValidCas(product.cas) ? `CAS ${product.cas}` : product.name;

/** Everything the importer writes for one compound, resolved once. */
export function buildListing(product) {
  const slug = listingSlug(product);
  const image = structureSrc(product);
  return {
    id: `${ID_PREFIX}${product.key}`,
    name: product.name,
    slug,
    cas: isValidCas(product.cas) ? product.cas : "",
    categorySlug: product.category ?? CATEGORY_SLUG,
    packs: product.packs,
    attributes: attributesFor(product),
    shortDescription: shortDescriptionFor(product),
    description: describeListing(product),
    seoTitle: seoTitleFor(product),
    seoDescription: seoDescriptionFor(product),
    focusKeyword: focusKeywordFor(product),
    images: [
      { src: cardSrc(slug), alt: product.name },
      ...(image ? [{ src: image, alt: structureAlt(product) }] : []),
    ],
  };
}

export const LISTINGS = PRODUCTS.map(buildListing);
