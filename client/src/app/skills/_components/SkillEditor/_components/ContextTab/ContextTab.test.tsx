import { describe, it, expect, vi, afterEach, beforeEach } from "vitest";
import { render, screen, cleanup, fireEvent } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { Skill } from "@devdigest/shared";
import type { ContextDoc, SkillContextLink } from "../../../../../../lib/hooks/project-context";

// --- Mock data ---
const DOCS: ContextDoc[] = [
  {
    id: "doc-1",
    path: "specs/public-api.md",
    name: "public-api",
    folder: "specs",
    size: 1000,
    category: "spec" as const,
    isManual: false,
    createdAt: new Date().toISOString(),
  },
  {
    id: "doc-2",
    path: "specs/auth.md",
    name: "auth",
    folder: "specs",
    size: 500,
    category: "spec" as const,
    isManual: false,
    createdAt: new Date().toISOString(),
  },
];

const ATTACHED_LINK: SkillContextLink = {
  id: "doc-1",
  path: "specs/public-api.md",
  name: "public-api",
  folder: "specs",
  category: "spec",
  order: 0,
  enabled: true,
  charCount: 1200,
};

const mockAttachMutate = vi.fn();
const mockDetachMutate = vi.fn();
const mockReorderMutate = vi.fn();

vi.mock("../../../../../../lib/hooks/project-context", () => ({
  useContextDocs: () => ({ data: DOCS, isLoading: false }),
  useSkillContext: () => ({ data: [ATTACHED_LINK], isLoading: false }),
  useAttachSkillContextDoc: () => ({ mutate: mockAttachMutate, isPending: false }),
  useDetachSkillContextDoc: () => ({ mutate: mockDetachMutate, isPending: false }),
  useReorderSkillContext: () => ({ mutate: mockReorderMutate, isPending: false }),
}));

vi.mock("../../../../../../lib/toast", () => ({
  useToast: () => ({ toast: vi.fn(), success: vi.fn(), error: vi.fn(), info: vi.fn() }),
}));

vi.mock("../../../../../../components/ContextDocPreviewModal/ContextDocPreviewModal", () => ({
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

const SKILL: Skill = {
  id: "sk1",
  name: "Test Skill",
  description: "desc",
  type: "rubric",
  source: "manual",
  body: "Some rubric body.",
  enabled: true,
  version: 1,
  evidence_files: null,
};

function renderWithQuery(ui: React.ReactElement) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(<QueryClientProvider client={qc}>{ui}</QueryClientProvider>);
}

const { ContextTab } = await import("./ContextTab");

describe("ContextTab (SkillContextTab)", () => {
  it("shows header '1 attached' (AC-15)", () => {
    renderWithQuery(<ContextTab skill={SKILL} />);
    expect(screen.getByText(/1 attached/i)).toBeInTheDocument();
  });

  it("renders drag handle element in row (AC-16)", () => {
    renderWithQuery(<ContextTab skill={SKILL} />);
    expect(screen.getByRole("button", { name: /reorder public-api/i })).toBeInTheDocument();
  });

  it("renders subtitle text (AC-18)", () => {
    renderWithQuery(<ContextTab skill={SKILL} />);
    expect(screen.getByText(/any agent using this skill inherits these documents/i)).toBeInTheDocument();
  });

  it("renders SERIALIZES AS block with attached doc path (AC-19)", () => {
    renderWithQuery(<ContextTab skill={SKILL} />);

    // The SERIALIZES AS block should contain the markdown injection format
    expect(screen.getByText(/## Project specifications/)).toBeInTheDocument();
    expect(screen.getByText(/- specs\/public-api\.md/)).toBeInTheDocument();
  });
});
