import type { NextConfig } from "next";
import path from "node:path";

const nextConfig: NextConfig = {
  turbopack: {
    root: path.resolve(__dirname),
  },
  experimental: { serverActions: { bodySizeLimit: "4mb" } },
  // Legacy WordPress URLs are resolved directly, including their trailing slash.
  skipTrailingSlashRedirect: true,
  poweredByHeader: false,
  compress: true,
  // Ensure the prebaked catalog ships with every serverless function bundle.
  // Next's file tracer can't see fs.readFile reads — declare explicitly.
  outputFileTracingIncludes: {
    "/**/*": ["./lib/data/catalog.json"],
    // The product card composes these at request time (see
    // app/product-image/[file]/route.tsx), the same fs.readFile blind spot.
    "/product-image/**": ["./public/images/brand/**"],
  },
  images: {
    // Vercel's Image Optimization quota (Hobby plan) is exhausted — every
    // /_next/image request 402s with OPTIMIZED_IMAGE_REQUEST_PAYMENT_REQUIRED,
    // which is why product images went blank site-wide, not a caching issue.
    // Serving originals unoptimized keeps the site working; re-enable
    // optimization (remove this line) once on Vercel Pro or a higher quota.
    unoptimized: true,
    formats: ["image/avif", "image/webp"],
    minimumCacheTTL: 2592000,
    deviceSizes: [640, 750, 828, 1080, 1200, 1920],
    imageSizes: [16, 32, 48, 64, 96, 128, 256, 384],
    remotePatterns: [
      { protocol: "https", hostname: "placehold.co" },
      { protocol: "https", hostname: "glycodepot.com" },
      { protocol: "https", hostname: "www.glycodepot.com" },
      // BysonHub product image CDN — images served from their portal
      { protocol: "https", hostname: "*.bysonhub.com" },
      { protocol: "https", hostname: "api.bysonhub.com" },
      // Vercel Blob CDN (currently over quota — kept for future re-enable)
      { protocol: "https", hostname: "*.public.blob.vercel-storage.com" },
      // Cloudflare R2 public bucket CDN
      { protocol: "https", hostname: "*.r2.dev" },
      // BysonHub product images are stored in Supabase storage
      { protocol: "https", hostname: "*.supabase.co" },
      // Editorial assets (blog figures) are authored in Marblism and served
      // from its CDN. Allowed here so next/image can be used for them later.
      { protocol: "https", hostname: "cdn.marblism.com" },
    ],
  },
  async redirects() {
    return [
      {
        source: "/product/udp-galnaz-2na",
        destination: "/products/sugar-nucleotides/udp-galnaz",
        permanent: true,
      },
      // Two pages claimed this compound. The older one is switched off in
      // lib/data/catalogue-duplicates.json; its URL hands its search standing to
      // the listing that has the chemistry, pack sizes and photos.
      {
        source: "/products/glycoanalysis/completely-n-sulfated-k5-polysaccharide",
        destination: "/products/glycosaminoglycans-gags/completely-n-sulfated-k5-polysaccharide-5f473bbe",
        permanent: true,
      },
      {
        source: "/product/udp-galnaz-2na/",
        destination: "/products/sugar-nucleotides/udp-galnaz",
        permanent: true,
      },
      // The WordPress store used WooCommerce's /checkout/?add-to-cart=<id>
      // pattern, and it was still configured as the cart link template in
      // Google Merchant Center. Only requests carrying the parameter are
      // redirected, so an ordinary visit to /checkout is untouched. Next
      // passes the query string through to the destination.
      {
        source: "/checkout",
        has: [{ type: "query", key: "add-to-cart" }],
        destination: "/cart/add",
        permanent: false,
      },
      {
        source: "/checkout/",
        has: [{ type: "query", key: "add-to-cart" }],
        destination: "/cart/add",
        permanent: false,
      },
    ];
  },
  async headers() {
    return [
      {
        source: "/(.*)",
        headers: [
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "X-Frame-Options", value: "SAMEORIGIN" },
          { key: "X-XSS-Protection", value: "1; mode=block" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
          {
            key: "Permissions-Policy",
            value: "camera=(), microphone=(), geolocation=()",
          },
          // Content Security Policy.
          // - `'unsafe-inline'` on script/style is required for Next.js's
          //   inline runtime hydration scripts and Tailwind injected styles.
          // - Image hosts: own origin, the WP image CDN, data: for SVG placeholders.
          // - Connect-src includes the BysonHub API (for POST /orders) and
          //   Vercel Analytics. Add other origins here as integrations land.
          {
            key: "Content-Security-Policy",
            value: [
              "default-src 'self'",
              // challenges.cloudflare.com = Clerk's Cloudflare Turnstile CAPTCHA.
              // Without it the bot-protection iframe fails → "CAPTCHA failed to load."
              // clerk.glycodepot.com / accounts.glycodepot.com = Clerk's production
              // custom domain (frontend API + account portal) — required once the
              // instance is bound to our own domain instead of *.clerk.accounts.dev.
              // googletagmanager.com = GTM container + gtag.js (GA4 / Google Ads),
              // clarity.ms = Microsoft Clarity, loaded by GTM,
              // required for the SOW §4 conversion tracking.
              "script-src 'self' 'unsafe-inline' 'unsafe-eval' https://js.stripe.com https://va.vercel-scripts.com https://vitals.vercel-insights.com https://*.clerk.accounts.dev https://*.clerk.com https://clerk.glycodepot.com https://accounts.glycodepot.com https://challenges.cloudflare.com https://www.googletagmanager.com https://www.google-analytics.com https://www.googleadservices.com https://www.google.com https://app.metissuiteai.app https://click.nocotel.com https://app.nocotel.com https://www.clarity.ms https://*.clarity.ms",
              // worker-src has no fallback to script-src's `blob:`-less list once
              // set elsewhere, but without an explicit entry browsers fall back to
              // script-src for workers — which lacks `blob:`. Cloudflare Turnstile
              // (Clerk's bot-protection challenge) spawns its worker from a blob:
              // URL, so without this it silently fails and sign-up/sign-in never
              // completes ("failed security validations").
              "worker-src 'self' blob:",
              "style-src 'self' 'unsafe-inline'",
              // Google marketing pixels: GTM, GA4, Google Ads / DoubleClick.
              // cdn.marblism.com = blog figure CDN; without it the editorial
              // images are blocked and the post renders alt text instead.
              "img-src 'self' data: blob: https://q.stripe.com https://glycodepot.com https://www.glycodepot.com https://placehold.co https://*.bysonhub.com https://api.bysonhub.com https://*.public.blob.vercel-storage.com https://*.r2.dev https://img.clerk.com https://*.supabase.co https://cdn.marblism.com https://www.googletagmanager.com https://www.google-analytics.com https://*.google-analytics.com https://www.google.com https://*.g.doubleclick.net https://googleads.g.doubleclick.net https://www.googleadservices.com https://pagead2.googlesyndication.com https://click.nocotel.com https://*.clarity.ms https://c.bing.com",
              "font-src 'self' data:",
              // GA4 / Google Ads beacons post to analytics + doubleclick endpoints.
              "connect-src 'self' https://api.stripe.com https://r.stripe.com https://m.stripe.network https://api.bysonhub.com https://va.vercel-scripts.com https://vitals.vercel-insights.com https://*.clerk.accounts.dev https://*.clerk.com https://clerk.glycodepot.com https://accounts.glycodepot.com https://challenges.cloudflare.com https://www.googletagmanager.com https://www.google-analytics.com https://*.google-analytics.com https://*.analytics.google.com https://*.g.doubleclick.net https://www.google.com https://www.googleadservices.com https://googleads.g.doubleclick.net https://pagead2.googlesyndication.com https://ad.doubleclick.net https://app.metissuiteai.app https://click.nocotel.com https://app.nocotel.com https://*.clarity.ms https://c.bing.com",
              // googletagmanager.com frame = GTM Preview/debug mode.
              "frame-src https://js.stripe.com https://hooks.stripe.com https://*.stripe.network https://*.clerk.accounts.dev https://*.clerk.com https://clerk.glycodepot.com https://accounts.glycodepot.com https://challenges.cloudflare.com https://www.googletagmanager.com https://td.doubleclick.net https://app.metissuiteai.app",
              "frame-ancestors 'self'",
              "base-uri 'self'",
              "form-action 'self'",
              "object-src 'none'",
              "upgrade-insecure-requests",
            ].join("; "),
          },
        ],
      },
      {
        source: "/images/(.*)",
        headers: [
          {
            key: "Cache-Control",
            value: "public, max-age=31536000, immutable",
          },
        ],
      },
    ];
  },
};

export default nextConfig;
