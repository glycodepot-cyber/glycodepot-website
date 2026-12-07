/**
 * The branded card that stands in for a photo on the catalogue listings: the
 * supplier's own pictures show blank labels and nothing product-specific, so
 * each listing gets a GlycoDepot card carrying its own name and pack sizes.
 *
 * The card is rendered on demand by `app/product-image/[file]/route.tsx` from
 * the product record, so a renamed listing or a new pack size needs no asset
 * rebuild. These helpers are shared with the importer and the tests.
 */

export const CARD_IMAGE_PREFIX = "/product-image";

/**
 * The stock vial the card prints onto — the same amber-glass vial the supplier
 * photographs, shot on white at 560x1319 (`public/images/brand/product-vial.jpg`).
 * Its background is pure white, so it sits on the card's white stage with no
 * cut-out and keeps its real glass, powder and shadow.
 */
export const CARD_VIAL = { width: 560, height: 1319 };

/**
 * Where the vial's blank label sits on that shot, as fractions of the vial box,
 * measured from the image once. The card prints the name and quantity inside it.
 */
export const CARD_LABEL = { left: 0.0625, top: 0.359, right: 0.9269, bottom: 0.8376 };

/**
 * Vials are drawn one per pack size — a two-variant listing shows two bottles,
 * each labelled with its own quantity. Two is the most that stay legible on a
 * 1024 px card; the pack chips still list every size.
 */
export const CARD_VIALS_MAX = 2;

/** The pack sizes that each get a bottle, smallest first, capped at two. */
export function cardVials(packs: Array<string | null | undefined>): string[] {
  return (packs ?? []).map((pack) => String(pack ?? "").trim()).filter(Boolean).slice(0, CARD_VIALS_MAX);
}

/** The bottle width for how many bottles share the card's product stage. */
export function cardVialWidth(count: number): number {
  return count > 1 ? 216 : 256;
}

/** The public URL of a listing's card: `/product-image/<slug>.png`. */
export function cardImageSrc(slug: string): string {
  return `${CARD_IMAGE_PREFIX}/${slug}.png`;
}

/** The product slug a card request asks for, from the `[file]` path segment. */
export function cardSlug(file: string): string {
  return decodeURIComponent(String(file ?? "")).replace(/\.png$/i, "");
}

/** "…-cas-9041-08-1" → "9041-08-1"; anything else → "". */
export function cardCasFromSlug(slug: string): string {
  const match = String(slug ?? "").match(/-cas-(\d{2,7}-\d{2}-\d)$/);
  return match ? match[1] : "";
}

/** A readable name for a card whose product record could not be read. */
export function cardTitleFromSlug(slug: string): string {
  const text = String(slug ?? "")
    .replace(/-cas-\d{2,7}-\d{2}-\d$/i, "")
    .replace(/-/g, " ")
    .trim();
  return text ? text.charAt(0).toUpperCase() + text.slice(1) : "GlycoDepot product";
}

/**
 * The name is the only text on the card that varies in length (up to ~96
 * characters), so its size steps down as the name grows instead of running
 * past the bottom of the 1024 px tile.
 */
export function cardTitleSize(name: string): number {
  const length = String(name ?? "").length;
  if (length <= 55) return 52;
  if (length <= 75) return 44;
  if (length <= 90) return 39;
  return 34;
}

/**
 * The name as it fits on the bottle label: the label is a fixed 236 px wide box,
 * so a long catalogue name is cut at a word boundary and ended with an ellipsis
 * rather than run into the pack sizes below it.
 */
export function cardLabelName(name: string, max = 54): string {
  const text = String(name ?? "").replace(/\s+/g, " ").trim();
  if (text.length <= max) return text;
  const cut = text.slice(0, max - 1);
  const space = cut.lastIndexOf(" ");
  return `${(space > max * 0.5 ? cut.slice(0, space) : cut).replace(/[,;:.]$/, "")}…`;
}

/** Grams in one of each unit the catalogue quotes packs in. */
const GRAMS: Record<string, number> = {
  kg: 1000,
  g: 1,
  mg: 0.001,
  ug: 0.000001,
  "µg": 0.000001,
  "μg": 0.000001,
  ng: 0.000000001,
};

/**
 * Pack chips read smallest first: "2 g, 10 g", not the alphabetical "10 g,
 * 2 g". Sizes that are not a weight (a pack, a vial) follow the weights, in
 * catalogue order.
 */
function packOrder(label: string): [number, number, string] {
  const match = label.match(/^([\d.]+)\s*(kg|mg|µg|μg|ug|ng|g)\b/i);
  if (!match) return [1, 0, label.toLowerCase()];
  const grams = Number(match[1]) * (GRAMS[match[2].toLowerCase()] ?? 1);
  return [0, Number.isFinite(grams) ? grams : 0, label.toLowerCase()];
}

/**
 * Pack sizes for the card: trimmed, de-duplicated, smallest first, and at most
 * four chips so a long list cannot push the footer off the tile (the rest are
 * counted).
 */
export function cardPacks(
  names: Array<string | null | undefined>,
  max = 4,
): { labels: string[]; more: number } {
  const seen = new Set<string>();
  const labels: string[] = [];
  for (const raw of names ?? []) {
    const label = String(raw ?? "").trim();
    if (!label) continue;
    const key = label.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    labels.push(label);
  }
  const ordered = labels
    .map((label, index) => ({ label, index, order: packOrder(label) }))
    .sort((a, b) =>
      a.order[0] - b.order[0] || a.order[1] - b.order[1] || a.order[2].localeCompare(b.order[2]) || a.index - b.index,
    )
    .map((entry) => entry.label);
  return { labels: ordered.slice(0, max), more: Math.max(0, ordered.length - max) };
}
