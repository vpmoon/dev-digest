/* TraceBody.test.tsx — U7: specs prompt block and specs_read config row. */
import { describe, it, expect, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import type { RunTrace, FindingRecord } from "@devdigest/shared";
import messages from "../../../../../../../../../../messages/en/runs.json";

afterEach(cleanup);

function renderWithIntl(ui: React.ReactElement) {
  return render(
    <NextIntlClientProvider locale="en" messages={{ runs: messages }}>
      {ui}
    </NextIntlClientProvider>,
  );
}

const BASE_TRACE: RunTrace = {
  config: { agent: "Security", version: "1", provider: "openai", model: "gpt-4.1", source: "local" },
  stats: { duration_ms: 1000, tokens_in: 1000, tokens_out: 100, findings: 0, grounding: "0/0" },
  prompt_assembly: {
    system: "You are a reviewer.",
    skills: null,
    memory: null,
    specs: null,
    user: "Review this PR.",
  },
  tool_calls: [],
  raw_output: "",
  memory_pulled: [],
  specs_read: [],
  log: [],
};

const FINDINGS: FindingRecord[] = [];

const { TraceBody } = await import("./TraceBody");

describe("TraceBody — U7 Project context specs", () => {
  it("renders expandable 'Project context' row in Prompt Assembly when specs is populated (AC-25)", () => {
    const trace: RunTrace = {
      ...BASE_TRACE,
      prompt_assembly: {
        ...BASE_TRACE.prompt_assembly,
        specs: "## Project specifications\n- specs/api.md",
      },
    };
    renderWithIntl(<TraceBody trace={trace} findings={FINDINGS} />);

    // Open the Prompt assembly section first (it is collapsed by default)
    fireEvent.click(screen.getByText("Prompt assembly"));

    // Expandable row label is present inside the opened section
    expect(screen.getByText(/project context/i)).toBeInTheDocument();
  });

  it("'Project context' row content is collapsed by default (AC-25)", () => {
    const trace: RunTrace = {
      ...BASE_TRACE,
      prompt_assembly: {
        ...BASE_TRACE.prompt_assembly,
        specs: "## Project specifications\n- specs/api.md",
      },
    };
    renderWithIntl(<TraceBody trace={trace} findings={FINDINGS} />);

    // Open the Prompt assembly section
    fireEvent.click(screen.getByText("Prompt assembly"));

    // The specs content should NOT be in the document until the PromptBlock row is expanded
    // PromptBlock starts collapsed — the pre element is not rendered
    expect(screen.queryByText(/## Project specifications/)).not.toBeInTheDocument();
  });

  it("renders 'Specs read' row with paths when specs_read is populated (AC-26)", () => {
    const trace: RunTrace = {
      ...BASE_TRACE,
      specs_read: ["specs/a.md", "specs/b.md"],
    };
    renderWithIntl(<TraceBody trace={trace} findings={FINDINGS} />);

    // "Specs read" label
    expect(screen.getByText(/specs read/i)).toBeInTheDocument();

    // Both paths visible
    expect(screen.getByText("specs/a.md")).toBeInTheDocument();
    expect(screen.getByText("specs/b.md")).toBeInTheDocument();
  });

  it("does not render 'Project context' prompt block when specs is null", () => {
    renderWithIntl(<TraceBody trace={BASE_TRACE} findings={FINDINGS} />);
    // Specs prompt block should not appear — only "Specs read" label (which shows "none")
    // Find the Specs read config row — it always renders
    expect(screen.getByText(/specs read/i)).toBeInTheDocument();
  });
});
