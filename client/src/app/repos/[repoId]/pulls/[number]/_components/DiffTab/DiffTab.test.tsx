/* DiffTab scroll-to-file tests (S10, REQ-9) */
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, cleanup } from "@testing-library/react";

// ---- Mock next/navigation ----
const mockGetParam = vi.fn<(key: string) => string | null>(() => null);

vi.mock("next/navigation", () => ({
  useSearchParams: () => ({ get: mockGetParam }),
  useRouter: () => ({ replace: vi.fn() }),
  usePathname: () => "/",
  useParams: () => ({}),
}));

// ---- Mock next-intl ----
vi.mock("next-intl", () => ({
  useTranslations: () => (key: string) => key,
}));

// ---- Mock hooks ----
vi.mock("@/lib/hooks/reviews", () => ({
  usePrComments: () => ({ data: [] }),
  useCreatePrComment: () => ({ isPending: false, mutateAsync: vi.fn() }),
  usePrSmartDiff: () => ({ data: null }),
  usePrReviews: () => ({ data: [] }),
}));

import { DiffTab } from "./DiffTab";

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

const FILES = [
  { path: "src/foo.ts", additions: 2, deletions: 1, patch: "@@ -1 +1,2 @@\n+foo", status: "modified" as const },
  { path: "src/bar.ts", additions: 0, deletions: 1, patch: "@@ -1 +1 @@\n-bar", status: "modified" as const },
];

describe("DiffTab scroll-to-file (S10)", () => {
  it("calls scrollIntoView on the matching [data-file-path] element when ?file= is present", () => {
    const scrollIntoViewMock = vi.fn();
    // The DOM element that will match the data-file-path selector
    // We simulate it by creating a real element and spying on scrollIntoView
    document.querySelectorAll = vi.fn().mockImplementation((selector: string) => {
      if (selector.includes("src/foo.ts")) {
        const el = document.createElement("div");
        el.scrollIntoView = scrollIntoViewMock;
        return el;
      }
      return null;
    });
    // Override querySelector
    const origQuerySelector = document.querySelector.bind(document);
    document.querySelector = vi.fn().mockImplementation((selector: string) => {
      if (selector.includes("src\\/foo\\.ts") || selector.includes("src/foo.ts")) {
        const el = document.createElement("div");
        el.scrollIntoView = scrollIntoViewMock;
        return el;
      }
      return origQuerySelector(selector);
    });

    mockGetParam.mockImplementation((key: string) => (key === "file" ? "src/foo.ts" : null));

    render(
      <DiffTab
        prId="pr-1"
        filesCount={2}
        files={FILES}
        canComment={false}
      />,
    );

    expect(scrollIntoViewMock).toHaveBeenCalledWith({ behavior: "smooth", block: "start" });

    // Restore
    document.querySelector = origQuerySelector;
  });

  it("does not throw when ?file=nonexistent.ts is set but element not found", () => {
    mockGetParam.mockImplementation((key: string) => (key === "file" ? "nonexistent.ts" : null));

    expect(() => {
      render(
        <DiffTab
          prId="pr-1"
          filesCount={2}
          files={FILES}
          canComment={false}
        />,
      );
    }).not.toThrow();
  });
});
