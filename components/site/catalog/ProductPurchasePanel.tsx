"use client";

import { useState } from "react";
import { Minus, Plus, ShieldCheck, Truck, FlaskConical } from "lucide-react";
import { cn } from "@/lib/utils";
import { formatMoney } from "@/lib/format";
import { canSelectVariant } from "@/lib/cart/variant-availability";
import { pricedVariant } from "@/lib/cart/price-policy";
import type { Product, ProductVariant } from "@/lib/cart";
import { AddToCartButton } from "./AddToCartButton";
import { AddToQuoteButton } from "./AddToQuoteButton";

interface PurchasePanelProps {
  product: Product;
}

export function ProductPurchasePanel({ product }: PurchasePanelProps) {
  const variants = product.variants;
  /**
   * Open on the variant the product is priced by, so the price on arrival is
   * the price the Merchant feed advertised. See `pricedVariant` for why these
   * must not be chosen by different rules.
   */
  const initial =
    pricedVariant(variants) ?? variants.find((v) => v.inStock) ?? variants[0];
  const [variantId, setVariantId] = useState<string | undefined>(initial?.id);
  const [qty, setQty] = useState(1);

  const variant: ProductVariant | undefined = variants.find(
    (v) => v.id === variantId,
  );
  // Glycan standards are bought by form (free reducing, Asn, 2-AB …) as well as
  // by pack size, so the picker is labelled for both.
  const offersForms = variants.some((v) =>
    /free reducing|labelled|\basn\b|oxazoline|bromoacetamide/i.test(v.name ?? ""),
  );
  const activePrice = variant ? variant.price : product.price;
  // A concrete price always wins over the legacy product-level RFQ flag.
  // Some imported products retain isRfq=true even after variant prices are set.
  const isQuote = activePrice === null;
  const activeCompareAt = variant
    ? (variant.compareAtPrice ?? null)
    : (product.compareAtPrice ?? null);

  return (
    <div className="space-y-7">
      <div className="space-y-1">
        <span className="type-overline text-[var(--color-muted)]">
          {isQuote ? "Pricing" : "Price"}
        </span>
        <div className="flex items-baseline gap-2.5">
          <div
            className={cn(
              "text-[28px] font-bold leading-none",
              isQuote
                ? "text-[var(--color-brand)]"
                : "text-[var(--color-foreground)]",
            )}
          >
            {formatMoney(activePrice)}
          </div>
          {!isQuote && activeCompareAt ? (
            <s className="text-[17px] font-medium leading-none text-[var(--color-muted)] decoration-[var(--color-muted)]/70">
              {formatMoney(activeCompareAt)}
            </s>
          ) : null}
        </div>
        {!isQuote ? (
          <p className="text-[13px] text-[var(--color-muted)]">
            per {variant?.name ?? "unit"} · exclusive of tax & shipping
          </p>
        ) : null}
      </div>

      {variants.length > 1 ? (
        <div className="space-y-2.5">
          <p className="text-[13px] font-semibold uppercase tracking-wider text-[var(--color-muted)]">
            {offersForms ? "Size / form" : "Size"}
          </p>
          <div className="flex flex-wrap gap-2">
            {variants.map((v) => {
              const active = v.id === variantId;
              const selectable = canSelectVariant(v);
              return (
                <button
                  key={v.id}
                  type="button"
                  disabled={!selectable}
                  aria-pressed={active}
                  onClick={() => setVariantId(v.id)}
                  className={cn(
                    "inline-flex flex-col items-start gap-0.5 rounded-[var(--radius-md)] border px-3 py-2 text-left text-[13px] font-semibold transition-all",
                    active
                      ? "border-[var(--color-brand)] bg-[var(--color-brand-soft)] text-[var(--color-brand)]"
                      : selectable
                        ? "border-[var(--color-border)] bg-white text-[var(--color-foreground)] hover:border-[var(--color-brand)]"
                        : "border-[var(--color-border)] bg-[var(--color-surface)] text-[var(--color-muted)] line-through",
                  )}
                >
                  <span>{v.name ?? "Default"}</span>
                  {v.price ? (
                    <span
                      className={cn(
                        "text-[12px] font-medium",
                        active
                          ? "text-[var(--color-brand)]"
                          : "text-[var(--color-muted)]",
                      )}
                    >
                      {formatMoney(v.price)}
                    </span>
                  ) : (
                    <span className="text-[12px] font-medium text-[var(--color-muted)]">
                      Quote
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        </div>
      ) : null}

      <div className="space-y-2.5">
        <p className="text-[13px] font-semibold uppercase tracking-wider text-[var(--color-muted)]">
          Quantity
        </p>
        <div className="inline-flex items-center rounded-full border border-[var(--color-border)] bg-white">
          <button
            type="button"
            aria-label="Decrease quantity"
            onClick={() => setQty((q) => Math.max(1, q - 1))}
            className="grid size-10 place-items-center rounded-l-full text-[var(--color-foreground)] hover:bg-[var(--color-surface)]"
          >
            <Minus className="size-4" />
          </button>
          <input
            type="number"
            inputMode="numeric"
            min={1}
            value={qty}
            onChange={(e) => setQty(Math.max(1, Number(e.target.value) || 1))}
            className="h-10 w-14 bg-transparent text-center text-sm font-semibold focus:outline-none"
            aria-label="Quantity"
          />
          <button
            type="button"
            aria-label="Increase quantity"
            onClick={() => setQty((q) => q + 1)}
            className="grid size-10 place-items-center rounded-r-full text-[var(--color-foreground)] hover:bg-[var(--color-surface)]"
          >
            <Plus className="size-4" />
          </button>
        </div>
      </div>

      <div className="flex flex-wrap gap-3">
        {!isQuote ? (
          <AddToCartButton
            product={product}
            variant={variant}
            quantity={qty}
            size="lg"
            label="Checkout"
            checkoutOnAdd
          />
        ) : null}
        <AddToQuoteButton
          product={product}
          variant={variant}
          quantity={qty}
          tone={isQuote ? "brand" : "outline"}
          size="lg"
          label="Request a quote"
        />
      </div>

      {product.categories.includes("bulk-supply") ? (
        // Bulk Supply ingredients are sold for manufacturing, so the research
        // trust lines (and "Research Use Only") would contradict the page.
        <ul className="grid gap-3 border-t border-[var(--color-border)] pt-6 text-[13px] text-[var(--color-muted-foreground)]">
          <li className="flex items-center gap-3">
            <ShieldCheck className="size-4 text-[var(--color-brand)]" aria-hidden />
            Certificate of analysis with every lot · TDS, SDS and samples on request
          </li>
          <li className="flex items-center gap-3">
            <Truck className="size-4 text-[var(--color-brand)]" aria-hidden />
            Worldwide shipping · 1 kg, 10 kg and 25 kg packs, larger volumes on request
          </li>
          <li className="flex items-center gap-3">
            <FlaskConical className="size-4 text-[var(--color-brand)]" aria-hidden />
            Grade and intended use confirmed with your quote
          </li>
        </ul>
      ) : (
        <ul className="grid gap-3 border-t border-[var(--color-border)] pt-6 text-[13px] text-[var(--color-muted-foreground)]">
          <li className="flex items-center gap-3">
            <ShieldCheck className="size-4 text-[var(--color-brand)]" aria-hidden />
            ISO 9001:2015 facilities · CoA + batch tracking with every shipment
          </li>
          <li className="flex items-center gap-3">
            <Truck className="size-4 text-[var(--color-brand)]" aria-hidden />
            Worldwide shipping · dry-ice option for thermolabile reagents
          </li>
          <li className="flex items-center gap-3">
            <FlaskConical className="size-4 text-[var(--color-brand)]" aria-hidden />
            Research Use Only — not for human or veterinary clinical use
          </li>
        </ul>
      )}
    </div>
  );
}
