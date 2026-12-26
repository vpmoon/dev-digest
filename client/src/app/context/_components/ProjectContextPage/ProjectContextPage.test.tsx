import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ContextDoc } from "../../../../lib/hooks/project-context";

// --- Mock hooks ---
const mockRefetch = vi.fn();
const mockUseContextDocs = vi.fn();
vi.mock("../../../../lib/hooks/project-context", () => ({
  useContextDocs: () => mockUseContextDocs(),
  useContextIndexStatus: () => ({ data: null }),
  useContextFileContent: () => ({ data: { content: "# Hello\nSome content." }, isLoading: false }),
  useContextFileUsage: () => ({ data: { agent_count: 2 } }),
  useUpdateContextFile: () => ({ mutate: vi.fn(), isPending: false }),
  useAddContextFile: () => ({ mutate: vi.fn(), isPending: false }),
}));

vi.mock("../../../../lib/toast", () => ({
  useToast: () => ({ toast: vi.fn(), success: vi.fn(), error: vi.fn(), info: vi.fn() }),
}));

afterEach(cleanup);

const DOCS: ContextDoc[] = [
  {
    id: "d1",
    path: ".devdigest/specs/api.md",
    name: "api",
    folder: ".devdigest/specs",
    size: 1024,
    category: "spec",
    isManual: false,
    createdAt: new Date().toISOString(),
  },
  {
    id: "d2",
    path: ".devdigest/specs/auth.md",
    name: "auth",
    folder: ".devdigest/specs",
    size: 512,
    category: "spec",
    isManual: false,
    createdAt: new Date().toISOString(),
  },
  {
    id: "d3",
    path: "docs/architecture.md",
    name: "architecture",
    folder: "docs",
    size: 2048,
    category: "docs",
    isManual: true,
    createdAt: new Date().toISOString(),
  },
];

function renderWithQuery(ui: React.ReactElement) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(<QueryClientProvider client={qc}>{ui}</QueryClientProvider>);
}

const { ProjectContextPage } = await import("./ProjectContextPage");

describe("ProjectContextPage", () => {
  it("renders folder group headings and file rows (AC-1)", () => {
    mockUseContextDocs.mockReturnValue({ data: DOCS, isLoading: false, isError: false, refetch: mockRefetch });

    renderWithQuery(<ProjectContextPage />);

    // Folder group headings
    expect(screen.getByText(".devdigest/specs")).toBeInTheDocument();
    expect(screen.getByText("docs")).toBeInTheDocument();

    // File rows
    expect(screen.getByText("api")).toBeInTheDocument();
    expect(screen.getByText("auth")).toBeInTheDocument();
    expect(screen.getByText("architecture")).toBeInTheDocument();
  });

  it("triggers refetch when refresh button is clicked (AC-2)", () => {
    mockUseContextDocs.mockReturnValue({ data: DOCS, isLoading: false, isError: false, refetch: mockRefetch });
    renderWithQuery(<ProjectContextPage />);

    const refreshBtn = screen.getByRole("button", { name: /refresh/i });
    fireEvent.click(refreshBtn);
    expect(mockRefetch).toHaveBeenCalledOnce();
  });

  it("renders preview tab content when file row is clicked (AC-3)", () => {
    mockUseContextDocs.mockReturnValue({ data: DOCS, isLoading: false, isError: false, refetch: mockRefetch });
    renderWithQuery(<ProjectContextPage />);

    // Click first file row (api.md)
    fireEvent.click(screen.getByText("api"));

    // Preview tab should be active by default and show content
    expect(screen.getByText(/# Hello/)).toBeInTheDocument();
  });

  it("shows edit tab with textarea when Edit tab is clicked (AC-3 edit)", () => {
    mockUseContextDocs.mockReturnValue({ data: DOCS, isLoading: false, isError: false, refetch: mockRefetch });
    renderWithQuery(<ProjectContextPage />);

    // Select a file first
    fireEvent.click(screen.getByText("api"));

    // Click the edit tab
    fireEvent.click(screen.getByRole("tab", { name: /edit/i }));

    // Textarea with file content should appear
    expect(screen.getByRole("textbox", { name: /file content/i })).toBeInTheDocument();
  });

  it("shows empty state when no files exist", () => {
    mockUseContextDocs.mockReturnValue({ data: [], isLoading: false, isError: false, refetch: mockRefetch });
    renderWithQuery(<ProjectContextPage />);

    expect(screen.getByText(/no spec files yet/i)).toBeInTheDocument();
  });
});
