import { ImageResponse } from "next/og";
import { getDb, isDatabaseConfigured } from "@/lib/db";
import {
  cardCasFromSlug,
  cardLabelName,
  cardPacks,
  cardSlug,
  cardTitleFromSlug,
  cardTitleSize,
} from "@/lib/catalog/card";

/**
 * One branded card per catalogue listing, drawn from the listing's own record:
 * a stock bottle whose label is printed with the product's name and pack sizes,
 * beside the name, CAS and pack chips, at `/product-image/<slug>.png`.
 *
 * The supplier's photos are vials with blank labels, so the bottle here is drawn
 * rather than photographed: the label geometry is ours, which is what lets the
 * name and pack sizes sit on it squarely for all 204 listings.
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
  label: "#fbfaf3",
  labelInk: "#0c3d2c",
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

/** The amber stock bottle with a printed label: the product shot itself. */
function Vial({ name, cas, packs }: Card) {
  const packLine = packs.length ? packs.join(" · ") : "Quote on request";
  return (
    <div
      style={{
        width: 340,
        height: 560,
        display: "flex",
        flexDirection: "column",
        alignItems: "center",
        justifyContent: "flex-end",
        position: "relative",
      }}
    >
      <div style={{ display: "flex", flexDirection: "column", alignItems: "center" }}>
        {/* screw cap */}
        <div
          style={{
            width: 122,
            height: 70,
            borderRadius: "14px 14px 5px 5px",
            background: "linear-gradient(90deg, #161616 0%, #454545 26%, #1d1d1d 58%, #3a3a3a 100%)",
            border: "1px solid #0b0b0b",
            display: "flex",
            alignItems: "flex-end",
            justifyContent: "center",
            paddingBottom: 9,
            gap: 6,
          }}
        >
          {[0, 1, 2, 3, 4, 5, 6, 7, 8].map((ridge) => (
            <div
              key={ridge}
              style={{ display: "flex", width: 4, height: 38, borderRadius: 2, background: "rgba(255,255,255,0.10)" }}
            />
          ))}
        </div>
        {/* neck */}
        <div
          style={{
            width: 82,
            height: 26,
            background: "linear-gradient(90deg, #6b3f14 0%, #c78b42 38%, #8d5622 72%, #5a3410 100%)",
            display: "flex",
          }}
        />
        {/* shoulders */}
        <div
          style={{
            width: 174,
            height: 34,
            borderRadius: "64px 64px 0 0",
            background: "linear-gradient(90deg, #5f3812 0%, #a76829 32%, #b87a35 54%, #7b4a1b 82%, #4e2d0d 100%)",
            display: "flex",
          }}
        />
        {/* body */}
        <div
          style={{
            width: 262,
            height: 434,
            borderRadius: "14px 14px 30px 30px",
            background: "linear-gradient(90deg, #4f2c0d 0%, #9c6225 16%, #d1974f 34%, #b07530 56%, #7c4a1b 80%, #452608 100%)",
            border: "1px solid rgba(0,0,0,0.28)",
            position: "relative",
            display: "flex",
          }}
        >
          {/* printed label */}
          <div
            style={{
              position: "absolute",
              left: 10,
              top: 64,
              width: 242,
              height: 250,
              borderRadius: 6,
              background: BRAND.label,
              boxShadow: "0 3px 8px rgba(0,0,0,0.28)",
              padding: "16px 18px",
              display: "flex",
              flexDirection: "column",
              justifyContent: "space-between",
            }}
          >
            <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
              <div
                style={{
                  width: 22,
                  height: 22,
                  borderRadius: 6,
                  background: BRAND.mid,
                  color: BRAND.lime,
                  fontSize: 14,
                  fontWeight: 700,
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                }}
              >
                G
              </div>
              <div style={{ display: "flex", fontSize: 13, fontWeight: 700, letterSpacing: "0.16em", color: BRAND.mid }}>
                GLYCODEPOT
              </div>
            </div>
            <div
              style={{
                display: "flex",
                fontSize: 21,
                fontWeight: 700,
                lineHeight: 1.16,
                color: BRAND.labelInk,
                overflow: "hidden",
              }}
            >
              {cardLabelName(name)}
            </div>
            <div style={{ display: "flex", height: 2, background: "#dbe6d4" }} />
            <div style={{ display: "flex", fontSize: 16, fontWeight: 700, color: BRAND.mid }}>{packLine}</div>
            <div style={{ display: "flex", fontSize: 12, color: "#6b7a70" }}>
              {cas ? `CAS ${cas}` : "Research use only"}
            </div>
          </div>
        </div>
      </div>
      {/* contact shadow */}
      <div
        style={{
          position: "absolute",
          bottom: 6,
          width: 250,
          height: 16,
          borderRadius: "50%",
          background: "linear-gradient(90deg, rgba(0,0,0,0) 0%, rgba(0,0,0,0.38) 50%, rgba(0,0,0,0) 100%)",
          display: "flex",
        }}
      />
    </div>
  );
}

function CardImage({ name, cas, packs, more }: Card) {
  return (
    <div
      style={{
        width: "100%",
        height: "100%",
        display: "flex",
        flexDirection: "column",
        justifyContent: "space-between",
        position: "relative",
        padding: "56px 60px",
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
        <div style={{ display: "flex", alignItems: "center", gap: 14 }}>
          <div
            style={{
              width: 40,
              height: 40,
              borderRadius: 11,
              background: BRAND.lime,
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              color: BRAND.deep,
              fontSize: 24,
              fontWeight: 700,
            }}
          >
            G
          </div>
          <div style={{ fontSize: 27, fontWeight: 700, letterSpacing: "0.16em", color: BRAND.lime }}>
            GLYCODEPOT
          </div>
        </div>
        <div style={{ display: "flex", fontSize: 18, letterSpacing: "0.22em", color: "rgba(255,255,255,0.55)" }}>
          CATALOGUE
        </div>
      </div>

      <div style={{ display: "flex", flexGrow: 1, alignItems: "center", gap: 34, paddingBottom: 24 }}>
        <div style={{ display: "flex", flexDirection: "column", flexGrow: 1, maxWidth: 520 }}>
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
            <div style={{ display: "flex", marginTop: 16, fontSize: 22, color: "rgba(255,255,255,0.66)" }}>
              {`CAS ${cas}`}
            </div>
          ) : null}
          {packs.length ? (
            <div style={{ display: "flex", flexDirection: "column", marginTop: 28 }}>
              <div style={{ display: "flex", fontSize: 16, letterSpacing: "0.22em", color: BRAND.lime }}>
                PACK SIZES
              </div>
              <div style={{ display: "flex", flexWrap: "wrap", gap: 10, marginTop: 14 }}>
                {packs.map((pack) => (
                  <div
                    key={pack}
                    style={{
                      display: "flex",
                      fontSize: 22,
                      padding: "9px 20px",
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
                      fontSize: 22,
                      padding: "9px 20px",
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
        <Vial name={name} cas={cas} packs={packs} more={more} />
      </div>

      <div
        style={{
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          borderTop: "1px solid rgba(255,255,255,0.18)",
          paddingTop: 22,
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
