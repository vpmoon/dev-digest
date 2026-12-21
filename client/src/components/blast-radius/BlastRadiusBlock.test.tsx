import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import blastMessages from "../../../messages/en/blast.json";
import type { BlastRadius } from "@devdigest/shared";

// Mock useBlastRadius at module boundary — tests assert on rendered UI, not on the hook internals.
vi.mock("../../lib/hooks/blast", () => ({
  useBlastRadius: vi.fn(),
}));

// BlastRadiusGraph uses dynamic import of mermaid — mock it to avoid SSR/import errors.
vi.mock("./BlastRadiusGraph", () => ({
  BlastRadiusGraph: ({ ariaLabel }: { ariaLabel: string }) => (
    <div aria-label={ariaLabel}>graph-placeholder</div>
  ),
}));

import { useBlastRadius } from "../../lib/hooks/blast";
import { BlastRadiusBlock } from "./BlastRadiusBlock";

afterEach(cleanup);

const FIXTURE: BlastRadius = {
  changed_symbols: [
    { name: "processPayment", file: "src/billing.ts", kind: "function" },
    { name: "refund", file: "src/billing.ts", kind: "function" },
  ],
  downstream: [
    {
      symbol: "processPayment",
      callers: [
        { name: "checkout", file: "src/checkout.ts", line: 42 },
        { name: "retryPayment", file: "src/retry.ts", line: 7 },
      ],
      endpoints_affected: ["/api/checkout"],
      crons_affected: ["billing-nightly"],
    },
  ],
  summary: "2 symbols · 2 callers · 1 endpoints · 1 crons",
};

function renderBlock(prId = "pr-1") {
  return render(
    <NextIntlClientProvider locale="en" messages={{ blast: blastMessages }}>
      <BlastRadiusBlock prId={prId} repoFullName="acme/monorepo" headSha="abc123" />
    </NextIntlClientProvider>,
  );
}

describe("BlastRadiusBlock", () => {
  it("stats bar counts match fixture data", () => {
    vi.mocked(useBlastRadius).mockReturnValue({
      data: FIXTURE,
      isLoading: false,
    } as ReturnType<typeof useBlastRadius>);

    renderBlock();

    // All four stat label keys appear (from blast.json)
    expect(screen.getByText("symbols")).toBeInTheDocument();
    expect(screen.getByText("callers")).toBeInTheDocument();
    expect(screen.getByText("endpoints")).toBeInTheDocument();
    expect(screen.getByText("cron/jobs")).toBeInTheDocument();
    // Two strong elements carry "2" (symbols=2, callers=2)
    const twos = screen.getAllByText("2");
    expect(twos.length).toBeGreaterThanOrEqual(2);
  });

  it("degraded banner renders when degraded: true with reason text", () => {
    vi.mocked(useBlastRadius).mockReturnValue({
      data: { ...FIXTURE, degraded: true, degraded_reason: "Index was stale" },
      isLoading: false,
    } as ReturnType<typeof useBlastRadius>);

    renderBlock();

    expect(screen.getByRole("alert")).toBeInTheDocument();
    expect(screen.getByRole("alert")).toHaveTextContent("Index was stale");
  });

  it("a caller link renders with correct href from githubBlobUrl", () => {
    vi.mocked(useBlastRadius).mockReturnValue({
      data: FIXTURE,
      isLoading: false,
    } as ReturnType<typeof useBlastRadius>);

    renderBlock();

    const link = screen.getByRole("link", { name: /src\/checkout\.ts:42/i });
    expect(link).toHaveAttribute(
      "href",
      "https://github.com/acme/monorepo/blob/abc123/src/checkout.ts#L42",
    );
  });

  it("toggle button click switches active view label", async () => {
    vi.mocked(useBlastRadius).mockReturnValue({
      data: FIXTURE,
      isLoading: false,
    } as ReturnType<typeof useBlastRadius>);

    renderBlock();

    // Initially "tree" view is active — the downstream entry is visible
    expect(screen.getByText(/processPayment/)).toBeInTheDocument();

    // Click "graph" button
    fireEvent.click(screen.getByRole("button", { name: /graph/i }));

    // After switching, graph placeholder is rendered (the lazy component is mocked)
    expect(screen.getByRole("button", { name: /graph/i })).toBeInTheDocument();
    // The graph placeholder is now in the DOM (React.Suspense with mocked BlastRadiusGraph)
    expect(await screen.findByText("graph-placeholder")).toBeInTheDocument();
  });
});
