#!/usr/bin/env node
/**
 * Draw a sugar ring as a chair — the way a chemist reads an anomeric centre.
 *
 * Neither PubChem nor the supplier draws chairs: both publish the flat ring. A
 * chair is not a styling choice anyway, it is a fact about the molecule's
 * geometry, so it has to come from a geometry. This module takes a PubChem 3D
 * conformer and:
 *
 *  1. drops the hydrogens, remembering how many sat on each heteroatom so an
 *     `O` is drawn as `OH`;
 *  2. finds the pyranose ring — the six-membered ring that passes through an
 *     oxygen;
 *  3. rotates the whole conformer so that ring lands exactly on an idealised
 *     chair. The rotation is rigid, so every substituent keeps the face of the
 *     ring the conformer put it on: axial stays axial, up stays up. Only the
 *     shape of the ring is idealised, which is exactly what a hand-drawn chair
 *     does;
 *  4. draws the result with the far side of the ring lighter and thinner, which
 *     is what makes a chair read as a ring standing in space rather than a flat
 *     polygon.
 *
 * If the ring is not a chair (a boat, a furanose) the alignment is poor and no
 * drawing is returned: a forced chair would be a claim about the compound that
 * the data does not support.
 *
 * The output is deterministic — the same molfile always draws the same picture —
 * so the drawings can be committed and diffed. Nothing here touches the network.
 */

const RAD = (degrees) => (degrees * Math.PI) / 180;

const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const mul = (a, k) => [a[0] * k, a[1] * k, a[2] * k];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const norm = (a) => Math.hypot(a[0], a[1], a[2]);
const unit = (a) => {
  const length = norm(a);
  return length < 1e-9 ? [0, 0, 0] : mul(a, 1 / length);
};

/** Atom colours for the heteroatoms a carbohydrate actually contains. */
const ATOM_COLOURS = {
  O: "#b3261e",
  N: "#1d4f9c",
  S: "#8a6d00",
  P: "#a35200",
  Cl: "#1b7a3d",
  Br: "#8a3b1e",
  F: "#1b7a3d",
  I: "#6b3d8a",
};
const DEFAULT_ATOM_COLOUR = "#1f2328";
const BOND_COLOUR = "#24272c";

/** Blend two `#rrggbb` colours; `t` = 1 is fully the second one. */
function mixColours(from, to, t) {
  const a = Number.parseInt(from.slice(1), 16);
  const b = Number.parseInt(to.slice(1), 16);
  const channel = (shift) => {
    const value = Math.round(((a >> shift) & 255) * (1 - t) + ((b >> shift) & 255) * t);
    return Math.min(255, Math.max(0, value));
  };
  const hex = (value) => value.toString(16).padStart(2, "0");
  return `#${hex(channel(16))}${hex(channel(8))}${hex(channel(0))}`;
}

/**
 * Read a V2000 molfile. Returns atoms in molfile order and bonds as zero-based
 * index pairs with their order; anything else (a V3000 file, a truncated block)
 * comes back as null rather than as a half-read structure.
 */
export function parseMolblock(text) {
  const lines = String(text ?? "").split(/\r?\n/);
  if (lines.length < 4) return null;
  const counts = lines[3];
  const atomCount = Number.parseInt(counts.slice(0, 3), 10);
  const bondCount = Number.parseInt(counts.slice(3, 6), 10);
  if (!Number.isFinite(atomCount) || !Number.isFinite(bondCount)) return null;
  if (lines.length < 4 + atomCount + bondCount) return null;

  const atoms = [];
  for (let index = 0; index < atomCount; index += 1) {
    const line = lines[4 + index];
    const x = Number.parseFloat(line.slice(0, 10));
    const y = Number.parseFloat(line.slice(10, 20));
    const z = Number.parseFloat(line.slice(20, 30));
    const el = line.slice(31, 34).trim();
    if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(z) || !el) return null;
    atoms.push({ el, x, y, z });
  }

  const bonds = [];
  for (let index = 0; index < bondCount; index += 1) {
    const line = lines[4 + atomCount + index];
    const a = Number.parseInt(line.slice(0, 3), 10) - 1;
    const b = Number.parseInt(line.slice(3, 6), 10) - 1;
    const order = Number.parseInt(line.slice(6, 9), 10) || 1;
    if (a < 0 || b < 0 || a >= atomCount || b >= atomCount) return null;
    bonds.push({ a, b, order });
  }
  return { atoms, bonds };
}

const position = (atom) => [atom.x, atom.y, atom.z];

function centroidOf(points) {
  const total = points.reduce((sum, point) => add(sum, point), [0, 0, 0]);
  return mul(total, 1 / Math.max(points.length, 1));
}

/**
 * Heavy atoms only. A hydrogen on carbon is implicit in a skeletal drawing; one
 * on a heteroatom is not, so its count is carried over to the label (`OH`,
 * `NH2`).
 */
export function toHeavyAtoms(structure) {
  const indexOf = new Map();
  const atoms = [];
  const hydrogens = new Map();
  structure.atoms.forEach((atom, index) => {
    if (atom.el === "H") return;
    indexOf.set(index, atoms.length);
    atoms.push({ el: atom.el, x: atom.x, y: atom.y, z: atom.z });
    hydrogens.set(atoms.length - 1, 0);
  });

  for (const bond of structure.bonds) {
    const aIsHeavy = indexOf.has(bond.a);
    const bIsHeavy = indexOf.has(bond.b);
    if (aIsHeavy === bIsHeavy) continue;
    const heavy = indexOf.get(aIsHeavy ? bond.a : bond.b);
    if (atoms[heavy].el === "C") continue;
    hydrogens.set(heavy, (hydrogens.get(heavy) ?? 0) + 1);
  }

  const bonds = [];
  for (const bond of structure.bonds) {
    if (!indexOf.has(bond.a) || !indexOf.has(bond.b)) continue;
    bonds.push({ a: indexOf.get(bond.a), b: indexOf.get(bond.b), order: bond.order });
  }

  const adjacency = atoms.map(() => []);
  for (const bond of bonds) {
    adjacency[bond.a].push(bond.b);
    adjacency[bond.b].push(bond.a);
  }

  return { atoms, bonds, adjacency, hydrogens };
}

function shortestPath(adjacency, start, goal, blocked) {
  if (start === goal) return [start];
  const previous = new Map([[start, -1]]);
  const queue = [start];
  while (queue.length > 0) {
    const node = queue.shift();
    for (const next of adjacency[node] ?? []) {
      if (next === blocked || previous.has(next)) continue;
      previous.set(next, node);
      if (next === goal) {
        const path = [goal];
        let cursor = node;
        while (cursor !== -1) {
          path.unshift(cursor);
          cursor = previous.get(cursor);
        }
        return path;
      }
      queue.push(next);
    }
  }
  return null;
}

/**
 * Sugar rings in the structure, in ring order: every five- or six-membered ring
 * that passes through an oxygen. Six-membered rings come first, because a
 * pyranose is the chair anyone means when they ask for one.
 */
export function findSugarRings(structure) {
  const rings = [];
  const seen = new Set();
  structure.atoms.forEach((atom, oxygen) => {
    if (atom.el !== "O") return;
    const neighbours = structure.adjacency[oxygen] ?? [];
    for (let i = 0; i < neighbours.length; i += 1) {
      for (let j = i + 1; j < neighbours.length; j += 1) {
        const path = shortestPath(structure.adjacency, neighbours[i], neighbours[j], oxygen);
        if (!path) continue;
        const size = path.length + 1;
        if (size !== 5 && size !== 6) continue;
        const ring = [oxygen, ...path];
        const key = [...ring].sort((a, b) => a - b).join(",");
        if (seen.has(key)) continue;
        seen.add(key);
        rings.push({ oxygen, atoms: ring, size });
      }
    }
  });
  return rings.sort((a, b) => b.size - a.size);
}

/** Symmetric 3×3 eigen-decomposition by Jacobi rotation. */
function jacobiEigen3(matrix) {
  const a = matrix.map((row) => [...row]);
  const v = [
    [1, 0, 0],
    [0, 1, 0],
    [0, 0, 1],
  ];
  for (let sweep = 0; sweep < 32; sweep += 1) {
    let off = 0;
    for (let p = 0; p < 3; p += 1) {
      for (let q = p + 1; q < 3; q += 1) off += a[p][q] * a[p][q];
    }
    if (off < 1e-18) break;
    for (let p = 0; p < 3; p += 1) {
      for (let q = p + 1; q < 3; q += 1) {
        if (Math.abs(a[p][q]) < 1e-14) continue;
        const theta = (a[q][q] - a[p][p]) / (2 * a[p][q]);
        const t = Math.sign(theta || 1) / (Math.abs(theta) + Math.sqrt(theta * theta + 1));
        const c = 1 / Math.sqrt(t * t + 1);
        const s = t * c;
        for (let k = 0; k < 3; k += 1) {
          const akp = a[k][p];
          const akq = a[k][q];
          a[k][p] = c * akp - s * akq;
          a[k][q] = s * akp + c * akq;
        }
        for (let k = 0; k < 3; k += 1) {
          const apk = a[p][k];
          const aqk = a[q][k];
          a[p][k] = c * apk - s * aqk;
          a[q][k] = s * apk + c * aqk;
        }
        for (let k = 0; k < 3; k += 1) {
          const vkp = v[k][p];
          const vkq = v[k][q];
          v[k][p] = c * vkp - s * vkq;
          v[k][q] = s * vkp + c * vkq;
        }
      }
    }
  }
  return {
    values: [a[0][0], a[1][1], a[2][2]],
    vectors: [
      [v[0][0], v[1][0], v[2][0]],
      [v[0][1], v[1][1], v[2][1]],
      [v[0][2], v[1][2], v[2][2]],
    ],
  };
}

const determinant3 = (m) =>
  m[0][0] * (m[1][1] * m[2][2] - m[1][2] * m[2][1]) -
  m[0][1] * (m[1][0] * m[2][2] - m[1][2] * m[2][0]) +
  m[0][2] * (m[1][0] * m[2][1] - m[1][1] * m[2][0]);

/** Singular value decomposition of a 3×3 matrix, via the symmetric eigen solver. */
function svd3(matrix) {
  const ata = [
    [0, 0, 0],
    [0, 0, 0],
    [0, 0, 0],
  ];
  for (let i = 0; i < 3; i += 1) {
    for (let j = 0; j < 3; j += 1) {
      let sum = 0;
      for (let k = 0; k < 3; k += 1) sum += matrix[k][i] * matrix[k][j];
      ata[i][j] = sum;
    }
  }
  const { values, vectors } = jacobiEigen3(ata);
  const order = [0, 1, 2].sort((a, b) => values[b] - values[a]);
  const singular = order.map((index) => Math.sqrt(Math.max(values[index], 0)));
  const v = order.map((index) => vectors[index]); // rows are the right singular vectors
  const u = v.map((rightVector) => {
    const projected = [0, 1, 2].map((row) =>
      matrix[row][0] * rightVector[0] + matrix[row][1] * rightVector[1] + matrix[row][2] * rightVector[2],
    );
    const sigma = Math.hypot(projected[0], projected[1], projected[2]);
    return sigma < 1e-12 ? [0, 0, 0] : mul(projected, 1 / sigma);
  });
  return { u, v, singular };
}

/**
 * The idealised chair, in three dimensions: six ring atoms at the corners of a
 * puckered hexagon, alternating above and below the ring's mean plane. Bond
 * length is 1.
 *
 * `flip: true` gives the same chair puckered the other way — a conformer can
 * legitimately be in either, and the alignment picks the one it is actually in.
 */
export function idealChair({ flip = false } = {}) {
  const radius = 1;
  const height = 0.25 * (flip ? -1 : 1);
  const points = [];
  for (let index = 0; index < 6; index += 1) {
    const angle = RAD(60 * index);
    points.push([
      radius * Math.cos(angle),
      radius * Math.sin(angle),
      index % 2 === 0 ? height : -height,
    ]);
  }
  return points;
}

/** Rotate `points` by `rotation` about their centroid and drop them on `centre`. */
function rotateOnto(points, rotation, centre, from) {
  return points.map((point) => {
    const local = sub(point, from);
    return [
      rotation[0][0] * local[0] + rotation[0][1] * local[1] + rotation[0][2] * local[2] + centre[0],
      rotation[1][0] * local[0] + rotation[1][1] * local[1] + rotation[1][2] * local[2] + centre[1],
      rotation[2][0] * local[0] + rotation[2][1] * local[1] + rotation[2][2] * local[2] + centre[2],
    ];
  });
}

/**
 * Kabsch: the rotation that brings the conformer's ring onto the ideal chair
 * with the least squared error, plus the residual. A proper rotation only — a
 * reflection would turn the compound into its enantiomer.
 */
function alignToTemplate(ringPoints, template) {
  const from = centroidOf(ringPoints);
  const to = centroidOf(template);
  const covariance = [
    [0, 0, 0],
    [0, 0, 0],
    [0, 0, 0],
  ];
  for (let index = 0; index < ringPoints.length; index += 1) {
    const a = sub(ringPoints[index], from);
    const b = sub(template[index], to);
    for (let i = 0; i < 3; i += 1) {
      for (let j = 0; j < 3; j += 1) covariance[i][j] += a[i] * b[j];
    }
  }

  const { u, v } = svd3(covariance);
  // R = V·Uᵀ is the rotation that carries the conformer's ring onto the chair.
  let rotation = [0, 1, 2].map((row) =>
    [0, 1, 2].map((column) => v[0][row] * u[0][column] + v[1][row] * u[1][column] + v[2][row] * u[2][column]),
  );
  if (determinant3(rotation) < 0) {
    // Flip the least significant axis so the fit stays a rotation.
    for (let row = 0; row < 3; row += 1) rotation[row][2] = -rotation[row][2];
  }

  const moved = rotateOnto(ringPoints, rotation, to, from);
  let sum = 0;
  for (let index = 0; index < moved.length; index += 1) {
    const delta = sub(moved[index], template[index]);
    sum += dot(delta, delta);
  }
  return { rotation, translation: { from, to }, rmsd: Math.sqrt(sum / moved.length) };
}

/**
 * Where the page's axes sit relative to the ideal chair. Looking at the chair
 * from about a third of a bond above its mean plane is what produces the classic
 * two-zigzag drawing; looking straight down would give a flat hexagon.
 */
const VIEW_TILT = RAD(34);
const SCREEN = {
  right: [1, 0, 0],
  up: [0, Math.cos(VIEW_TILT), Math.sin(VIEW_TILT)],
  intoPage: [0, -Math.sin(VIEW_TILT), Math.cos(VIEW_TILT)],
};

/**
 * Rotate every atom of the conformer so its sugar ring becomes the ideal chair,
 * and return the page coordinates plus each atom's distance toward the viewer.
 */
export function chairProjection(structure, ring) {
  const positions = structure.atoms.map(position);
  const ringPoints = ring.atoms.map((index) => positions[index]);

  // Work in bond-length units so a residual means the same thing whatever the
  // compound: a chair fits within a small fraction of a bond, a boat does not.
  const templateBond = norm(sub(idealChair()[0], idealChair()[1]));
  let ringBond = 0;
  for (let index = 0; index < ringPoints.length; index += 1) {
    ringBond += norm(sub(ringPoints[(index + 1) % ringPoints.length], ringPoints[index]));
  }
  ringBond /= ringPoints.length;
  const scaleToBond = ringBond > 1e-6 ? templateBond / ringBond : 1;

  const centreOfRing = centroidOf(ringPoints);
  const scaled = positions.map((point) => add(mul(sub(point, centreOfRing), scaleToBond), centreOfRing));
  const scaledRing = ring.atoms.map((index) => scaled[index]);

  // Which ring atom sits at which chair corner, and which way round, is part of
  // the fit: the ring has to be given to Kabsch in the chair's own order.
  let best = null;
  for (const flip of [false, true]) {
    const template = idealChair({ flip });
    for (let offset = 0; offset < 6; offset += 1) {
      for (const direction of [1, -1]) {
        const ordered = template.map((_, step) => scaledRing[(((offset + direction * step) % 6) + 6) % 6]);
        const aligned = alignToTemplate(ordered, template);
        if (!best || aligned.rmsd < best.rmsd) best = { ...aligned, template, ordered };
      }
    }
  }
  if (!best) return null;

  const moved = rotateOnto(scaled, best.rotation, best.translation.to, best.translation.from);
  const centre = centroidOf(best.template);
  const points = moved.map((point) => {
    const local = sub(point, centre);
    return [dot(local, SCREEN.right), dot(local, SCREEN.up)];
  });
  const depths = moved.map((point) => dot(sub(point, centre), SCREEN.intoPage));
  return { points, depths, rmsd: best.rmsd, aligned: moved };
}

const TEXT_ADVANCE = { upper: 0.72, lower: 0.6, digit: 0.56, other: 0.5 };

function textWidth(label, fontSize) {
  let units = 0;
  for (const character of label) {
    if (/[A-Z]/.test(character)) units += TEXT_ADVANCE.upper;
    else if (/[a-z]/.test(character)) units += TEXT_ADVANCE.lower;
    else if (/[0-9]/.test(character)) units += TEXT_ADVANCE.digit;
    else units += TEXT_ADVANCE.other;
  }
  return units * fontSize;
}

function labelFor(el, hydrogens) {
  if (el === "C" || el === "H") return "";
  return hydrogens > 0 ? `${el}H${hydrogens > 1 ? hydrogens : ""}` : el;
}

function escapeXml(value) {
  return String(value).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

/** How far a ring may sit from the ideal chair and still be stretched onto it. */
export const CHAIR_TOLERANCE = 0.5;

/** Unit normal of the plane through a set of points. */
function planeNormal(points) {
  const centre = centroidOf(points);
  const covariance = [
    [0, 0, 0],
    [0, 0, 0],
    [0, 0, 0],
  ];
  for (const point of points) {
    const delta = sub(point, centre);
    for (let i = 0; i < 3; i += 1) {
      for (let j = 0; j < 3; j += 1) covariance[i][j] += delta[i] * delta[j];
    }
  }
  const { values, vectors } = jacobiEigen3(covariance);
  const smallest = [0, 1, 2].sort((a, b) => values[a] - values[b])[0];
  return unit(vectors[smallest]);
}

/**
 * Is this ring a chair? A chair is the one six-membered conformation whose atoms
 * alternate above and below the ring's own mean plane — six changes of side
 * going round. A boat, a half-chair or a flat hexagon fails that count, and a
 * chair drawing of one would be a false statement about the compound.
 */
export function isChairRing(points) {
  if (points.length !== 6) return false;
  const centre = centroidOf(points);
  const normal = planeNormal(points);
  const sides = points.map((point) => dot(sub(point, centre), normal));
  if (sides.some((side) => Math.abs(side) < 0.05)) return false;
  let changes = 0;
  for (let index = 0; index < sides.length; index += 1) {
    if (Math.sign(sides[index]) !== Math.sign(sides[(index + 1) % sides.length])) changes += 1;
  }
  return changes === 6;
}

/**
 * Render a molecule as an SVG chair drawing, or null when it has no pyranose
 * ring, or when its ring is not a chair at all.
 */
export function renderChairSvg(molblock, options = {}) {
  const parsed = parseMolblock(molblock);
  if (!parsed) return { svg: null, reason: "unreadable-molfile", rmsd: null };
  const structure = toHeavyAtoms(parsed);
  const rings = findSugarRings(structure);
  if (rings.length === 0) return { svg: null, reason: "no-sugar-ring", rmsd: null };

  // A furanose has no chair to draw: five-membered rings are left to the flat
  // depiction rather than dressed up as one.
  const ring = rings.find((candidate) => candidate.size === 6);
  if (!ring) return { svg: null, reason: "no-pyranose-ring", rmsd: null };

  const ringPoints = ring.atoms.map((index) => structure.atoms[index]).map(position);
  if (!isChairRing(ringPoints)) return { svg: null, reason: "not-a-chair", rmsd: null };

  const projection = chairProjection(structure, ring);
  if (!projection) return { svg: null, reason: "no-projection", rmsd: null };
  const tolerance = options.tolerance ?? CHAIR_TOLERANCE;
  if (projection.rmsd > tolerance) {
    return { svg: null, reason: "chair-too-distorted", rmsd: projection.rmsd };
  }

  const { points } = projection;
  const depths = projection.depths;
  const lowest = Math.min(...depths);
  const depthSpan = Math.max(Math.max(...depths) - lowest, 1e-6);
  const nearness = depths.map((depth) => (depth - lowest) / depthSpan);

  const size = options.size ?? 640;
  const margin = options.margin ?? 58;
  const fontSize = options.fontSize ?? 26;

  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  for (const [x, y] of points) {
    minX = Math.min(minX, x);
    maxX = Math.max(maxX, x);
    minY = Math.min(minY, y);
    maxY = Math.max(maxY, y);
  }
  const width = Math.max(maxX - minX, 1e-6);
  const height = Math.max(maxY - minY, 1e-6);
  const scale = (size - 2 * margin) / Math.max(width, height);
  const offsetX = (size - width * scale) / 2 - minX * scale;
  // SVG's y axis points down; the projection's points up, so it is flipped here.
  const offsetY = (size - height * scale) / 2 + maxY * scale;
  const place = ([x, y]) => [x * scale + offsetX, offsetY - y * scale];
  const drawn = points.map(place);

  const labels = structure.atoms.map((atom, index) =>
    labelFor(atom.el, structure.hydrogens.get(index) ?? 0),
  );
  const haloRadius = fontSize * 1.05;

  const parts = [];
  parts.push(
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${size} ${size}" width="${size}" height="${size}" font-family="Helvetica, Arial, sans-serif">`,
  );
  parts.push(`<rect width="${size}" height="${size}" fill="#ffffff"/>`);

  // Far bonds first, so a nearer bond is never hidden behind one at the back.
  const bonds = structure.bonds
    .map((bond) => ({ bond, depth: (nearness[bond.a] + nearness[bond.b]) / 2 }))
    .sort((a, b) => a.depth - b.depth);

  parts.push(`<g stroke-linecap="round" fill="none">`);
  for (const { bond, depth } of bonds) {
    const from = drawn[bond.a];
    const to = drawn[bond.b];
    const dx = to[0] - from[0];
    const dy = to[1] - from[1];
    const length = Math.hypot(dx, dy);
    if (length < 1e-6) continue;
    const ux = dx / length;
    const uy = dy / length;
    // Stop the line short of any label it runs into.
    const trimStart = labels[bond.a] ? Math.min(haloRadius, length * 0.42) : 0;
    const trimEnd = labels[bond.b] ? Math.min(haloRadius, length * 0.42) : 0;
    const sx = from[0] + ux * trimStart;
    const sy = from[1] + uy * trimStart;
    const ex = to[0] - ux * trimEnd;
    const ey = to[1] - uy * trimEnd;
    const stroke = mixColours("#c7cdd5", BOND_COLOUR, 0.15 + 0.85 * depth);
    const weight = 1.5 + 2.4 * depth;
    const order = bond.order >= 4 ? 2 : bond.order;
    if (order === 2 || order === 3) {
      const offsets = order === 3 ? [-4.2, 0, 4.2] : [-3.2, 3.2];
      for (const shift of offsets) {
        const nx = -uy * shift;
        const ny = ux * shift;
        parts.push(
          `<line x1="${(sx + nx).toFixed(2)}" y1="${(sy + ny).toFixed(2)}" x2="${(ex + nx).toFixed(2)}" y2="${(ey + ny).toFixed(2)}" stroke="${stroke}" stroke-width="${(weight * 0.82).toFixed(2)}"/>`,
        );
      }
    } else {
      parts.push(
        `<line x1="${sx.toFixed(2)}" y1="${sy.toFixed(2)}" x2="${ex.toFixed(2)}" y2="${ey.toFixed(2)}" stroke="${stroke}" stroke-width="${weight.toFixed(2)}"/>`,
      );
    }
  }
  parts.push(`</g>`);

  const labelled = structure.atoms
    .map((atom, index) => ({ atom, index, depth: nearness[index] }))
    .filter((entry) => labels[entry.index])
    .sort((a, b) => a.depth - b.depth);

  parts.push(`<g text-anchor="middle" dominant-baseline="central">`);
  for (const { atom, index, depth } of labelled) {
    const label = labels[index];
    const [x, y] = drawn[index];
    const labelWidth = textWidth(label, fontSize);
    const colour = mixColours("#8d959f", ATOM_COLOURS[atom.el] ?? DEFAULT_ATOM_COLOUR, 0.55 + 0.45 * depth);
    parts.push(
      `<rect x="${(x - labelWidth / 2 - 3).toFixed(2)}" y="${(y - fontSize * 0.72).toFixed(2)}" width="${(labelWidth + 6).toFixed(2)}" height="${(fontSize * 1.44).toFixed(2)}" fill="#ffffff"/>`,
    );
    const head = /^([A-Z][a-z]?)(?:H(\d*))?$/.exec(label);
    if (head && head[2]) {
      parts.push(
        `<text x="${x.toFixed(2)}" y="${y.toFixed(2)}" font-size="${fontSize}" fill="${colour}"><tspan>${escapeXml(head[1])}H</tspan><tspan dy="${(fontSize * 0.28).toFixed(2)}" font-size="${(fontSize * 0.66).toFixed(2)}">${escapeXml(head[2])}</tspan></text>`,
      );
    } else {
      parts.push(
        `<text x="${x.toFixed(2)}" y="${y.toFixed(2)}" font-size="${fontSize}" fill="${colour}">${escapeXml(label)}</text>`,
      );
    }
  }
  parts.push(`</g>`);
  parts.push(`</svg>`);

  return {
    svg: parts.join(""),
    reason: null,
    ringSize: ring.size,
    atomCount: structure.atoms.length,
    rmsd: projection.rmsd,
  };
}
