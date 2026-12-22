import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import blastMessages from "../../../../../../../../messages/en/blast.json";
import type { PrBriefRecord } from "@devdigest/shared";

// ---- Module mocks ----
const mockUsePrBrief = vi.fn<() => { data: PrBriefRecord | null; isLoading: boolean }>(
  () => ({ data: null, isLoading: false }),
);

vi.mock("../../../../../../../lib/hooks/reviews", () => ({
  usePrIntent: () => ({ data: undefined, isLoading: false }),
  useRecomputeIntent: () => ({ mutate: vi.fn(), isPending: false }),
  usePrBrief: (_prId: unknown) => mockUsePrBrief(),
  useGenerateBrief: () => ({ mutate: vi.fn(), isPending: false, isError: false, error: null }),
}));

vi.mock("../../../../../../../components/blast-radius/BlastRadiusBlock", () => ({
  BlastRadiusBlock: ({ prId }: { prId: string }) => (
    <div data-testid="blast-radius-block" data-pr-id={prId}>blast-block</div>
  ),
}));

vi.mock("../IntentCard", () => ({
  IntentCard: () => <div>intent-card</div>,
  IntentEmptyState: () => <div>intent-empty</div>,
}));

import { OverviewTab } from "./OverviewTab";

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

const BRIEF_WITH_FOCUS: PrBriefRecord = {
  pr_id: "pr-1",
  summary: "Some summary",
  risk_areas: [],
  review_focus: [
    { file: "src/config.ts", line: 11, reason: "Live Stripe key" },
    { file: "src/routes/auth.ts", line: 42, reason: "Missing rate limiting" },
  ],
  model: "google/gemini-2.5-flash",
  created_at: "2026-12-22T00:00:00.000Z",
};

function renderTab(overrides: Partial<Parameters<typeof OverviewTab>[0]> = {}) {
  const props = {
    prBody: null,
    prId: "pr-1",
    repoId: "repo-1",
    repoFullName: "acme/repo",
    headSha: "abc123",
    ...overrides,
  };
  return render(
    <NextIntlClientProvider locale="en" messages={{ blast: blastMessages }}>
      <OverviewTab {...props} />
    </NextIntlClientProvider>,
  );
}

describe("OverviewTab", () => {
  it("renders BlastRadiusBlock when prId, repoFullName, and headSha are provided", () => {
    renderTab();
    expect(screen.getByTestId("blast-radius-block")).toBeInTheDocument();
    expect(screen.getByTestId("blast-radius-block")).toHaveAttribute("data-pr-id", "pr-1");
  });

  it("does not render BlastRadiusBlock when prId is falsy (empty string)", () => {
    renderTab({ prId: "" });
    expect(screen.queryByTestId("blast-radius-block")).not.toBeInTheDocument();
  });

  it("does not render BlastRadiusBlock when repoFullName is empty", () => {
    renderTab({ repoFullName: "" });
    expect(screen.queryByTestId("blast-radius-block")).not.toBeInTheDocument();
  });

  it("renders PR body section when prBody is provided", () => {
    renderTab({ prBody: "This is the description." });
    expect(screen.getByText("This is the description.")).toBeInTheDocument();
  });

  it("renders ReviewFocusBlock when brief has focus items", () => {
    mockUsePrBrief.mockReturnValue({ data: BRIEF_WITH_FOCUS, isLoading: false });
    renderTab();
    expect(screen.getByRole("region", { name: /review focus/i })).toBeInTheDocument();
    expect(screen.getByText(/src\/config\.ts:11/)).toBeInTheDocument();
  });

  it("does not render ReviewFocusBlock when brief has no focus items", () => {
    mockUsePrBrief.mockReturnValue({
      data: { ...BRIEF_WITH_FOCUS, review_focus: [] },
      isLoading: false,
    });
    renderTab();
    expect(screen.queryByRole("region", { name: /review focus/i })).not.toBeInTheDocument();
  });

  it("does not render ReviewFocusBlock when brief is null", () => {
    mockUsePrBrief.mockReturnValue({ data: null, isLoading: false });
    renderTab();
    expect(screen.queryByRole("region", { name: /review focus/i })).not.toBeInTheDocument();
  });
});
