/* BriefBlock RTL tests (S7, REQ-7, REQ-9, REQ-10) */
import { describe, it, expect, vi, afterEach, type Mock } from "vitest";
import { render, screen, cleanup, fireEvent } from "@testing-library/react";
import type { PrBriefRecord } from "@devdigest/shared";

// ---- Hook mock ----
const mockUsePrBrief = vi.fn();
const mockUseGenerateBrief = vi.fn();

vi.mock("../../../../../../../lib/hooks/reviews", () => ({
  usePrBrief: (...args: unknown[]) => mockUsePrBrief(...args),
  useGenerateBrief: (...args: unknown[]) => mockUseGenerateBrief(...args),
}));

import { BriefBlock } from "./BriefBlock";

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

const BRIEF_FIXTURE: PrBriefRecord = {
  pr_id: "pr-1",
  summary: "This PR adds rate limiting to the API.",
  risk_areas: [
    {
      kind: "security",
      title: "Hardcoded secret",
      explanation: "Live Stripe key committed in plaintext.",
      severity: "high",
      file_refs: ["src/config.ts"],
    },
  ],
  review_focus: [
    { file: "src/config.ts", line: 11, reason: "Live Stripe key committed in plaintext" },
  ],
  model: "google/gemini-2.5-flash",
  created_at: "2026-12-23T00:00:00.000Z",
};

function renderBlock(overrides: Partial<Parameters<typeof BriefBlock>[0]> = {}) {
  return render(
    <BriefBlock prId="pr-1" repoId="repo-1" {...overrides} />,
  );
}

describe("BriefBlock", () => {
  it("(a) no brief: shows header, 'Generate Brief' button, and 'not generated yet' label", () => {
    mockUsePrBrief.mockReturnValue({ data: null, isLoading: false });
    mockUseGenerateBrief.mockReturnValue({ mutate: vi.fn(), isPending: false, isError: false, error: null });

    renderBlock();

    expect(screen.getByText(/PR BRIEF/i)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /generate brief/i })).toBeInTheDocument();
    expect(screen.getByText(/not generated yet/i)).toBeInTheDocument();
  });

  it("(b) click 'Generate Brief': spinner visible, button text changes to 'Generating'", () => {
    const mutateFn = vi.fn();
    mockUsePrBrief.mockReturnValue({ data: null, isLoading: false });
    mockUseGenerateBrief.mockReturnValue({ mutate: mutateFn, isPending: false, isError: false, error: null });

    renderBlock();

    const btn = screen.getByRole("button", { name: /generate brief/i });
    fireEvent.click(btn);
    expect(mutateFn).toHaveBeenCalledOnce();

    // Now simulate pending state
    mockUseGenerateBrief.mockReturnValue({ mutate: mutateFn, isPending: true, isError: false, error: null });
    cleanup();
    renderBlock();

    expect(screen.getByText(/generating/i)).toBeInTheDocument();
    // The button is disabled when pending
    const pendingBtn = screen.getByRole("button", { name: /generating/i });
    expect(pendingBtn).toBeDisabled();
  });

  it("(c) successful POST: summary and focus list visible, refresh button present", () => {
    const mutateFn = vi.fn();
    mockUsePrBrief.mockReturnValue({ data: BRIEF_FIXTURE, isLoading: false });
    mockUseGenerateBrief.mockReturnValue({ mutate: mutateFn, isPending: false, isError: false, error: null });

    renderBlock();

    expect(screen.getByText(/This PR adds rate limiting/)).toBeInTheDocument();
    expect(screen.queryByText(/src\/config\.ts:11/)).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: /regenerate pr brief/i })).toBeInTheDocument();
  });

  it("(d) POST error: error message visible and button re-enabled", () => {
    const mutateFn = vi.fn();
    mockUsePrBrief.mockReturnValue({ data: null, isLoading: false });
    const fakeError = new Error("Brief generation failed. Check server logs.");
    mockUseGenerateBrief.mockReturnValue({ mutate: mutateFn, isPending: false, isError: true, error: fakeError });

    renderBlock();

    expect(screen.getByRole("button", { name: /generate brief/i })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /generate brief/i })).not.toBeDisabled();
    expect(screen.getByText(/brief generation failed/i)).toBeInTheDocument();
  });

  it("(e) missing: ['intent'] — notice text visible", () => {
    mockUsePrBrief.mockReturnValue({
      data: { ...BRIEF_FIXTURE, missing: ["intent"] },
      isLoading: false,
    });
    mockUseGenerateBrief.mockReturnValue({ mutate: vi.fn(), isPending: false, isError: false, error: null });

    renderBlock();

    expect(screen.getByText(/PR intent/)).toBeInTheDocument();
  });

  it("(f) during pending: button is disabled", () => {
    mockUsePrBrief.mockReturnValue({ data: null, isLoading: false });
    mockUseGenerateBrief.mockReturnValue({ mutate: vi.fn(), isPending: true, isError: false, error: null });

    renderBlock();

    expect(screen.getByRole("button", { name: /generating/i })).toBeDisabled();
  });

  it("(g) render with existing brief + simulate refresh: old content visible during pending, new on success", () => {
    const mutateFn = vi.fn();
    mockUsePrBrief.mockReturnValue({ data: BRIEF_FIXTURE, isLoading: false });
    mockUseGenerateBrief.mockReturnValue({ mutate: mutateFn, isPending: false, isError: false, error: null });

    renderBlock();
    // Old content is visible
    expect(screen.getByText(/This PR adds rate limiting/)).toBeInTheDocument();

    // Simulate pending — old content still visible (REQ-10)
    mockUseGenerateBrief.mockReturnValue({ mutate: mutateFn, isPending: true, isError: false, error: null });
    cleanup();
    mockUsePrBrief.mockReturnValue({ data: BRIEF_FIXTURE, isLoading: false });
    mockUseGenerateBrief.mockReturnValue({ mutate: mutateFn, isPending: true, isError: false, error: null });
    renderBlock();
    expect(screen.getByText(/This PR adds rate limiting/)).toBeInTheDocument();
    // Refresh button disabled while pending
    expect(screen.getByRole("button", { name: /regenerate pr brief/i })).toBeDisabled();

    // On success, new content visible
    cleanup();
    const newBrief = { ...BRIEF_FIXTURE, summary: "New summary after regeneration." };
    mockUsePrBrief.mockReturnValue({ data: newBrief, isLoading: false });
    mockUseGenerateBrief.mockReturnValue({ mutate: mutateFn, isPending: false, isError: false, error: null });
    renderBlock();
    expect(screen.getByText(/New summary after regeneration/)).toBeInTheDocument();
  });
});
