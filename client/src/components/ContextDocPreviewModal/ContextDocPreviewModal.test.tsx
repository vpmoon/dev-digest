import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

vi.mock("../../lib/hooks/project-context", () => ({
  useContextFileContent: (path: string | null | undefined) => ({
    data: path ? { content: "# API spec\nSome markdown content." } : undefined,
    isLoading: false,
  }),
}));

afterEach(cleanup);

function renderWithQuery(ui: React.ReactElement) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(<QueryClientProvider client={qc}>{ui}</QueryClientProvider>);
}

const { ContextDocPreviewModal } = await import("./ContextDocPreviewModal");

describe("ContextDocPreviewModal", () => {
  it("renders with role=dialog and accessible name (AC-6)", () => {
    const onClose = vi.fn();
    renderWithQuery(
      <ContextDocPreviewModal path="specs/api.md" name="api" onClose={onClose} />,
    );

    // Modal has role="dialog" (provided by the Modal primitive)
    expect(screen.getByRole("dialog")).toBeInTheDocument();

    // Accessible name: modal title matches the name prop
    expect(screen.getByText("api")).toBeInTheDocument();
  });

  it("renders markdown content (AC-6)", () => {
    renderWithQuery(
      <ContextDocPreviewModal path="specs/api.md" name="api" onClose={vi.fn()} />,
    );

    expect(screen.getByText(/# API spec/)).toBeInTheDocument();
    expect(screen.getByText(/Some markdown content/)).toBeInTheDocument();
  });

  it("calls onClose when Escape key is pressed (NFR-9)", () => {
    const onClose = vi.fn();
    renderWithQuery(
      <ContextDocPreviewModal path="specs/api.md" onClose={onClose} />,
    );

    fireEvent.keyDown(document, { key: "Escape" });
    expect(onClose).toHaveBeenCalledOnce();
  });

  it("calls onClose when close button is clicked", () => {
    const onClose = vi.fn();
    renderWithQuery(
      <ContextDocPreviewModal path="specs/api.md" name="api" onClose={onClose} />,
    );

    // Modal renders a close button via IconBtn icon="X" label="Close"
    const closeBtn = screen.getByRole("button", { name: /close/i });
    fireEvent.click(closeBtn);
    expect(onClose).toHaveBeenCalledOnce();
  });
});
