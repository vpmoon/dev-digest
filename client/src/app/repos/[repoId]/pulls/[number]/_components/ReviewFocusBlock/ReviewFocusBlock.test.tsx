/* ReviewFocusBlock RTL tests (S8b) */
import { describe, it, expect } from "vitest";
import { render, screen } from "@testing-library/react";
import type { ReviewFocusItem } from "@devdigest/shared";
import { ReviewFocusBlock } from "./ReviewFocusBlock";

const TWO_ITEMS: ReviewFocusItem[] = [
  { file: "src/config.ts", line: 11, reason: "Live Stripe key committed in plaintext" },
  { file: "src/routes/auth.ts", line: 42, reason: "Missing rate limiting" },
];

describe("ReviewFocusBlock", () => {
  it("renders header, badge with count, and both links when given 2 items", () => {
    render(<ReviewFocusBlock items={TWO_ITEMS} />);

    expect(screen.getByText(/REVIEW FOCUS — READ THESE FIRST/i)).toBeInTheDocument();
    expect(screen.getByText("2")).toBeInTheDocument();

    const links = screen.getAllByRole("link");
    expect(links).toHaveLength(2);

    expect(links[0]).toHaveTextContent("src/config.ts:11");
    expect(links[0]).toHaveTextContent("Live Stripe key committed in plaintext");
    expect(links[0]).toHaveAttribute(
      "href",
      "?tab=diff&file=src%2Fconfig.ts",
    );

    expect(links[1]).toHaveTextContent("src/routes/auth.ts:42");
    expect(links[1]).toHaveTextContent("Missing rate limiting");
    expect(links[1]).toHaveAttribute(
      "href",
      "?tab=diff&file=src%2Froutes%2Fauth.ts",
    );
  });

  it("renders nothing (null) when items is empty", () => {
    const { container } = render(<ReviewFocusBlock items={[]} />);
    expect(container.firstChild).toBeNull();
  });
});
