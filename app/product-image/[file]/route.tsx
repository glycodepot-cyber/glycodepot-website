import { ImageResponse } from "next/og";
import { getDb, isDatabaseConfigured } from "@/lib/db";
import {
  cardCasFromSlug,
  cardPacks,
  cardSlug,
  cardTitleFromSlug,
  cardTitleSize,
} from "@/lib/catalog/card";

/**
 * One branded card per catalogue listing, drawn from the listing's own record:
 * product name, CAS where the listing has one, and the pack sizes that can be
 * quoted. Served at `/product-image/<slug>.png`, which is what the Glycoscitech
 * listings carry as their product image.
 *
 * Rendered on demand so the card follows the product data; the CDN keeps it for
 * a day, and the path ends in `.png` so neither the Clerk proxy nor the image
 * optimiser has to do anything special with it.
 */
export const runtime = "nodejs";
export const revalidate = 3600;

const SIZE = { width: 1024, height: 1024 };
const BRAND = {
  deep: "#0c3d2c",
  mid: "#11774b",
  dark: "#08301f",
  lime: "#c5f21a",
  chip: "#eaffbd",
};

type Card = { name: string; cas: string; packs: string[]; more: number };

async function loadCard(slug: string): Promise<Card> {
  if (isDatabaseConfigured()) {
    try {
      const sql = getDb();
      const rows = await sql`SELECT id, name FROM products
        WHERE slug = ${slug} AND is_active = true LIMIT 1`;
      const product = rows[0];
      if (product) {
        const variants = await sql`SELECT name FROM product_variants
          WHERE product_id = ${product.id} AND is_active = true ORDER BY name`;
        const { labels, more } = cardPacks(variants.map((variant) => variant.name));
        return { name: String(product.name), cas: cardCasFromSlug(slug), packs: labels, more };
      }
    } catch (error) {
      // A card must still render when the catalogue is unreachable: the fallback
      // below uses the slug, so the storefront never shows a blank frame.
      console.error("[product-image] card lookup failed", error);
    }
  }
  return { name: cardTitleFromSlug(slug), cas: cardCasFromSlug(slug), packs: [], more: 0 };
}

function CardImage({ name, cas, packs, more }: Card) {
  const titleSize = cardTitleSize(name);
  return (
    <div
      style={{
        width: "100%",
        height: "100%",
        display: "flex",
        flexDirection: "column",
        justifyContent: "space-between",
        position: "relative",
        padding: "64px 68px",
        background: `linear-gradient(155deg, ${BRAND.deep} 0%, ${BRAND.mid} 52%, ${BRAND.dark} 100%)`,
        color: "#ffffff",
        fontFamily: "sans-serif",
      }}
    >
      <div
        style={{
          position: "absolute",
          top: -200,
          right: -160,
          width: 640,
          height: 640,
          borderRadius: "50%",
          background: "rgba(197, 242, 26, 0.10)",
          display: "flex",
        }}
      />
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
        <div style={{ display: "flex", alignItems: "center", gap: 16 }}>
          <div
            style={{
              width: 44,
              height: 44,
              borderRadius: 12,
              background: BRAND.lime,
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              color: BRAND.deep,
              fontSize: 26,
              fontWeight: 700,
            }}
          >
            G
          </div>
          <div style={{ fontSize: 30, fontWeight: 700, letterSpacing: "0.16em", color: BRAND.lime }}>
            GLYCODEPOT
          </div>
        </div>
        <div style={{ display: "flex", fontSize: 19, letterSpacing: "0.22em", color: "rgba(255,255,255,0.55)" }}>
          CATALOGUE
        </div>
      </div>

      <div
        style={{
          display: "flex",
          flexDirection: "column",
          flexGrow: 1,
          justifyContent: "center",
          paddingBottom: 40,
        }}
      >
        <div
          style={{
            display: "flex",
            fontSize: titleSize,
            fontWeight: 700,
            lineHeight: 1.14,
            maxWidth: 880,
            overflow: "hidden",
          }}
        >
          {name}
        </div>
        {cas ? (
          <div style={{ display: "flex", marginTop: 20, fontSize: 26, color: "rgba(255,255,255,0.66)" }}>
            {`CAS ${cas}`}
          </div>
        ) : null}
        {packs.length ? (
          <div style={{ display: "flex", flexDirection: "column", marginTop: 38 }}>
            <div style={{ display: "flex", fontSize: 18, letterSpacing: "0.22em", color: BRAND.lime }}>
              PACK SIZES
            </div>
            <div style={{ display: "flex", flexWrap: "wrap", gap: 12, marginTop: 16 }}>
              {packs.map((pack) => (
                <div
                  key={pack}
                  style={{
                    display: "flex",
                    fontSize: 24,
                    padding: "10px 22px",
                    borderRadius: 999,
                    border: "2px solid rgba(197, 242, 26, 0.45)",
                    color: BRAND.chip,
                  }}
                >
                  {pack}
                </div>
              ))}
              {more ? (
                <div
                  style={{
                    display: "flex",
                    fontSize: 24,
                    padding: "10px 22px",
                    borderRadius: 999,
                    color: "rgba(255,255,255,0.7)",
                  }}
                >
                  {`+${more}`}
                </div>
              ) : null}
            </div>
          </div>
        ) : null}
      </div>

      <div
        style={{
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          borderTop: "1px solid rgba(255,255,255,0.18)",
          paddingTop: 26,
          fontSize: 22,
          color: "rgba(255,255,255,0.75)",
        }}
      >
        <div style={{ display: "flex" }}>Quote on request</div>
        <div style={{ display: "flex", fontWeight: 700, color: BRAND.lime }}>glycodepot.com</div>
      </div>
    </div>
  );
}

export async function GET(_request: Request, { params }: { params: Promise<{ file: string }> }) {
  const { file } = await params;
  const card = await loadCard(cardSlug(file));
  const response = new ImageResponse(<CardImage {...card} />, { ...SIZE });
  response.headers.set(
    "Cache-Control",
    "public, max-age=86400, s-maxage=86400, stale-while-revalidate=604800",
  );
  return response;
}
