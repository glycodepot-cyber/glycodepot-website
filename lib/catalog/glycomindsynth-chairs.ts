import chairs from "../data/glycomindsynth-chairs.json";

/**
 * Chair drawings for the Glyco MindSynth listings that have one.
 *
 * The flat depiction is what the importer writes to the product's image list,
 * and it stays there: it says which atoms are joined. A chair says which face of
 * the ring each substituent sits on, which a flat ring cannot, so the product
 * page shows both. The drawings are committed files —
 * scripts/fetch-glycomindsynth-chairs.mjs makes them by hand from the PubChem 3D
 * conformer for the listing's CAS number — and this map is how a product finds
 * its own: the drawing is keyed by the supplier id already inside the structure
 * image path, so nothing new has to be written to the database for it.
 */

type ChairFile = { file: string; cid: number; ringSize: number };

export type ChairDrawing = ChairFile & { src: string };

const DRAWINGS: Record<string, ChairFile> =
  (chairs as { drawings?: Record<string, ChairFile> }).drawings ?? {};

const STRUCTURE_PATTERN = /\/products\/glycomindsynth\/gms-(\d+)\.png$/;

/** The chair drawing for a listing's structure image, or null when it has none. */
export function chairForStructure(structureSrc?: string | null): ChairDrawing | null {
  const match = STRUCTURE_PATTERN.exec(String(structureSrc ?? ""));
  if (!match) return null;
  const entry = DRAWINGS[match[1]];
  if (!entry?.file) return null;
  return { ...entry, src: `/products/glycomindsynth/chairs/${entry.file}` };
}
