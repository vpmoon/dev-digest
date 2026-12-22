DROP INDEX "context_docs_ws_path_idx";--> statement-breakpoint
CREATE UNIQUE INDEX "context_docs_ws_path_uq" ON "context_docs" USING btree ("workspace_id","path");