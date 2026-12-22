/* RiskAreasBlock RTL tests (S8, REQ-8) */
import { describe, it, expect, afterEach } from "vitest";
import { render, screen, cleanup } from "@testing-library/react";
import { RiskAreasBlock } from "./RiskAreasBlock";
import type { StrictRisk } from "@devdigest/shared";

afterEach(cleanup);

const RISKS: StrictRisk[] = [
  {
    kind: "security",
    title: "Hardcoded secret",
    explanation: "Live Stripe key committed in plaintext.",
    severity: "high",
    file_refs: ["src/config.ts"],
  },
  {
    kind: "blast_radius",
    title: "High blast-radius changes",
    explanation: "Many downstream callers affected.",
    severity: "medium",
    file_refs: ["src/api.ts", "src/core.ts"],
  },
];

describe("RiskAreasBlock", () => {
  it("renders risk area items", () => {
    render(<RiskAreasBlock riskAreas={RISKS} />);
    expect(screen.getByText(/Hardcoded secret/)).toBeInTheDocument();
    expect(screen.getByText(/High blast-radius changes/)).toBeInTheDocument();
  });

  it("shows explanations for each item", () => {
    render(<RiskAreasBlock riskAreas={RISKS} />);
    expect(screen.getByText(/Live Stripe key/)).toBeInTheDocument();
    expect(screen.getByText(/Many downstream callers/)).toBeInTheDocument();
  });

  it("renders nothing when riskAreas is empty", () => {
    const { container } = render(<RiskAreasBlock riskAreas={[]} />);
    expect(container.firstChild).toBeNull();
  });

  it("has accessible region label 'Risk Areas'", () => {
    render(<RiskAreasBlock riskAreas={RISKS} />);
    expect(screen.getByRole("region", { name: /risk areas/i })).toBeInTheDocument();
  });
});
