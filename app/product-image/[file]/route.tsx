import { ImageResponse } from "next/og";
import { readFileSync } from "node:fs";
import path from "node:path";
import { getDb, isDatabaseConfigured } from "@/lib/db";
import {
  CARD_LABEL,
  CARD_VIAL,
  cardCasFromSlug,
  cardLabelName,
  cardPacks,
  cardSlug,
  cardTitleFromSlug,
  cardTitleSize,
  cardVials,
  cardVialWidth,
} from "@/lib/catalog/card";

/**
 * One branded card per catalogue listing, drawn from the listing's own record:
 * a real stock vial whose blank label is printed with the product's name and
 * its pack size — one vial per pack, so a two-variant product shows two bottles
 * — beside the name, CAS and pack chips, at `/product-image/<slug>.png`.
 *
 * The supplier's photos are the same blank-label vials, so the card uses a
 * studio shot of that vial and prints onto its label: the label geometry is
 * ours, which is what lets each name and quantity sit on it squarely for all
 * 204 listings, and the photographic glass, powder and shadow stay realistic.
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
  ink: "#12402d",
};

/** A brand asset as a data URI: the card must render even if a read fails. */
function asset(folder: string, file: string, mime: string): string {
  try {
    const bytes = readFileSync(path.join(process.cwd(), "public", "images", folder, file));
    return `data:${mime};base64,${bytes.toString("base64")}`;
  } catch (error) {
    console.error(`[product-image] missing brand asset ${file}`, error);
    return "";
  }
}

const VIAL_SRC = asset("brand", "product-vial.jpg", "image/jpeg");
const LOGO_SRC = asset("brand", "glycodepot-logo.png", "image/png");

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

/**
 * The stock vial with its label printed: the label box is measured from the
 * shot, so the text sits inside the label at any vial size.
 */
function Vial({ width, name, pack, cas }: { width: number; name: string; pack: string; cas: string }) {
  const height = Math.round((width * CARD_VIAL.height) / CARD_VIAL.width);
  const box = {
    left: Math.round(width * CARD_LABEL.left),
    top: Math.round(height * CARD_LABEL.top),
    width: Math.round(width * (CARD_LABEL.right - CARD_LABEL.left)),
    height: Math.round(height * (CARD_LABEL.bottom - CARD_LABEL.top)),
  };
  const padX = Math.round(box.width * 0.1);
  const padY = Math.round(box.height * 0.055);
  const nameSize = Math.max(12, Math.round(box.width * 0.085));
  const packSize = Math.max(11, Math.round(box.width * 0.078));
  const brandSize = Math.max(7, Math.round(box.width * 0.043));
  const smallSize = Math.max(8, Math.round(box.width * 0.048));

  return (
    <div style={{ display: "flex", position: "relative", width, height }}>
      {VIAL_SRC ? (
        <img src={VIAL_SRC} width={width} height={height} style={{ width, height }} alt="" />
      ) : (
        <div style={{ display: "flex", width, height }} />
      )}
      <div
        style={{
          display: "flex",
          position: "absolute",
          left: box.left,
          top: box.top,
          width: box.width,
          height: box.height,
          flexDirection: "column",
          alignItems: "center",
          justifyContent: "space-between",
          paddingTop: padY,
          paddingBottom: padY,
          paddingLeft: padX,
          paddingRight: padX,
        }}
      >
        <div
          style={{
            display: "flex",
            fontSize: brandSize,
            fontWeight: 700,
            letterSpacing: "0.14em",
            color: BRAND.mid,
          }}
        >
          GLYCODEPOT
        </div>
        <div
          style={{
            display: "flex",
            fontSize: nameSize,
            fontWeight: 700,
            lineHeight: 1.18,
            color: BRAND.ink,
            textAlign: "center",
            overflow: "hidden",
          }}
        >
          {cardLabelName(name, width < CARD_VIAL.width / 2 ? 46 : 68)}
        </div>
        <div style={{ display: "flex", width: "100%", height: 2, background: "#d5e1d8" }} />
        {pack ? (
          <div style={{ display: "flex", fontSize: packSize, fontWeight: 700, color: BRAND.mid }}>{pack}</div>
        ) : null}
        <div style={{ display: "flex", fontSize: smallSize, color: "#6d7c72" }}>
          {cas ? `CAS ${cas}` : "Research use only"}
        </div>
      </div>
    </div>
  );
}

function CardImage({ name, cas, packs, more }: Card) {
  const vials = cardVials(packs);
  const bottles = vials.length ? vials : [""];
  const vialWidth = cardVialWidth(bottles.length);
  return (
    <div
      style={{
        width: "100%",
        height: "100%",
        display: "flex",
        flexDirection: "column",
        justifyContent: "space-between",
        position: "relative",
        padding: "52px 56px",
        background: `linear-gradient(155deg, ${BRAND.deep} 0%, ${BRAND.mid} 52%, ${BRAND.dark} 100%)`,
        color: "#ffffff",
        fontFamily: "sans-serif",
      }}
    >
      <div
        style={{
          position: "absolute",
          top: -220,
          right: -180,
          width: 680,
          height: 680,
          borderRadius: "50%",
          background: "rgba(197, 242, 26, 0.10)",
          display: "flex",
        }}
      />
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
        <div
          style={{
            display: "flex",
            alignItems: "center",
            background: "#ffffff",
            borderRadius: 18,
            padding: "13px 22px",
          }}
        >
          {LOGO_SRC ? (
            <img src={LOGO_SRC} width={210} height={66} style={{ width: 210, height: 66 }} alt="" />
          ) : (
            <div style={{ display: "flex", fontSize: 26, fontWeight: 700, color: BRAND.deep }}>GLYCODEPOT</div>
          )}
        </div>
        <div style={{ display: "flex", fontSize: 18, letterSpacing: "0.22em", color: "rgba(255,255,255,0.55)" }}>
          CATALOGUE
        </div>
      </div>

      <div style={{ display: "flex", flexGrow: 1, alignItems: "center", gap: 30, paddingTop: 18, paddingBottom: 18 }}>
        <div style={{ display: "flex", flexDirection: "column", flexGrow: 1, maxWidth: 396 }}>
          <div
            style={{
              display: "flex",
              fontSize: cardTitleSize(name),
              fontWeight: 700,
              lineHeight: 1.14,
              overflow: "hidden",
            }}
          >
            {name}
          </div>
          {cas ? (
            <div style={{ display: "flex", marginTop: 14, fontSize: 21, color: "rgba(255,255,255,0.66)" }}>
              {`CAS ${cas}`}
            </div>
          ) : null}
          {packs.length ? (
            <div style={{ display: "flex", flexDirection: "column", marginTop: 26 }}>
              <div style={{ display: "flex", fontSize: 15, letterSpacing: "0.22em", color: BRAND.lime }}>
                PACK SIZES
              </div>
              <div style={{ display: "flex", flexWrap: "wrap", gap: 9, marginTop: 13 }}>
                {packs.map((pack) => (
                  <div
                    key={pack}
                    style={{
                      display: "flex",
                      fontSize: 21,
                      padding: "8px 18px",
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
                      fontSize: 21,
                      padding: "8px 18px",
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

        {/* The product shot: a white studio stage so the vials' own backdrop disappears into it. */}
        <div
          style={{
            display: "flex",
            width: 452,
            height: 640,
            borderRadius: 34,
            background: "#ffffff",
            alignItems: "center",
            justifyContent: "center",
            gap: 6,
            overflow: "hidden",
          }}
        >
          {bottles.map((pack, index) => (
            <Vial
              key={`${pack}-${index}`}
              width={vialWidth}
              name={name}
              pack={pack}
              cas={cas}
            />
          ))}
        </div>
      </div>

      <div
        style={{
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          borderTop: "1px solid rgba(255,255,255,0.18)",
          paddingTop: 20,
          fontSize: 20,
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
