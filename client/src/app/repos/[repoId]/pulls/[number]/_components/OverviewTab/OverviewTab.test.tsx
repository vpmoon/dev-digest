import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import blastMessages from "../../../../../../../../messages/en/blast.json";

// ---- Module mocks ----
vi.mock("../../../../../../../lib/hooks/reviews", () => ({
  usePrIntent: () => ({ data: undefined, isLoading: false }),
  useRecomputeIntent: () => ({ mutate: vi.fn(), isPending: false }),
  usePrBrief: () => ({ data: null, isLoading: false }),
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

afterEach(cleanup);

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
});
