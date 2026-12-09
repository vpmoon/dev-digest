import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, waitFor } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import blastMessages from "../../../messages/en/blast.json";
import type { BlastRadius } from "@devdigest/shared";

// Mock mermaid — dynamic import inside useEffect will resolve this mock
vi.mock("mermaid", () => ({
  default: {
    initialize: vi.fn(),
    render: vi.fn().mockResolvedValue({ svg: "<svg>graph-svg</svg>" }),
  },
}));

import { BlastRadiusGraph } from "./BlastRadiusGraph";
import mermaid from "mermaid";

afterEach(cleanup);

const FIXTURE_WITH_DOWNSTREAM: BlastRadius = {
  changed_symbols: [{ name: "processPayment", file: "src/billing.ts", kind: "function" }],
  downstream: [
    {
      symbol: "processPayment",
      callers: [{ name: "checkout", file: "src/checkout.ts", line: 42 }],
      endpoints_affected: ["/api/checkout"],
      crons_affected: [],
    },
  ],
  summary: "1 symbols · 1 callers · 1 endpoints · 0 crons",
};

const FIXTURE_EMPTY: BlastRadius = {
  changed_symbols: [],
  downstream: [],
  summary: "0 symbols · 0 callers · 0 endpoints · 0 crons",
};

function renderGraph(data: BlastRadius, ariaLabel = "Blast radius graph") {
  return render(
    <NextIntlClientProvider locale="en" messages={{ blast: blastMessages }}>
      <BlastRadiusGraph data={data} ariaLabel={ariaLabel} />
    </NextIntlClientProvider>,
  );
}

describe("BlastRadiusGraph", () => {
  it("renders with aria-label prop", () => {
    renderGraph(FIXTURE_WITH_DOWNSTREAM, "My blast radius");
    // The container div carries the aria-label
    expect(document.querySelector("[aria-label='My blast radius']")).toBeInTheDocument();
  });

  it("renders blast.graph.empty text when downstream is empty", () => {
    renderGraph(FIXTURE_EMPTY);
    expect(screen.getByText("No downstream callers to graph.")).toBeInTheDocument();
  });

  it("calls mermaid.render with a string containing 'graph LR'", async () => {
    renderGraph(FIXTURE_WITH_DOWNSTREAM);
    await waitFor(() => {
      expect(vi.mocked(mermaid.render)).toHaveBeenCalled();
      // eslint-disable-next-line @typescript-eslint/no-non-null-assertion
      const callArg = vi.mocked(mermaid.render).mock.calls[0]![1];
      expect(callArg).toContain("graph LR");
    });
  });

  it("does not throw when data.downstream has entries", async () => {
    expect(() => renderGraph(FIXTURE_WITH_DOWNSTREAM)).not.toThrow();
    // Allow async mermaid render to settle without error
    await waitFor(() => {
      expect(vi.mocked(mermaid.render)).toHaveBeenCalled();
    });
  });
});
