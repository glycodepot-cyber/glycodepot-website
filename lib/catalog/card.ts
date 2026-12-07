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
