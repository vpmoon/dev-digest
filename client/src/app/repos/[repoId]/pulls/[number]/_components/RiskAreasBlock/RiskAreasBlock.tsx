/* RiskAreasBlock — standalone fallback for risk_areas when intent is absent (S8, REQ-8).
   Used when brief has risk_areas but no intent is present on the PR. */
"use client";

import React from "react";
import { Icon } from "@devdigest/ui";
import type { StrictRisk } from "@devdigest/shared";

const styles = {
  card: {
    border: "1px solid var(--border)",
    borderRadius: 10,
    background: "var(--bg-elevated)",
    padding: 18,
    display: "flex",
    flexDirection: "column",
    gap: 14,
  } satisfies React.CSSProperties,

  header: {
    display: "flex",
    alignItems: "center",
    gap: 10,
  } satisfies React.CSSProperties,

  headerLabel: {
    fontSize: 12,
    fontWeight: 700,
    letterSpacing: "0.08em",
    color: "var(--text-muted)",
    textTransform: "uppercase" as const,
    display: "flex",
    alignItems: "center",
    gap: 6,
  } satisfies React.CSSProperties,

  list: {
    listStyle: "none",
    margin: 0,
    padding: 0,
    display: "flex",
    flexDirection: "column",
    gap: 6,
  } satisfies React.CSSProperties,

  item: {
    fontSize: 13,
    color: "var(--text-secondary)",
    lineHeight: 1.5,
  } satisfies React.CSSProperties,
};

interface RiskAreasBlockProps {
  riskAreas: StrictRisk[];
}

export function RiskAreasBlock({ riskAreas }: RiskAreasBlockProps) {
  if (riskAreas.length === 0) return null;

  return (
    <div style={styles.card} role="region" aria-label="Risk Areas">
      <div style={styles.header}>
        <span style={styles.headerLabel}>
          <Icon.AlertTriangle size={13} />
          RISK AREAS
        </span>
      </div>

      <ul style={styles.list}>
        {riskAreas.map((risk) => (
          <li key={risk.title} style={styles.item}>
            <strong>{risk.title}</strong>
            {risk.explanation ? ` — ${risk.explanation}` : ""}
          </li>
        ))}
      </ul>
    </div>
  );
}
