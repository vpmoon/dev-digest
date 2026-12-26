/* ReviewFocusBlock — full-width card listing review-focus items (S8b).
   Renders null when items is empty. */
"use client";

import React from "react";
import type { ReviewFocusItem } from "@devdigest/shared";

const styles = {
  card: {
    border: "1px solid var(--border)",
    borderRadius: 10,
    background: "var(--bg-elevated)",
    padding: 18,
    display: "flex",
    flexDirection: "column",
    gap: 12,
  } satisfies React.CSSProperties,

  header: {
    display: "flex",
    alignItems: "center",
    gap: 8,
  } satisfies React.CSSProperties,

  headerLabel: {
    fontSize: 12,
    fontWeight: 700,
    letterSpacing: "0.08em",
    color: "var(--text-muted)",
    textTransform: "uppercase" as const,
  } satisfies React.CSSProperties,

  badge: {
    display: "inline-flex",
    alignItems: "center",
    justifyContent: "center",
    minWidth: 20,
    height: 20,
    padding: "0 6px",
    fontSize: 11,
    fontWeight: 700,
    background: "var(--accent, #6366f1)",
    color: "var(--accent-fg, #fff)",
    borderRadius: 10,
  } satisfies React.CSSProperties,

  list: {
    listStyle: "disc",
    margin: 0,
    paddingLeft: 18,
    display: "flex",
    flexDirection: "column",
    gap: 4,
  } satisfies React.CSSProperties,

  link: {
    fontSize: 13,
    color: "var(--accent, #6366f1)",
    textDecoration: "none",
  } satisfies React.CSSProperties,

  linkFile: {
    color: "var(--accent, #6366f1)",
  } satisfies React.CSSProperties,

  linkReason: {
    color: "var(--text-muted, #9ca3af)",
  } satisfies React.CSSProperties,
};

interface ReviewFocusBlockProps {
  items: ReviewFocusItem[];
}

export function ReviewFocusBlock({ items }: ReviewFocusBlockProps) {
  if (items.length === 0) return null;

  return (
    <div style={styles.card} role="region" aria-label="Review Focus">
      <div style={styles.header}>
        <span style={styles.headerLabel}>REVIEW FOCUS — READ THESE FIRST</span>
        <span style={styles.badge} aria-label={`${items.length} items`}>
          {items.length}
        </span>
      </div>
      <ul style={styles.list}>
        {items.map((item, i) => (
          <li key={i}>
            <a
              href={`?tab=diff&file=${encodeURIComponent(item.file)}`}
              style={styles.link}
            >
              <span style={styles.linkFile}>{item.file}:{item.line}</span>
              <span style={styles.linkReason}> — {item.reason}</span>
            </a>
          </li>
        ))}
      </ul>
    </div>
  );
}
