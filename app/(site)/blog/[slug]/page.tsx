import type { Metadata } from "next";
import { notFound } from "next/navigation";
import Link from "next/link";
import { ArrowLeft, Clock, Tag } from "lucide-react";
import { Section, Container, BrandButton } from "@/components/primitives";
import { blogPosts, getBlogPost, type ContentBlock } from "@/lib/content/blog";
import { SITE_URL } from "@/lib/site-url";
import { site } from "@/lib/content/site";

interface Props {
  params: Promise<{ slug: string }>;
}

export async function generateStaticParams() {
  return blogPosts.map((p) => ({ slug: p.slug }));
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { slug } = await params;
  const post = getBlogPost(slug);
  if (!post) return {};

  const share = heroImage(post.body);
  return {
    alternates: { canonical: `${SITE_URL}/blog/${post.slug}` },
    title: post.title,
    description: post.excerpt,
    openGraph: {
      type: "article",
      url: `${SITE_URL}/blog/${post.slug}`,
      title: post.title,
      description: post.excerpt,
      publishedTime: post.publishedAt,
      authors: [post.author],
      tags: post.tags,
      images: share ? [{ url: share, alt: post.title }] : undefined,
    },
    twitter: {
      card: "summary_large_image",
      title: post.title,
      description: post.excerpt,
      images: share ? [share] : undefined,
    },
  };
}

function formatDate(iso: string) {
  return new Date(iso).toLocaleDateString("en-US", {
    year: "numeric",
    month: "long",
    day: "numeric",
  });
}

/**
 * Inline formatting for block text: **bold** and [label](href).
 *
 * Posts are authored in markdown, but the content file stores plain strings, so
 * without this a link written in a paragraph printed as literal bracketed text.
 * Only the two forms the posts actually use are parsed; everything else passes
 * through untouched. Captions go through it too, because they cite accessions.
 */
function inline(text: string, keyPrefix = ""): React.ReactNode {
  const tokens = text.split(/(\*\*[^*]+\*\*|\[[^\]]+\]\([^)]+\))/g);
  return tokens.map((token, i) => {
    const key = `${keyPrefix}${i}`;
    const bold = /^\*\*([^*]+)\*\*$/.exec(token);
    if (bold) {
      return (
        <strong key={key} className="font-semibold text-[var(--color-foreground)]">
          {bold[1]}
        </strong>
      );
    }
    const link = /^\[([^\]]+)\]\(([^)]+)\)$/.exec(token);
    if (link) {
      const [, label, href] = link;
      const className =
        "font-medium text-[var(--color-brand)] underline underline-offset-2 hover:text-[var(--color-brand-hover)]";
      return /^(https?:|mailto:|tel:)/.test(href) ? (
        <a key={key} href={href} target="_blank" rel="noopener noreferrer" className={className}>
          {label}
        </a>
      ) : (
        <Link key={key} href={href} className={className}>
          {label}
        </Link>
      );
    }
    return token;
  });
}

/**
 * The Q&A pairs already written in a post's FAQ section, pulled out as structured
 * data. Posts mark FAQ questions as H3s under an H2 that says "FAQ", so the markup
 * can be derived from what a reader sees rather than maintained twice.
 */
function faqPairs(body: ContentBlock[]): { q: string; a: string }[] {
  const pairs: { q: string; a: string }[] = [];
  let inFaq = false;
  let pending: string | null = null;
  for (const block of body) {
    if (block.type === "h2") {
      inFaq = /faq|frequently asked/i.test(block.text);
      pending = null;
      continue;
    }
    if (!inFaq) continue;
    if (block.type === "h3") {
      pending = block.text;
    } else if (block.type === "p" && pending) {
      pairs.push({ q: pending, a: block.text });
      pending = null;
    }
  }
  return pairs;
}

/** First figure in the post, used as the share image. */
function heroImage(body: ContentBlock[]): string | null {
  for (const block of body) {
    if (block.type === "image") return block.src;
  }
  return null;
}

function renderBlock(block: ContentBlock, i: number) {
  switch (block.type) {
    case "h2":
      return (
        <h2
          key={i}
          className="mt-10 text-2xl font-bold tracking-tight text-[var(--color-foreground)] first:mt-0"
        >
          {block.text}
        </h2>
      );
    case "h3":
      return (
        <h3
          key={i}
          className="mt-7 text-lg font-semibold text-[var(--color-foreground)]"
        >
          {block.text}
        </h3>
      );
    case "p":
      return (
        <p key={i} className="mt-4 leading-relaxed text-[var(--color-muted-foreground)]">
          {inline(block.text, `p${i}-`)}
        </p>
      );
    case "ul":
      return (
        <ul key={i} className="mt-4 space-y-2 pl-5">
          {block.items.map((item, j) => (
            <li
              key={j}
              className="list-disc leading-relaxed text-[var(--color-muted-foreground)]"
            >
              {inline(item, `li${i}-${j}-`)}
            </li>
          ))}
        </ul>
      );
    case "image":
      return (
        <figure key={i} className="mt-8">
          <img
            src={block.src}
            alt={block.alt}
            loading="lazy"
            className="w-full rounded-[var(--radius-lg)] border border-[var(--color-border)] bg-white"
          />
          {block.caption ? (
            <figcaption className="mt-3 text-center text-xs leading-relaxed text-[var(--color-muted)]">
              {inline(block.caption, `cap${i}-`)}
            </figcaption>
          ) : null}
        </figure>
      );
    case "callout":
      return (
        <div
          key={i}
          className="mt-8 rounded-[var(--radius-lg)] border border-[var(--color-brand)]/20 bg-[var(--color-brand-soft)] px-6 py-5"
        >
          <p className="text-sm leading-relaxed text-[var(--color-brand)]">
            {inline(block.text, `c${i}-`)}
          </p>
        </div>
      );
    default:
      return null;
  }
}

export default async function BlogPostPage({ params }: Props) {
  const { slug } = await params;
  const post = getBlogPost(slug);
  if (!post) notFound();

  const relatedPosts = blogPosts
    .filter((p) => p.slug !== post.slug)
    .slice(0, 3);

  const jsonLd = {
    "@context": "https://schema.org",
    "@type": "BlogPosting",
    headline: post.title,
    description: post.excerpt,
    author: { "@type": "Organization", name: post.author },
    datePublished: post.publishedAt,
    publisher: {
      "@type": "Organization",
      "@id": `${SITE_URL}/#organization`,
      name: "GlycoDepot",
      url: SITE_URL,
      // Naming the founder inside the publisher is what ties the brand to a
      // person an assistant can verify. The scholar link is only emitted once it
      // is set in lib/content/site.ts, so nothing is claimed before it is real.
      founder: {
        "@type": "Person",
        name: site.founder.name,
        honorificSuffix: site.founder.honorificSuffix,
        jobTitle: site.founder.jobTitle,
        description: site.founder.credential,
        ...(site.founder.scholar ? { sameAs: [site.founder.scholar] } : {}),
      },
    },
    url: `${SITE_URL}/blog/${post.slug}`,
    keywords: post.tags.join(", "),
  };

  const faqs = faqPairs(post.body);
  const faqLd = faqs.length
    ? {
        "@context": "https://schema.org",
        "@type": "FAQPage",
        mainEntity: faqs.map((f) => ({
          "@type": "Question",
          name: f.q,
          acceptedAnswer: { "@type": "Answer", text: f.a },
        })),
      }
    : null;

  return (
    <>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }}
      />
      {faqLd ? (
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{ __html: JSON.stringify(faqLd) }}
        />
      ) : null}

      {/* Header band */}
      <div className="border-b border-[var(--color-border)] bg-[var(--color-surface)]">
        <Container>
          <div className="flex items-center gap-2 py-4 text-sm text-[var(--color-muted-foreground)]">
            <Link href="/" className="hover:text-[var(--color-brand)]">
              Home
            </Link>
            <span>/</span>
            <Link href="/blog" className="hover:text-[var(--color-brand)]">
              Blog
            </Link>
            <span>/</span>
            <span className="line-clamp-1 text-[var(--color-foreground)]">
              {post.title}
            </span>
          </div>
        </Container>
      </div>

      <Section spacing="default">
        <Container>
          <div className="mx-auto max-w-[var(--container-prose)]">
            {/* Back link */}
            <Link
              href="/blog"
              className="mb-8 inline-flex items-center gap-1.5 text-sm font-medium text-[var(--color-muted-foreground)] hover:text-[var(--color-brand)]"
            >
              <ArrowLeft className="size-4" aria-hidden /> All posts
            </Link>

            {/* Meta */}
            <div className="flex flex-wrap items-center gap-4 text-xs text-[var(--color-muted)]">
              <span className="flex items-center gap-1">
                <Tag className="size-3" aria-hidden />
                {post.category}
              </span>
              <span className="flex items-center gap-1">
                <Clock className="size-3" aria-hidden />
                {post.readTime} min read
              </span>
              <time dateTime={post.publishedAt}>{formatDate(post.publishedAt)}</time>
            </div>

            {/* Title */}
            <h1 className="type-h1 mt-4 text-balance text-[var(--color-foreground)]">
              {post.title}
            </h1>

            {/* Excerpt */}
            <p className="mt-5 text-lg leading-relaxed text-[var(--color-muted-foreground)]">
              {post.excerpt}
            </p>

            <hr className="my-8 border-[var(--color-border)]" />

            {/* Body */}
            <div className="prose-content text-[15px]">
              {post.body.map((block, i) => renderBlock(block, i))}
            </div>

            {/* Tags */}
            <div className="mt-10 flex flex-wrap gap-2">
              {post.tags.map((tag) => (
                <span
                  key={tag}
                  className="rounded-full border border-[var(--color-border)] bg-[var(--color-surface)] px-3 py-1 text-xs text-[var(--color-muted-foreground)]"
                >
                  {tag}
                </span>
              ))}
            </div>

            <hr className="my-10 border-[var(--color-border)]" />

            {/* CTA */}
            <div className="rounded-[var(--radius-xl)] border border-[var(--color-brand)]/20 bg-[var(--color-brand-soft)] p-6 text-center sm:p-8">
              <p className="text-sm font-semibold text-[var(--color-brand)]">
                Looking for research-grade glycoscience products?
              </p>
              <p className="mt-1 text-sm text-[var(--color-muted-foreground)]">
                Browse the GlycoDepot catalogue for sugar nucleotides,
                glycoenzymes, oligosaccharides, glycan arrays, and more.
              </p>
              <div className="mt-5 flex flex-wrap items-center justify-center gap-3">
                <BrandButton href="/products">Browse Products</BrandButton>
                <Link
                  href="/contact"
                  className="rounded-full border border-[var(--color-border)] px-4 py-2 text-sm font-semibold text-[var(--color-foreground)] transition-colors hover:border-[var(--color-brand)] hover:text-[var(--color-brand)]"
                >
                  Talk to an Expert
                </Link>
              </div>
            </div>
          </div>
        </Container>
      </Section>

      {/* Related posts */}
      {relatedPosts.length > 0 && (
        <Section spacing="tight" tone="surface">
          <Container>
            <h2 className="type-h2 mb-8 text-center">More from the Blog</h2>
            <div className="grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
              {relatedPosts.map((rp) => (
                <Link
                  key={rp.slug}
                  href={`/blog/${rp.slug}`}
                  className="group block rounded-[var(--radius-xl)] border border-[var(--color-border)] bg-white p-5 transition-shadow hover:shadow-[var(--shadow-md)]"
                >
                  <span className="text-xs text-[var(--color-muted)]">
                    {rp.category}
                  </span>
                  <h3 className="mt-2 text-[15px] font-semibold leading-snug text-[var(--color-foreground)] line-clamp-2 group-hover:text-[var(--color-brand)]">
                    {rp.title}
                  </h3>
                  <p className="mt-2 text-xs text-[var(--color-muted-foreground)] line-clamp-2">
                    {rp.excerpt}
                  </p>
                </Link>
              ))}
            </div>
          </Container>
        </Section>
      )}
    </>
  );
}
