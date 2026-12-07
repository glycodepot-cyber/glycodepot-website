import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

import {
  findSugarRings,
  idealChair,
  isChairRing,
  parseMolblock,
  renderChairSvg,
  toHeavyAtoms,
} from "../scripts/chair-drawing.mjs";
import { chairFile, chairSrc } from "../scripts/fetch-glycomindsynth-chairs.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const MANIFEST = path.join(ROOT, "lib", "data", "glycomindsynth-chairs.json");
const CHAIR_DIR = path.join(ROOT, "public", "products", "glycomindsynth", "chairs");

/** Serialise atoms and bonds as a V2000 molfile, the format PubChem hands back. */
function molblock(atoms, bonds) {
  const lines = [
    "synthetic",
    "  glyco",
    "",
    `${String(atoms.length).padStart(3)}${String(bonds.length).padStart(3)}  0  0  0  0  0  0  0  0999 V2000`,
  ];
  for (const [el, x, y, z] of atoms) {
    lines.push(
      `${x.toFixed(4).padStart(10)}${y.toFixed(4).padStart(10)}${z.toFixed(4).padStart(10)} ${el.padEnd(3)} 0  0  0  0  0  0  0  0  0  0  0  0`,
    );
  }
  for (const [a, b, order = 1] of bonds) {
    lines.push(`${String(a + 1).padStart(3)}${String(b + 1).padStart(3)}${String(order).padStart(3)}  0  0  0  0`);
  }
  lines.push("M  END");
  return `${lines.join("\n")}\n`;
}

/** A pyranose ring in a chair, with an `OH` on the first carbon. */
function pyranoseChair({ pucker = true } = {}) {
  const ring = idealChair().map(([x, y, z]) => (pucker ? [x, y, z] : [x, y, 0]));
  const atoms = [
    ["O", ...ring[0]],
    ["C", ...ring[1]],
    ["C", ...ring[2]],
    ["C", ...ring[3]],
    ["C", ...ring[4]],
    ["C", ...ring[5]],
    ["O", 2.0, 0.4, 0.9],
    ["H", 2.7, 0.6, 1.3],
  ];
  const bonds = [
    [0, 1],
    [1, 2],
    [2, 3],
    [3, 4],
    [4, 5],
    [5, 0],
    [1, 6],
    [6, 7],
  ];
  return molblock(atoms, bonds);
}

test("parseMolblock reads atoms, bonds and orders, and refuses junk", () => {
  const parsed = parseMolblock(pyranoseChair());
  assert.equal(parsed.atoms.length, 8);
  assert.equal(parsed.bonds.length, 8);
  assert.equal(parsed.atoms[0].el, "O");
  assert.equal(parsed.atoms[6].el, "O");

  assert.equal(parseMolblock(""), null);
  assert.equal(parseMolblock("only\nthree\nlines"), null);
  assert.equal(parseMolblock("name\n  prog\n\n  9  9  0  0  0  0  0  0  0  0999 V2000\n"), null);
});

test("a hydrogen on a heteroatom becomes part of its label", () => {
  const structure = toHeavyAtoms(parseMolblock(pyranoseChair()));
  assert.equal(structure.atoms.length, 7, "the explicit hydrogen is dropped");
  const oxygen = structure.atoms.findIndex((atom, index) => atom.el === "O" && structure.hydrogens.get(index) === 1);
  assert.ok(oxygen >= 0, "the hydroxyl oxygen keeps one hydrogen");
});

test("findSugarRings finds the ring through the sugar oxygen, six-membered first", () => {
  const structure = toHeavyAtoms(parseMolblock(pyranoseChair()));
  const rings = findSugarRings(structure);
  assert.equal(rings.length, 1);
  assert.equal(rings[0].size, 6);
  assert.equal(structure.atoms[rings[0].oxygen].el, "O");

  // The hydroxyl oxygen is not part of a ring, so it contributes none.
  const chain = toHeavyAtoms(
    parseMolblock(molblock([["O", 0, 0, 0], ["C", 1.2, 0, 0], ["O", 2.4, 0, 0]], [[0, 1], [1, 2]])),
  );
  assert.deepEqual(findSugarRings(chain), []);
});

test("the chair test accepts a chair and rejects flat rings and boats", () => {
  assert.equal(isChairRing(idealChair()), true);
  assert.equal(isChairRing(idealChair().map(([x, y]) => [x, y, 0])), false);

  // Two neighbouring atoms on the same side of the mean plane: a boat, not a chair.
  const boat = idealChair().map(([x, y], index) => [x, y, [1, 1, -1, 1, -1, -1][index]]);
  assert.equal(isChairRing(boat), false);
});

test("a pyranose chair is drawn as SVG, with its heteroatoms labelled", () => {
  const drawn = renderChairSvg(pyranoseChair());
  assert.equal(drawn.reason, null);
  assert.equal(drawn.ringSize, 6);
  assert.match(drawn.svg, /^<svg /);
  assert.match(drawn.svg, /<\/svg>$/);
  assert.ok(!/NaN|Infinity/.test(drawn.svg), "no unset coordinates leak into the drawing");
  assert.match(drawn.svg, />OH</, "the hydroxyl is labelled, not left as a bare vertex");
  assert.ok(drawn.rmsd < 0.05, "a ring that already is a chair fits it almost exactly");
});

test("a flat ring and a furanose are refused rather than forced into a chair", () => {
  const flat = renderChairSvg(pyranoseChair({ pucker: false }));
  assert.equal(flat.svg, null);
  assert.equal(flat.reason, "not-a-chair");

  // Ribose: a five-membered ring, which has no chair form to draw.
  const furanose = molblock(
    [
      ["O", 0, 0, 0.4],
      ["C", 1.2, 0, -0.2],
      ["C", 0.7, 1.1, 0.3],
      ["C", -0.7, 1.1, 0.2],
      ["C", -1.2, 0, -0.3],
    ],
    [
      [0, 1],
      [1, 2],
      [2, 3],
      [3, 4],
      [4, 0],
    ],
  );
  const drawn = renderChairSvg(furanose);
  assert.equal(drawn.svg, null);
  assert.equal(drawn.reason, "no-pyranose-ring");
});

test("every committed chair drawing has a file, and vice versa", () => {
  const manifest = JSON.parse(fs.readFileSync(MANIFEST, "utf-8"));
  const drawings = Object.entries(manifest.drawings ?? {});
  assert.ok(drawings.length > 0, "the chair drawings are committed with the manifest");

  const onDisk = new Set(fs.readdirSync(CHAIR_DIR));
  for (const [supplierId, entry] of drawings) {
    assert.match(supplierId, /^\d+$/, "drawings are keyed by the supplier's catalogue number");
    assert.equal(entry.file, chairFile(supplierId));
    assert.ok(Number.isInteger(entry.cid), "each drawing names the PubChem record it came from");
    assert.equal(entry.ringSize, 6);
    assert.ok(onDisk.has(entry.file), `${entry.file} exists on disk`);

    const svg = fs.readFileSync(path.join(CHAIR_DIR, entry.file), "utf-8");
    assert.match(svg, /^<svg /);
    assert.match(svg, /<\/svg>\s*$/);
    assert.ok(svg.length > 600, "a drawing is more than an empty canvas");
    assert.ok(!/NaN|Infinity/.test(svg));
    assert.equal(chairSrc(supplierId), `/products/glycomindsynth/chairs/${entry.file}`);
  }

  for (const file of onDisk) {
    assert.ok(
      drawings.some(([, entry]) => entry.file === file),
      `${file} is listed in the manifest`,
    );
  }
});
