/* BlastRadiusGraph — renders a mermaid graph LR of the blast-radius downstream data.
   mermaid is imported lazily inside useEffect to avoid SSR failures. */
"use client"; // needs useEffect for dynamic mermaid import and useRef for SVG container

import React from "react";
import { useTranslations } from "next-intl";
import type { BlastRadius } from "@devdigest/shared";

interface BlastRadiusGraphProps {
  data: BlastRadius;
  ariaLabel: string;
}

/** Sanitize a mermaid node id: strip or replace characters mermaid rejects. */
function sanitizeId(raw: string): string {
  return raw.replace(/[^a-zA-Z0-9_]/g, "_");
}

/** Build a mermaid `graph LR` definition from downstream data. */
function buildGraphDef(data: BlastRadius): string {
  const lines: string[] = ["graph LR"];
  for (const entry of data.downstream) {
    const symId = sanitizeId(entry.symbol);
    for (const caller of entry.callers) {
      const callerId = sanitizeId(caller.name);
      lines.push(`  ${symId}["${entry.symbol}"] --> ${callerId}["${caller.name}"]`);
    }
    for (const ep of entry.endpoints_affected) {
      // Pick the first caller to draw the endpoint edge, or use symbol directly
      const firstCaller = entry.callers[0];
      const sourceId = firstCaller != null ? sanitizeId(firstCaller.name) : symId;
      const epId = sanitizeId(ep);
      lines.push(`  ${sourceId} --> ${epId}["${ep}"]`);
    }
  }
  return lines.join("\n");
}

let seq = 0;

export function BlastRadiusGraph({ data, ariaLabel }: BlastRadiusGraphProps) {
  const t = useTranslations("blast");
  const containerRef = React.useRef<HTMLDivElement>(null);
  const [state, setState] = React.useState<"pending" | "ok" | "error">("pending");

  React.useEffect(() => {
    if (data.downstream.length === 0) return;

    let cancelled = false;
    const graphDef = buildGraphDef(data);

    (async () => {
      try {
        // Dynamic import — must NOT be a top-level import (SSR will fail)
        const mermaid = (await import("mermaid")).default;
        mermaid.initialize({ startOnLoad: false, theme: "dark", securityLevel: "strict" });

        const id = `blast-graph-${seq++}`;
        const { svg } = await mermaid.render(id, graphDef);

        if (cancelled) return;
        // The SVG is produced by the mermaid library, not raw user input.
        // This follows the same pattern as the existing MermaidDiagram component.
        if (containerRef.current) containerRef.current.innerHTML = svg;
        setState("ok");
      } catch {
        if (!cancelled) setState("error");
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [data]);

  if (data.downstream.length === 0) {
    return (
      <p style={{ fontSize: 13, color: "var(--text-muted)" }}>{t("graph.empty")}</p>
    );
  }

  return (
    <div
      ref={containerRef}
      aria-label={ariaLabel}
      style={{
        display: state === "ok" ? "flex" : "none",
        justifyContent: "center",
        background: "var(--bg-elevated)",
        border: "1px solid var(--border)",
        borderRadius: 8,
        padding: 12,
        overflowX: "auto",
      }}
    />
  );
}
