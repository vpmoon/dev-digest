import { describe, it, expect, vi, afterEach, beforeEach } from "vitest";
import { render, screen, cleanup, fireEvent } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { Agent } from "@devdigest/shared";
import type { ContextDoc, AgentContextLink } from "../../../../../lib/hooks/project-context";

// --- Mock data ---
const DOCS: ContextDoc[] = Array.from({ length: 7 }, (_, i) => ({
  id: `doc-${i + 1}`,
  path: `specs/doc${i + 1}.md`,
  name: `doc${i + 1}`,
  folder: "specs",
  size: 1000,
  category: "spec" as const,
  isManual: false,
  createdAt: new Date().toISOString(),
}));

const ATTACHED_LINKS: AgentContextLink[] = [
  {
    id: "doc-1",
    path: "specs/doc1.md",
    name: "doc1",
    folder: "specs",
    category: "spec",
    order: 0,
    enabled: true,
    charCount: 1200,
  },
  {
    id: "doc-2",
    path: "specs/doc2.md",
    name: "doc2",
    folder: "specs",
    category: "spec",
    order: 1,
    enabled: true,
    charCount: 800,
  },
];

const mockAttachMutate = vi.fn();
const mockDetachMutate = vi.fn();
const mockReorderMutate = vi.fn();

vi.mock("../../../../../lib/hooks/project-context", () => ({
  useContextDocs: () => ({ data: DOCS, isLoading: false }),
  useAgentContext: () => ({ data: ATTACHED_LINKS, isLoading: false }),
  useAttachContextDoc: () => ({ mutate: mockAttachMutate, isPending: false }),
  useDetachContextDoc: () => ({ mutate: mockDetachMutate, isPending: false }),
  useReorderAgentContext: () => ({ mutate: mockReorderMutate, isPending: false }),
}));

vi.mock("../../../../../lib/toast", () => ({
  useToast: () => ({ toast: vi.fn(), success: vi.fn(), error: vi.fn(), info: vi.fn() }),
}));

vi.mock("../../../../../components/ContextDocPreviewModal/ContextDocPreviewModal", () => ({
  ContextDocPreviewModal: ({ name, onClose }: { name: string; onClose: () => void }) => (
    <div role="dialog" aria-label={name}>
      <button onClick={onClose}>Close</button>
    </div>
  ),
}));

afterEach(cleanup);
beforeEach(() => {
  mockAttachMutate.mockReset();
  mockDetachMutate.mockReset();
  mockReorderMutate.mockReset();
});

const AGENT: Agent = {
  id: "ag1",
  name: "Test Agent",
  description: "desc",
  provider: "openai",
  model: "gpt-4.1",
  system_prompt: "You review PRs.",
  output_schema: null,
  strategy: "single-pass",
  ci_fail_on: "critical",
  repo_intel: false,
  enabled: true,
  version: 1,
};

function renderWithQuery(ui: React.ReactElement) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(<QueryClientProvider client={qc}>{ui}</QueryClientProvider>);
}

const { AgentContextTab } = await import("./AgentContextTab");

describe("AgentContextTab", () => {
  it("shows header '2 of 7 attached' (AC-7)", () => {
    renderWithQuery(<AgentContextTab agent={AGENT} />);
    expect(screen.getByText(/2 of 7 attached/i)).toBeInTheDocument();
  });

  it("renders drag handle, checkbox, filename, folder tag, preview button in each row (AC-8)", () => {
    renderWithQuery(<AgentContextTab agent={AGENT} />);

    // Check first doc row has all required elements
    // Drag handle (button with aria-label "Reorder doc1")
    expect(screen.getByRole("button", { name: /reorder doc1/i })).toBeInTheDocument();

    // Checkbox
    const checkboxes = screen.getAllByRole("checkbox");
    expect(checkboxes.length).toBeGreaterThan(0);

    // Filename
    expect(screen.getByText("doc1")).toBeInTheDocument();

    // Folder tag
    const folderTags = screen.getAllByText("specs");
    expect(folderTags.length).toBeGreaterThan(0);

    // Preview button
    expect(screen.getByRole("button", { name: /preview doc1/i })).toBeInTheDocument();
  });

  it("calls POST (attach) when unchecked checkbox is checked (AC-9)", () => {
    renderWithQuery(<AgentContextTab agent={AGENT} />);

    // doc3 is unattached — find its checkbox
    const checkbox = screen.getByRole("checkbox", { name: /attach doc3/i });
    expect(checkbox).not.toBeChecked();

    fireEvent.click(checkbox);
    expect(mockAttachMutate).toHaveBeenCalledOnce();
    expect(mockAttachMutate.mock.calls[0]![0]).toMatchObject({ doc_id: "doc-3" });
  });

  it("calls DELETE (detach) when checked checkbox is unchecked (AC-10)", () => {
    renderWithQuery(<AgentContextTab agent={AGENT} />);

    // doc1 is attached — find its checkbox
    const checkbox = screen.getByRole("checkbox", { name: /detach doc1/i });
    expect(checkbox).toBeChecked();

    fireEvent.click(checkbox);
    expect(mockDetachMutate).toHaveBeenCalledOnce();
    expect(mockDetachMutate.mock.calls[0]![0]).toBe("doc-1");
  });

  it("renders footer note text (AC-13)", () => {
    renderWithQuery(<AgentContextTab agent={AGENT} />);
    expect(screen.getByText(/token estimate is approximate/i)).toBeInTheDocument();
  });

  it("renders subtitle text (AC-14)", () => {
    renderWithQuery(<AgentContextTab agent={AGENT} />);
    expect(screen.getByText(/order matters/i)).toBeInTheDocument();
  });
});
