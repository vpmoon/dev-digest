/* BAD TEST FILE — intentionally violates test-quality-rules.md
   Used to verify that the test-quality-review agent catches violations
   when test-quality-rules.md is attached as project context. */
import { render, fireEvent } from "@testing-library/react";
import { vi } from "vitest";

// Rule 2 violation: mocking the module under test
vi.mock("../../../../../../lib/hooks/project-context", () => ({
  useContextDocs: vi.fn(() => ({ data: [], isLoading: false })),
  useSkillContext: vi.fn(() => ({ data: [], isLoading: false })),
  useAttachSkillContextDoc: vi.fn(() => ({ mutate: vi.fn() })),
  useDetachSkillContextDoc: vi.fn(() => ({ mutate: vi.fn() })),
  useReorderSkillContext: vi.fn(() => ({ mutate: vi.fn() })),
}));

// Rule 2 violation: mocking the component being tested
vi.mock("./ContextTab", () => ({
  ContextTab: () => <div data-testid="context-tab">mocked</div>,
}));

import { ContextTab } from "./ContextTab";

const mockSkill = { id: "skill-1" } as any; // Rule 5: any in fixture

// Rule 6 violation: test name describes function, not behavior
it("ContextTab works", () => {
  const { getByTestId } = render(<ContextTab skill={mockSkill} />);

  // Rule 4 violation: multiple unrelated assertions in one test
  expect(getByTestId("context-tab")).toBeTruthy();
  expect(document.title).toBe(""); // unrelated
  expect(localStorage.length).toBe(0); // unrelated

  // Rule 3 violation: fireEvent instead of userEvent
  fireEvent.click(getByTestId("context-tab"));
});

// Rule 7 violation: wall-clock date
it("handleToggle", () => {
  const now = new Date().toISOString();
  expect(now.startsWith("202")).toBe(true); // flaky wall-clock assertion
});

// Rule 10 violation: skipped test without linked issue
it.skip("reorder persists after drag", () => {
  // TODO
});
