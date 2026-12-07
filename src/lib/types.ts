export type ProductStatus = "available" | "reserved" | "sold" | "unlisted";
export type ProductCondition = "A" | "B";
export type ProductGender = "women" | "men";
export type StyleEra = "y2k" | "90s" | "80s" | "70s" | "vintage" | "modern";
export type FulfillmentStatus = "new" | "packing" | "shipped" | "delivered";
export type PaymentStatus =
  | "pending"
  | "paid"
  | "failed"
  | "refunded"
  // Customer paid but items were sold to another order (slow-payer race).
  // Admin must issue a manual refund via Sumit, then flip to "refunded".
  | "needs_refund";

export interface Product {
  id: string;
  slug: string;
  title_he: string;
  title_en?: string;
  description_he?: string;
  description_en?: string;
  price: number; // agorot
  category: string;
  subcategory?: string;
  /** Verbatim tag size, shown on the product detail page. */
  size?: string;
  /** Unified filter bucket (letter / EU number / "ONE SIZE"), shown on
   *  cards/listings and used by the storefront size filter. */
  size_bucket?: string | null;
  /** true = no size on the tag; size_bucket holds an AI estimate
   *  (letter range). Storefront shows "מידה משוערת" + a WhatsApp note. */
  size_estimated?: boolean;
  /** גזרה — leg shape for bottoms (jeans/pants). Storefront filter. */
  cut?: string | null;
  /** מותן — rise for bottoms (נמוך/בינוני/גבוה). Storefront filter. */
  rise?: string | null;
  /** סוג — t-shirt type (ממותג/אנימה/...). Storefront filter. */
  tee_type?: string | null;
  color_primary?: string;
  color_secondary?: string;
  brand?: string;
  material?: string;
  gender: ProductGender;
  style_era?: StyleEra;
  pattern?: string;
  condition: ProductCondition;
  condition_notes?: string;
  storage_location?: string;
  source?: string;
  cost_price?: number;
  /** false = photos still have the raw hanger background and need
   *  scripts/fix-hanger-images.ts. Admin-only (not in the anon grant). */
  bg_removed?: boolean;
  status: ProductStatus;
  reserved_until?: string | null;
  images: string[];
  /** Pre-bg-removal image URLs, snapshotted by fix-hanger-images.ts so
   *  a bad cut-out can be reverted. Admin-only (not in the anon grant). */
  original_images?: string[] | null;
  tags?: string[];
  created_at: string;
  sold_at?: string;
}

export interface ShippingAddress {
  street: string;
  house_number: string;
  apartment?: string;
  city: string;
  postal_code: string;
  /** @deprecated Old orders may still carry this combined field. Display
   *  code should prefer `house_number`/`apartment` when present. */
  address_extra?: string;
}

/** Pickup order address — stored in shipping_address when delivery_method
 *  is "pickup". No street address; coordination happens via WhatsApp. */
export interface PickupAddress {
  delivery_method: "pickup";
}

export interface Order {
  id: string;
  order_number: number;
  customer_name: string;
  customer_phone: string;
  customer_email?: string;
  shipping_address: ShippingAddress | PickupAddress;
  /** Null when the customer chose "same as shipping" — the display code
   *  should fall back to `shipping_address` in that case. */
  billing_address?: ShippingAddress | null;
  items: string[]; // product IDs
  subtotal: number;
  shipping_cost: number;
  total: number;
  vat_amount?: number;
  /** Set when a coupon was applied at checkout. Stored as the literal
   *  code typed (after uppercase normalization) so admin reports stay
   *  intact even if the coupon row is later deleted. */
  coupon_code?: string | null;
  /** Absolute agorot subtracted from the subtotal. Percent coupons are
   *  resolved to a concrete amount at checkout-time. */
  discount_amount?: number;
  payment_status: PaymentStatus;
  payment_reference?: string;
  fulfillment_status: FulfillmentStatus;
  tracking_number?: string;
  courier?: string;
  notes?: string;
  created_at: string;
  shipped_at?: string;
  delivered_at?: string;
}

export type RefundMode = "full" | "items" | "amount";

export interface OrderRefund {
  id: string;
  order_id: string;
  /** Agorot refunded in this single credit note. Total refunded for an
   *  order is the sum of all rows in this table for that order_id. */
  amount: number;
  mode: RefundMode;
  reason?: string | null;
  /** Order items (product ids) that were credited in this refund. May be
   *  empty for `mode = 'amount'`. */
  items_refunded: string[];
  /** Subset of `items_refunded` that were physically returned and put
   *  back on the shelf (status = 'available'). The rest are credited
   *  but stay sold (goodwill / damaged-item credits). */
  items_returned_to_stock: string[];
  shipping_refunded: boolean;
  /** CreditGuy gateway TransactionID for the card refund. Null when the
   *  card credit wasn't issued (Sumit not configured / dev-fallback). */
  sumit_transaction_id?: string | null;
  /** LionWheel tracking link for the reverse (return) shipment that
   *  collects the item from the customer. Null when no return pickup
   *  was booked (refund-only / goodwill credit). */
  return_tracking_link?: string | null;
  /** LionWheel public id of the return task, for support lookups. */
  return_public_id?: string | null;
  created_at: string;
}

export type CouponDiscountType = "percent" | "fixed_amount" | "free_shipping";

export interface Coupon {
  id: string;
  code: string;
  discount_type: CouponDiscountType;
  /** Overloaded by `discount_type`:
   *  - percent        → 1-100 (a percentage)
   *  - fixed_amount   → agorot off the subtotal
   *  - free_shipping  → stored as 0; the discount applied at checkout
   *                     equals the order's effective shipping_cost */
  discount_value: number;
  active: boolean;
  expires_at?: string | null;
  /** null = unlimited uses. */
  max_uses?: number | null;
  times_used: number;
  /** Minimum subtotal (agorot) required to use the coupon. null = no min. */
  min_subtotal?: number | null;
  notes?: string | null;
  created_at: string;
}

export interface InventoryBatch {
  id: string;
  source: string;
  supplier?: string;
  date_received?: string;
  total_kg?: number;
  total_pieces?: number;
  total_cost?: number;
  shipping_cost?: number;
  customs_cost?: number;
  notes?: string;
  created_at: string;
}

export interface CartItem {
  product: Product;
  quantity: number;
}

// AI size-tag analysis response from Claude Vision
export interface AISizeTagResult {
  raw_size: string | null;
  normalized_size:
    | "XS" | "S" | "M" | "L" | "XL" | "XXL" | "ONE-SIZE"
    | "36" | "38" | "40" | "42" | "44" | "46" | "48" | "50"
    | "UNKNOWN";
  brand: string | null;
  material: string | null;
  confidence: "low" | "medium" | "high";
}

// AI categorization response from Claude
export interface AICategorization {
  garment_type: string;
  subcategory: string;
  color_primary: string;
  color_secondary: string | null;
  style_era: StyleEra;
  pattern: string;
  gender: ProductGender;
  brand_visible: string | null;
  suggested_title_he: string;
  suggested_title_en: string;
  condition_notes: string;
}

export interface CheckoutFormData {
  customer_name: string;
  customer_phone: string;
  customer_email?: string;
  street: string;
  house_number: string;
  apartment?: string;
  city: string;
  postal_code: string;
  /** Optional separate billing address. When empty the customer chose
   *  "same as shipping" and these fields should not be sent. */
  billing_street?: string;
  billing_city?: string;
  billing_postal_code?: string;
}
