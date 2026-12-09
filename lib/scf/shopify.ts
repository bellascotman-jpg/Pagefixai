import { decryptCredentials } from "@/lib/store-integrations/crypto";
import { validateAuditUrl } from "@/lib/audit/ssrf";
import type { ScfProduct, ScfVariant } from "./types";

type ShopifyPage = { products: { nodes: Array<{
  id: string; title: string; status: string; createdAt: string; descriptionHtml: string | null; vendor: string | null; productType: string | null;
  onlineStoreUrl: string | null; totalInventory: number | null; featuredImage: { url: string } | null;
  priceRangeV2: { minVariantPrice: { amount: string; currencyCode: string } } | null;
  variants: { nodes: Array<{ id: string; title: string; sku: string | null; barcode: string | null; image: { url: string } | null; price: string;
    inventoryQuantity: number | null; availableForSale: boolean; selectedOptions: { name: string; value: string }[];
    inventoryItem: { unitCost: { amount: string; currencyCode: string } | null } | null;
  }>; pageInfo: { hasNextPage: boolean; endCursor: string | null } };
}>; pageInfo: { hasNextPage: boolean; endCursor: string | null } } };

function plainText(html: string | null) {
  return (html ?? "").replace(/<script[\s\S]*?<\/script>/gi, " ").replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<[^>]+>/g, " ").replace(/&nbsp;/g, " ").replace(/&amp;/g, "&")
    .replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/\s+/g, " ").trim().slice(0, 5000);
}

export async function queryShopify<T>(domain: string, token: string, query: string, variables: Record<string, unknown>) {
  for (let attempt = 0; attempt < 4; attempt++) {
    const response = await fetch("https://" + domain + "/admin/api/2026-10/graphql.json", {
      method: "POST", headers: { "content-type": "application/json", "x-shopify-access-token": token },
      body: JSON.stringify({ query, variables }), cache: "no-store", redirect: "error", signal: AbortSignal.timeout(25000),
    });
    if (response.status === 429) {
      if (attempt === 3) throw new Error("SHOPIFY_RATE_LIMITED");
      await new Promise(resolve => setTimeout(resolve, 500 * (attempt + 1)));
      continue;
    }
    if (!response.ok) throw new Error("SHOPIFY_API_HTTP_" + response.status);
    const body = await response.json() as { data?: T; errors?: unknown[] };
    if (body.errors?.length) {
      const detail = JSON.stringify(body.errors).toLowerCase();
      if (detail.includes("access denied") || detail.includes("permission")) throw new Error("SHOPIFY_PERMISSION_DENIED");
      if (detail.includes("throttled") || detail.includes("rate limit")) {
        if (attempt === 3) throw new Error("SHOPIFY_RATE_LIMITED");
        await new Promise(resolve => setTimeout(resolve, 500 * (attempt + 1)));
        continue;
      }
      throw new Error("SHOPIFY_CATALOG_QUERY_FAILED");
    }
    if (!body.data) throw new Error("SHOPIFY_CATALOG_QUERY_FAILED");
    return body.data;
  }
  throw new Error("SHOPIFY_RATE_LIMITED");
}

export async function readShopifyCatalog(integration: { shopDomain: string; encryptedCredentials: string }) {
  const credentials = decryptCredentials<{ accessToken?: string }>(integration.encryptedCredentials);
  if (!credentials.accessToken) throw new Error("SHOPIFY_ACCESS_TOKEN_MISSING");
  await validateAuditUrl(`https://${integration.shopDomain}`);
  const products: ScfProduct[] = [];
  let cursor: string | null = null;
  for (let page = 0; page < 40; page++) {
    const data: ShopifyPage = await queryShopify<ShopifyPage>(integration.shopDomain, credentials.accessToken,
      `query ScfCatalog($after: String) {
        products(first: 25, after: $after) {
          nodes { id title status createdAt descriptionHtml vendor productType onlineStoreUrl totalInventory
            featuredImage { url } priceRangeV2 { minVariantPrice { amount currencyCode } }
            variants(first: 25) { nodes { id title sku barcode image { url } price inventoryQuantity availableForSale selectedOptions { name value }
              inventoryItem { unitCost { amount currencyCode } } } pageInfo { hasNextPage endCursor } }
          }
          pageInfo { hasNextPage endCursor }
        }
      }`, { after: cursor });
    for (const p of data.products.nodes) {
      const normalizeVariant = (v: ShopifyPage["products"]["nodes"][number]["variants"]["nodes"][number]): ScfVariant => ({
        id: v.id, title: v.title, sku: v.sku, barcode: v.barcode, imageUrl: v.image?.url ?? null, price: v.price || null,
        inventoryQuantity: v.inventoryQuantity, availableForSale: Boolean(v.availableForSale),
        selectedOptions: v.selectedOptions, costOfGoods: v.inventoryItem?.unitCost?.amount ?? null, costCurrency: v.inventoryItem?.unitCost?.currencyCode ?? null,
      });
      const variants: ScfVariant[] = p.variants.nodes.map(normalizeVariant);
      let variantCursor = p.variants.pageInfo.endCursor;
      for (let variantPage = 0; p.variants.pageInfo.hasNextPage && variantPage < 20; variantPage++) {
        if (!variantCursor) throw new Error("SHOPIFY_VARIANT_CURSOR_MISSING");
        const more = await queryShopify<{ product: { variants: { nodes: ShopifyPage["products"]["nodes"][number]["variants"]["nodes"]; pageInfo: { hasNextPage: boolean; endCursor: string | null } } } }>(
          integration.shopDomain, credentials.accessToken,
          "query ScfProductVariants($id: ID!, $after: String) { product(id: $id) { variants(first: 100, after: $after) { nodes { id title sku price inventoryQuantity availableForSale selectedOptions { name value } inventoryItem { unitCost { amount currencyCode } } } pageInfo { hasNextPage endCursor } } } }",
          { id: p.id, after: variantCursor }
        );
        variants.push(...more.product.variants.nodes.map(normalizeVariant));
        variantCursor = more.product.variants.pageInfo.endCursor;
        if (!more.product.variants.pageInfo.hasNextPage) break;
        if (variantPage === 19) throw new Error("SHOPIFY_VARIANT_PAGE_LIMIT_REACHED");
      }
      const currency = p.priceRangeV2?.minVariantPrice.currencyCode ?? null;
      const price = p.priceRangeV2?.minVariantPrice.amount ?? null;
      const inventory = p.totalInventory ?? (variants.length && variants.every(v => v.inventoryQuantity !== null) ? variants.reduce((total,v) => total + (v.inventoryQuantity ?? 0),0) : null);
      products.push({
        externalId: p.id, title: p.title, status: p.status, createdAt: p.createdAt, description: plainText(p.descriptionHtml), vendor: p.vendor,
        productType: p.productType, productUrl: p.onlineStoreUrl, imageUrl: p.featuredImage?.url ?? null,
        price, currency, inventoryQuantity: inventory,
        availability: inventory === null ? "unknown" : inventory > 0 ? "in_stock" : "out_of_stock",
        variants, rawData: p,
      });
    }
    if (!data.products.pageInfo.hasNextPage) break;
    cursor = data.products.pageInfo.endCursor;
    if (!cursor) throw new Error("SHOPIFY_CATALOG_CURSOR_MISSING");
    if (page === 39) throw new Error("SHOPIFY_CATALOG_PAGE_LIMIT_REACHED");
    await new Promise(resolve => setTimeout(resolve, 250));
  }
  return products;
}


export async function readShopifySalesMetrics(integration: { shopDomain: string; encryptedCredentials: string }) {
  const credentials = decryptCredentials<{ accessToken?: string }>(integration.encryptedCredentials);
  if (!credentials.accessToken) throw new Error("SHOPIFY_ACCESS_TOKEN_MISSING");
  await validateAuditUrl("https://" + integration.shopDomain);
  const now = new Date();
  const since30 = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000);
  const since90 = new Date(now.getTime() - 90 * 24 * 60 * 60 * 1000);
  const search = "created_at:>=" + since90.toISOString().slice(0,10) + " status:any";
  type OrdersPage = { orders: { nodes: Array<{
    id: string; createdAt: string; cancelledAt: string | null;
    lineItems: { nodes: Array<{ product: { id: string } | null; quantity: number }>; pageInfo: { hasNextPage: boolean } };
  }>; pageInfo: { hasNextPage: boolean; endCursor: string | null } } };
  const metrics = new Map<string,{unitsSold30d:number;lastSaleAt:Date|null}>();
  let cursor: string | null = null;
  let ordersSeen = 0;
  for (let page = 0; page < 40; page++) {
    const data: OrdersPage = await queryShopify<OrdersPage>(integration.shopDomain, credentials.accessToken,
      "query ScfOrderMetrics($after: String, $search: String!) { orders(first: 25, after: $after, query: $search) { nodes { id createdAt cancelledAt lineItems(first: 25) { nodes { product { id } quantity } pageInfo { hasNextPage } } } pageInfo { hasNextPage endCursor } } }",
      { after: cursor, search });
    for (const order of data.orders.nodes) {
      ordersSeen++;
      if (order.cancelledAt) continue;
      const createdAt = new Date(order.createdAt);
      for (const line of order.lineItems.nodes) {
        if (!line.product?.id) continue;
        const current = metrics.get(line.product.id) ?? { unitsSold30d: 0, lastSaleAt: null };
        if (createdAt >= since30) current.unitsSold30d += line.quantity;
        if (!current.lastSaleAt || createdAt > current.lastSaleAt) current.lastSaleAt = createdAt;
        metrics.set(line.product.id,current);
      }
      if (order.lineItems.pageInfo.hasNextPage) throw new Error("SHOPIFY_ORDER_LINE_ITEM_LIMIT_REACHED");
    }
    if (!data.orders.pageInfo.hasNextPage) break;
    cursor = data.orders.pageInfo.endCursor;
    if (!cursor) throw new Error("SHOPIFY_ORDER_CURSOR_MISSING");
    if (page === 39) throw new Error("SHOPIFY_ORDER_PAGE_LIMIT_REACHED");
    await new Promise(resolve => setTimeout(resolve,250));
  }
  const rows = new Map<string,{unitsSold30d:number;daysSinceLastSale:number}>();
  for (const [productId,value] of metrics) {
    rows.set(productId,{unitsSold30d:value.unitsSold30d,daysSinceLastSale:value.lastSaleAt?Math.floor((now.getTime()-value.lastSaleAt.getTime())/(24*60*60*1000)):90});
  }
  return { metrics: rows, ordersSeen, windowDays: 30 };
}
