CREATE TABLE "agent_context" (
	"agent_id" uuid NOT NULL,
	"context_doc_id" uuid NOT NULL,
	"order" integer DEFAULT 0 NOT NULL,
	CONSTRAINT "agent_context_agent_id_context_doc_id_pk" PRIMARY KEY("agent_id","context_doc_id"),
	CONSTRAINT "agent_context_order_check" CHECK ("agent_context"."order" >= 0 AND "agent_context"."order" < 20)
);
--> statement-breakpoint
CREATE TABLE "context_docs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"workspace_id" uuid NOT NULL,
	"path" text NOT NULL,
	"name" text NOT NULL,
	"folder" text DEFAULT '' NOT NULL,
	"size" integer DEFAULT 0 NOT NULL,
	"category" text DEFAULT 'spec' NOT NULL,
	"is_manual" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "skill_context" (
	"skill_id" uuid NOT NULL,
	"context_doc_id" uuid NOT NULL,
	"order" integer DEFAULT 0 NOT NULL,
	CONSTRAINT "skill_context_skill_id_context_doc_id_pk" PRIMARY KEY("skill_id","context_doc_id"),
	CONSTRAINT "skill_context_order_check" CHECK ("skill_context"."order" >= 0 AND "skill_context"."order" < 20)
);
--> statement-breakpoint
ALTER TABLE "pr_intent" ALTER COLUMN "in_scope_paths" DROP DEFAULT;--> statement-breakpoint
ALTER TABLE "pr_intent" ALTER COLUMN "out_of_scope_paths" DROP DEFAULT;--> statement-breakpoint
ALTER TABLE "pr_intent" ALTER COLUMN "change_type" DROP DEFAULT;--> statement-breakpoint
ALTER TABLE "pr_intent" ALTER COLUMN "acceptance_criteria" DROP DEFAULT;--> statement-breakpoint
ALTER TABLE "pr_intent" ALTER COLUMN "confidence" DROP DEFAULT;--> statement-breakpoint
ALTER TABLE "pr_intent" ALTER COLUMN "confidence_reasoning" DROP DEFAULT;--> statement-breakpoint
ALTER TABLE "pr_intent" ALTER COLUMN "sparse" DROP DEFAULT;--> statement-breakpoint
ALTER TABLE "pr_intent" ALTER COLUMN "model" DROP DEFAULT;--> statement-breakpoint
ALTER TABLE "pr_intent" ALTER COLUMN "tokens_in" DROP DEFAULT;--> statement-breakpoint
ALTER TABLE "pr_intent" ALTER COLUMN "tokens_out" DROP DEFAULT;--> statement-breakpoint
ALTER TABLE "pr_intent" ALTER COLUMN "cost_usd" DROP DEFAULT;--> statement-breakpoint
ALTER TABLE "pr_intent" ALTER COLUMN "extracted_at" DROP DEFAULT;--> statement-breakpoint
ALTER TABLE "agent_context" ADD CONSTRAINT "agent_context_agent_id_agents_id_fk" FOREIGN KEY ("agent_id") REFERENCES "public"."agents"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "agent_context" ADD CONSTRAINT "agent_context_context_doc_id_context_docs_id_fk" FOREIGN KEY ("context_doc_id") REFERENCES "public"."context_docs"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "context_docs" ADD CONSTRAINT "context_docs_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "skill_context" ADD CONSTRAINT "skill_context_skill_id_skills_id_fk" FOREIGN KEY ("skill_id") REFERENCES "public"."skills"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "skill_context" ADD CONSTRAINT "skill_context_context_doc_id_context_docs_id_fk" FOREIGN KEY ("context_doc_id") REFERENCES "public"."context_docs"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "agent_context_agent_idx" ON "agent_context" USING btree ("agent_id");--> statement-breakpoint
CREATE INDEX "context_docs_ws_idx" ON "context_docs" USING btree ("workspace_id");--> statement-breakpoint
CREATE INDEX "context_docs_ws_path_idx" ON "context_docs" USING btree ("workspace_id","path");--> statement-breakpoint
CREATE INDEX "skill_context_skill_idx" ON "skill_context" USING btree ("skill_id");