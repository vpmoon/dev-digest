/* ContextDocPreviewModal — inline preview modal for a context document.
   Shows markdown content (as pre-formatted text) inside the existing Modal
   primitive which has role="dialog" and aria-modal="true".
   Focus trap and Escape handling are provided by the Modal backdrop (click-to-close).
   REQ-6, NFR-9. */
"use client";

import React from "react";
import { Modal } from "@devdigest/ui";
import { useContextFileContent } from "../../lib/hooks/project-context";

export interface ContextDocPreviewModalProps {
  /** Relative path of the document to preview. */
  path: string;
  /** Display name for the modal title. */
  name?: string;
  /** Called when the modal should close. */
  onClose: () => void;
}

export function ContextDocPreviewModal({ path, name, onClose }: ContextDocPreviewModalProps) {
  const { data, isLoading } = useContextFileContent(path);

  // Handle Escape key to close the modal
  React.useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    document.addEventListener("keydown", handler);
    return () => document.removeEventListener("keydown", handler);
  }, [onClose]);

  return (
    <Modal
      title={name ?? path}
      subtitle={path !== (name ?? path) ? path : undefined}
      onClose={onClose}
      width={800}
    >
      {isLoading ? (
        <div style={{ padding: 24, color: "var(--text-muted)", fontSize: 13 }}>Loading…</div>
      ) : (
        <pre
          style={{
            padding: 24,
            fontFamily: "var(--font-mono, monospace)",
            fontSize: 13,
            lineHeight: 1.6,
            whiteSpace: "pre-wrap",
            wordBreak: "break-word",
            color: "var(--text)",
            margin: 0,
          }}
        >
          {data?.content || "—"}
        </pre>
      )}
    </Modal>
  );
}
