export type ScfVariant = {
  id: string;
  title: string;
  sku: string | null;
  barcode: string | null;
  imageUrl: string | null;
  price: string | null;
  inventoryQuantity: number | null;
  availableForSale: boolean;
  selectedOptions: { name: string; value: string }[];
  costOfGoods: string | null;
  costCurrency: string | null;
};

export type ScfProduct = {
  externalId: string;
  title: string;
  status: string | null;
  createdAt: string | null;
  description: string;
  vendor: string | null;
  productType: string | null;
  productUrl: string | null;
  imageUrl: string | null;
  price: string | null;
  currency: string | null;
  inventoryQuantity: number | null;
  availability: "in_stock" | "out_of_stock" | "unknown";
  variants: ScfVariant[];
  rawData: unknown;
};

export type ScfDecision = {
  eligible: boolean;
  status: "ELIGIBLE" | "SUPPRESSED" | "NEEDS_REVIEW";
  labels: string[];
  reasons: string[];
  marginPercent: number | null;
};

export type ScfFeedRow = {
  item_id: string;
  title: string;
  description: string;
  url: string;
  brand: string;
  seller_name: string;
  seller_url?: string;
  gtin?: string;
  image_url: string;
  availability: "in_stock" | "out_of_stock" | "pre_order" | "backorder" | "unknown";
  price: string;
  target_countries: string[];
  store_country: string;
  group_id: string;
  listing_has_variations: boolean;
  item_group_title?: string;
  size?: string;
  color?: string;
  product_category?: string;
  variant_dict?: Record<string, string>;
  is_eligible_search: boolean;
  is_eligible_checkout: boolean;
  custom_label_0?: string;
  custom_label_1?: string;
  custom_label_2?: string;
  custom_label_3?: string;
  custom_label_4?: string;
};
