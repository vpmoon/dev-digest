/**
 * token-estimate.ts — Pure client-side token count estimate.
 * Formula: ceil(total_chars / 4)
 * This is a rough approximation used for display purposes only.
 */

/**
 * Estimate token count for a list of documents.
 * Returns 0 when docs is empty.
 */
export function estimateTokens(docs: { charCount: number }[]): number {
  if (docs.length === 0) return 0;
  const totalChars = docs.reduce((sum, d) => sum + d.charCount, 0);
  return Math.ceil(totalChars / 4);
}
