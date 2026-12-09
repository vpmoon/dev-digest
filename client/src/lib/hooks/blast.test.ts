import { describe, it, expect, vi, afterEach } from "vitest";
import { renderHook, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import React from "react";
import type { BlastRadius } from "@devdigest/shared";

vi.mock("../api", () => ({
  api: {
    get: vi.fn(),
  },
}));

import { useBlastRadius } from "./blast";
import { api } from "../api";

const BLAST_FIXTURE: BlastRadius = {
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

function makeWrapper() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  function Wrapper({ children }: { children: React.ReactNode }) {
    return React.createElement(QueryClientProvider, { client: qc }, children);
  }
  return Wrapper;
}

afterEach(() => {
  vi.clearAllMocks();
});

describe("useBlastRadius", () => {
  it("returns BlastRadius-shaped data on 200", async () => {
    vi.mocked(api.get).mockResolvedValueOnce(BLAST_FIXTURE);

    const { result } = renderHook(() => useBlastRadius("pr-123"), {
      wrapper: makeWrapper(),
    });

    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(result.current.data).toEqual(BLAST_FIXTURE);
    expect(vi.mocked(api.get)).toHaveBeenCalledWith("/pulls/pr-123/blast");
  });

  it("isError is true on non-2xx response", async () => {
    vi.mocked(api.get).mockRejectedValueOnce(new Error("404 Not Found"));

    const { result } = renderHook(() => useBlastRadius("pr-999"), {
      wrapper: makeWrapper(),
    });

    await waitFor(() => expect(result.current.isError).toBe(true));
  });

  it("hook is disabled when prId is null", () => {
    const { result } = renderHook(() => useBlastRadius(null), {
      wrapper: makeWrapper(),
    });

    // Disabled query: neither loading a fetch nor errored
    expect(result.current.isPending).toBe(true);
    expect(result.current.fetchStatus).toBe("idle");
    expect(vi.mocked(api.get)).not.toHaveBeenCalled();
  });
});
