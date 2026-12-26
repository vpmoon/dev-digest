import { describe, it, expect } from "vitest";
import { estimateTokens } from "./token-estimate";

describe("estimateTokens", () => {
  it("returns 0 for empty array", () => {
    expect(estimateTokens([])).toBe(0);
  });

  it("returns ceil(charCount / 4) for single doc", () => {
    // 100 chars → ceil(100/4) = 25
    expect(estimateTokens([{ charCount: 100 }])).toBe(25);
  });

  it("returns ceil(sum / 4) for multiple docs", () => {
    // 100 + 50 = 150 → ceil(150/4) = 38
    expect(estimateTokens([{ charCount: 100 }, { charCount: 50 }])).toBe(38);
  });

  it("uses ceil not round for fractional values", () => {
    // 5 chars → ceil(5/4) = 2 (not round(5/4) = 1)
    expect(estimateTokens([{ charCount: 5 }])).toBe(2);
  });

  it("handles large char counts correctly", () => {
    // 10000 chars → ceil(10000/4) = 2500
    expect(estimateTokens([{ charCount: 10000 }])).toBe(2500);
  });

  it("sums multiple docs before dividing", () => {
    // 3 + 1 = 4 → ceil(4/4) = 1
    expect(estimateTokens([{ charCount: 3 }, { charCount: 1 }])).toBe(1);
  });
});
