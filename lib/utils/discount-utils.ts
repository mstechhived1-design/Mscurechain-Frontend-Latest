export interface DiscountMeta {
  discountName?: string | null;
  discountReason?: string | null;
}

/**
 * Resolves the default Name shown for a discount field:
 * prefers an existing saved name, otherwise falls back to the logged-in user's name.
 */
export function resolveDefaultDiscountName(
  userName?: string | null,
  existingName?: string | null
): string {
  const existing = typeof existingName === "string" ? existingName.trim() : "";
  if (existing) return existing;
  const current = typeof userName === "string" ? userName.trim() : "";
  return current;
}

/**
 * Validates that a non-zero discount has a non-empty staff/approver Name.
 * Reason is optional everywhere.
 */
export function validateDiscountMeta(
  discountAmount: number | string | null | undefined,
  discountName?: string | null
): string | null {
  const numericDiscount = Number(discountAmount) || 0;
  if (numericDiscount <= 0) return null;
  const trimmedName = typeof discountName === "string" ? discountName.trim() : "";
  if (!trimmedName) {
    return "Please enter Name for the discount";
  }
  return null;
}

/**
 * Formats plain-text discount metadata for receipts, summaries, and messages.
 */
export function formatDiscountMetaText(
  name?: string | null,
  reason?: string | null
): string {
  const parts: string[] = [];
  const cleanName = typeof name === "string" ? name.trim() : "";
  const cleanReason = typeof reason === "string" ? reason.trim() : "";
  if (cleanName) parts.push(`Name: ${cleanName}`);
  if (cleanReason) parts.push(`Reason: ${cleanReason}`);
  return parts.join("\n");
}

/**
 * Escapes HTML special characters before interpolating discount metadata into print templates.
 */
export function escapeDiscountHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

/**
 * Formats safe inline HTML showing Discount Name and optional Reason for HTML print templates.
 */
export function formatDiscountMetaHtml(
  name?: string | null,
  reason?: string | null
): string {
  const parts: string[] = [];
  const cleanName = typeof name === "string" ? name.trim() : "";
  const cleanReason = typeof reason === "string" ? reason.trim() : "";
  if (cleanName) {
    parts.push(`<strong style="font-weight: 700;">Name: ${escapeDiscountHtml(cleanName)}</strong>`);
  }
  if (cleanReason) {
    parts.push(`<strong style="font-weight: 700;">Reason: ${escapeDiscountHtml(cleanReason)}</strong>`);
  }
  if (parts.length === 0) return "";
  return `<span class="discount-meta-block" style="display: inline-block;">${parts.join("<br/>")}</span>`;
}
