import type { ScfDecision, ScfVariant } from "./types";

type Config = {
  coreSizes: string[];
  minimumMarginPercent: unknown;
  maximumReturnRatePercent: unknown;
  coreSizeSuppressionPercent: unknown;
  slowMoverUnits30dThreshold?: number | null;
  defaultShippingCost: unknown;
};
type Product = {
  productStatus?: string | null;
  productCreatedAt?: Date | string | null;
  price: unknown; costOfGoods: unknown; shippingCost: unknown; returnRatePercent: unknown; currency?: string | null;
  inventoryQuantity: number | null; availability: string; variants: unknown; unitsSold30d?: number | null; daysSinceLastSale?: number | null;
};
const numberOrNull = (value: unknown) => {
  if (value === null || value === undefined || value === "") return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
};

export function evaluateScfProduct(product: Product, config: Config, enriched = false): ScfDecision {
  const reasons: string[] = [];
  const labels: string[] = [];
  const price = numberOrNull(product.price);
  const cogs = numberOrNull(product.costOfGoods);
  const shipping = numberOrNull(product.shippingCost) ?? numberOrNull(config.defaultShippingCost);
  const returns = numberOrNull(product.returnRatePercent);
  const minimumMargin = numberOrNull(config.minimumMarginPercent) ?? 20;
  const maximumReturns = numberOrNull(config.maximumReturnRatePercent) ?? 20;
  const sizeThreshold = numberOrNull(config.coreSizeSuppressionPercent) ?? 50;
  const variants = Array.isArray(product.variants) ? product.variants as ScfVariant[] : [];
  let marginPercent: number | null = null;
  if (product.productStatus && product.productStatus !== "ACTIVE") reasons.push("Product is not active in the Shopify storefront.");
  let needsReview = false;

  const variantCostsComplete = variants.length > 0 && variants.every(v => numberOrNull(v.price) !== null && Number(v.price) > 0 && numberOrNull(v.costOfGoods) !== null && v.costCurrency === product.currency);
  if (shipping === null) { needsReview = true; reasons.push("Shipping cost is missing; landed margin cannot be verified."); }
  if (cogs === null && !variantCostsComplete) { needsReview = true; reasons.push("Cost of goods is missing or inconsistent across variants; profitability cannot be verified."); }
  if (shipping !== null) {
    const margins = cogs !== null && price !== null && price > 0
      ? [((price - cogs - shipping) / price) * 100]
      : cogs !== null && variants.length && variants.every(v => numberOrNull(v.price) !== null)
        ? variants.map(v => ((Number(v.price) - cogs - shipping) / Number(v.price)) * 100)
        : variantCostsComplete
          ? variants.map(v => ((Number(v.price) - Number(v.costOfGoods) - shipping) / Number(v.price)) * 100)
          : [];
    if (margins.length) marginPercent = Math.min(...margins);
  }
  if (marginPercent !== null) {
    if (marginPercent < minimumMargin) reasons.push(`Margin ${marginPercent.toFixed(1)}% is below the configured ${minimumMargin}% minimum.`);
    if (marginPercent >= minimumMargin + 15) labels.push("high_margin_hero");
  } else { needsReview = true; reasons.push("A valid price and cost combination is required to calculate margin."); }
  if (returns === null) { needsReview = true; reasons.push("Return-rate data is missing."); }
  else if (returns > maximumReturns) reasons.push(`Return rate ${returns.toFixed(1)}% exceeds the configured ${maximumReturns}% maximum.`);

  if (product.availability === "out_of_stock" || product.inventoryQuantity === 0) reasons.push("The product is out of stock.");
  else if (product.availability === "unknown" || product.inventoryQuantity === null) { needsReview = true; reasons.push("Inventory availability is unknown; confirm stock before paid promotion."); }
  const coreSizes = config.coreSizes.map(s => s.trim().toLowerCase()).filter(Boolean);
  if (coreSizes.length && variants.length) {
    const coreVariants = variants.filter(v => v.selectedOptions.some(o => o.name.toLowerCase().includes("size") && coreSizes.includes(o.value.toLowerCase())));
    if (!coreVariants.length) { needsReview = true; reasons.push("Configured core sizes could not be matched to product variants."); }
    else {
      if (coreVariants.some(v => v.inventoryQuantity === null)) { needsReview = true; reasons.push("Inventory quantity is unknown for one or more core-size variants."); }
      const unavailable = coreVariants.filter(v => !v.availableForSale || v.inventoryQuantity === 0).length;
      const percentage = unavailable / coreVariants.length * 100;
      if (percentage >= sizeThreshold) { reasons.push(`${percentage.toFixed(0)}% of core-size variants are unavailable.`); labels.push("broken_size_curve"); }
    }
  } else if (coreSizes.length && !variants.length) {
    needsReview = true; reasons.push("Variant-level inventory is unavailable for the configured size-curve rule.");
  }
  const slowMoverThreshold = numberOrNull(config.slowMoverUnits30dThreshold) ?? 2;
  const createdAtMs = product.productCreatedAt instanceof Date ? product.productCreatedAt.getTime() : product.productCreatedAt ? new Date(product.productCreatedAt).getTime() : 0;
  const productAgeDays = createdAtMs ? Math.floor((Date.now() - createdAtMs) / (24 * 60 * 60 * 1000)) : 0;
  if (productAgeDays >= 30 && product.unitsSold30d !== null && product.unitsSold30d !== undefined && product.unitsSold30d <= slowMoverThreshold) labels.push("slow_mover");
  if (productAgeDays >= 30 && product.daysSinceLastSale !== null && product.daysSinceLastSale !== undefined && product.daysSinceLastSale >= 30) labels.push("slow_mover");
  if (enriched) labels.push("ai_enriched");

  const hardSuppression = reasons.some(r => r === "Product is not active in the Shopify storefront." || r.includes("below the configured") || r.includes("exceeds the configured") || r === "The product is out of stock." || r.includes("core-size variants are unavailable"));
  const status = hardSuppression ? "SUPPRESSED" : needsReview ? "NEEDS_REVIEW" : "ELIGIBLE";
  return { eligible: status === "ELIGIBLE", status, labels: [...new Set(labels)], reasons, marginPercent };
}
