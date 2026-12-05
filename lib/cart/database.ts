import "server-only";

import { cache } from "react";
import { getDb } from "@/lib/db";
import { cleanCatalogLabel } from "@/lib/api/bysonhub-map";
import { customerAttributes, isValidCas } from "@/lib/seo/product-text";
import type { Category, Product, ProductVariant } from "./types";

type CategoryRow = {
  id: string;
  slug: string;
  name: string;
  description: string | null;
};
type ProductRow = {
  id: string;
  slug: string;
  sku: string | null;
  name: string;
  short_description: string | null;
  description: string | null;
  primary_category_id: string | null;
  price_cents: number | null;
  compare_at_price_cents: number | null;
  currency: "USD";
  stock_quantity: number;
  is_rfq: boolean;
  attributes: Record<string, string> | null;
  badge: "sale" | "new" | "popular" | "hot" | null;
  is_featured: boolean;
  is_hot: boolean;
  seo_title: string | null;
  seo_description: string | null;
  focus_keyword: string | null;
  canonical_url: string | null;
  tags: string[];
  updated_at: string;
};
type VariantRow = {
  id: string;
  product_id: string;
  sku: string | null;
  name: string | null;
  price_cents: number | null;
  compare_at_price_cents: number | null;
  stock_quantity: number;
  is_active: boolean;
};
type ImageRow = { product_id: string; src: string; alt: string };
type ProductCategoryRow = { product_id: string; category_id: string };

const money = (cents: number | null) =>
  cents === null ? null : { amount: cents / 100, currency: "USD" as const };

type CatalogResult = { products: Product[]; categories: Category[] };

/**
 * How long a loaded catalogue is reused within one server instance.
 *
 * This exists because of a real bill. React's `cache()` below dedupes only
 * within a single render pass, so before this memo every request that touched
 * the catalogue — including the category nav on every page — ran the five
 * table scans below and pulled the whole catalogue out of Neon. Neon charges
 * for outbound transfer, and the October invoice was $202.78, of which
 * $186.09 was 2,360 GB of egress against a database holding 0.04 GB.
 *
 * Five minutes is a deliberate trade: catalogue edits made in the admin take
 * up to that long to appear on the storefront. Lower it if that matters more
 * than the transfer cost; do not remove it.
 */
const CATALOG_TTL_MS = 5 * 60_000;

let memo: { loadedAt: number; result: Promise<CatalogResult> } | null = null;

/** Clears the in-process catalogue memo (use after an admin write). */
export function invalidateDatabaseCatalog(): void {
  memo = null;
}

const loadDatabaseCatalogUncached = async (): Promise<CatalogResult> => {
    const sql = getDb();
    const results = await Promise.all([
      sql`SELECT id, slug, name, description FROM categories ORDER BY name`,
      sql`SELECT id, slug, sku, name, short_description, description,
               primary_category_id, price_cents, compare_at_price_cents,
               currency, stock_quantity, is_rfq, attributes, badge, is_featured, is_hot,
               seo_title, seo_description, focus_keyword, canonical_url, tags, updated_at
        FROM products WHERE is_active = true ORDER BY name`,
      sql`SELECT id, product_id, sku, name, price_cents, compare_at_price_cents,
               stock_quantity, is_active
        FROM product_variants WHERE is_active = true ORDER BY id`,
      sql`SELECT product_id, src, alt FROM product_images ORDER BY product_id, position`,
      sql`SELECT product_id, category_id FROM product_categories`,
    ]);
    const categoryRows = results[0] as unknown as CategoryRow[];
    const productRows = results[1] as unknown as ProductRow[];
    const variantRows = results[2] as unknown as VariantRow[];
    const imageRows = results[3] as unknown as ImageRow[];
    const linkRows = results[4] as unknown as ProductCategoryRow[];

    const categoryCounts = new Map<string, number>();
    const categoriesByProduct = new Map<string, string[]>();
    for (const row of linkRows) {
      const ids = categoriesByProduct.get(row.product_id) ?? [];
      ids.push(row.category_id);
      categoriesByProduct.set(row.product_id, ids);
      categoryCounts.set(
        row.category_id,
        (categoryCounts.get(row.category_id) ?? 0) + 1,
      );
    }
    const categories: Category[] = categoryRows.map((row) => ({
      id: row.id,
      slug: row.slug,
      name: cleanCatalogLabel(row.name) || row.name,
      description: row.description ?? undefined,
      productCount: categoryCounts.get(row.id) ?? 0,
    }));

    const variants = new Map<string, ProductVariant[]>();
    for (const row of variantRows) {
      const items = variants.get(row.product_id) ?? [];
      items.push({
        id: row.id,
        sku: row.sku ?? undefined,
        name: cleanCatalogLabel(row.name) || undefined,
        price: money(row.price_cents),
        compareAtPrice: money(row.compare_at_price_cents),
        inStock: row.stock_quantity > 0,
      });
      variants.set(row.product_id, items);
    }

    const images = new Map<string, Array<{ src: string; alt: string }>>();
    for (const row of imageRows) {
      const items = images.get(row.product_id) ?? [];
      items.push({ src: row.src, alt: row.alt });
      images.set(row.product_id, items);
    }

    const products: Product[] = productRows.map((row) => {
      const name = cleanCatalogLabel(row.name) || row.name;
      // Alt text names the picture for search engines and screen readers. The
      // curated SEO title carries the listing's own CAS where it has one, which
      // keeps the compound identifier in the image rather than only in prose.
      const imageCas =
        [row.seo_title, row.description, row.short_description, name]
          .map((text) => String(text ?? "").match(/\b(\d{2,7}-\d{2}-\d)\b/)?.[1])
          .find((cas) => cas && isValidCas(cas)) ?? null;
      const imageAlt = imageCas ? `${name}, CAS ${imageCas}` : name;
      const productVariants = variants.get(row.id) ?? [];
      const pricedVariants = productVariants.filter((variant) => variant.price !== null).sort((a,b) => a.price!.amount-b.price!.amount);
      const cardVariant = pricedVariants[0];
      return {
        id: row.id,
        sku: row.sku ?? undefined,
        slug: row.slug,
        name,
        shortDescription: row.short_description ?? undefined,
        description: row.description ?? undefined,
        categories:
          categoriesByProduct.get(row.id) ??
          (row.primary_category_id ? [row.primary_category_id] : []),
        primaryCategoryId: row.primary_category_id ?? undefined,
        images: (
          images.get(row.id) ?? [{ src: "/Glycodepot_Logo.jpeg", alt: name }]
        ).map((image) => ({
          ...image,
          // Product names are editable; imported alt labels can retain obsolete CAS numbers.
          alt: imageAlt,
        })),
        variants: productVariants,
        price: cardVariant?.price ?? money(row.price_cents),
        compareAtPrice: cardVariant?.compareAtPrice ?? money(row.compare_at_price_cents),
        isRfq: row.is_rfq || undefined,
        badge: row.badge,
        isFeatured: row.is_featured,
        isHot: row.is_hot,
        tags: row.tags,
        updatedAt: row.updated_at,
        requiresDryIce: row.tags.some((tag) => ["dry-ice", "dry ice", "dry_ice"].includes(tag.trim().toLowerCase())),
        seoTitle: row.seo_title ?? undefined,
        seoDescription: row.seo_description ?? undefined,
        focusKeyword: row.focus_keyword ?? undefined,
        canonicalUrl: row.canonical_url ?? undefined,
        // Internal attributes (supplier catalog number) stay in the database:
        // this object is serialised into the page payload.
        attributes: customerAttributes(row.attributes ?? undefined) ?? (row.sku ? { SKU: row.sku } : undefined),
      };
    });

    return { products, categories };
};

/**
 * `cache()` dedupes concurrent calls inside one render; the memo above keeps
 * the result across requests on this instance. The in-flight promise is stored
 * rather than the resolved value, so a burst of requests on a cold instance
 * shares one database read instead of starting one each.
 */
export const loadDatabaseCatalog = cache(async (): Promise<CatalogResult> => {
  const now = Date.now();
  if (memo && now - memo.loadedAt < CATALOG_TTL_MS) return memo.result;

  const result = loadDatabaseCatalogUncached();
  memo = { loadedAt: now, result };
  try {
    return await result;
  } catch (err) {
    // Never cache a failure: the next request should retry rather than serve
    // the transition fallback for the rest of this instance's life.
    memo = null;
    throw err;
  }
});
