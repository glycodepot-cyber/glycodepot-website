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
  if (length <= 55) return 76;
  if (length <= 75) return 64;
  if (length <= 90) return 56;
  return 50;
}

/**
 * Pack sizes for the card: trimmed, de-duplicated, at most four chips so long
 * lists cannot push the footer off the tile, with the rest counted.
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
  return { labels: labels.slice(0, max), more: Math.max(0, labels.length - max) };
}
