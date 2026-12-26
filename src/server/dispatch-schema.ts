import {
  boolean,
  index,
  integer,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uuid,
} from "drizzle-orm/pg-core";

const instant = (name: string) => timestamp(name, { withTimezone: true });
const phases = ["dial", "create", "upload", "poll"] as const;
const states = [
  "queued",
  "leased",
  "sending",
  "submitted",
  "uncertain",
  "blocked",
  "rejected",
  "review",
  "finished",
] as const;

// One durable operation per approved request. Its ID is also the direct call
// or campaign ID. Never store a raw recipient, callback token or API key here.
export const dispatchJobs = pgTable(
  "dispatch_jobs",
  {
    id: uuid("id").primaryKey(),
    kind: text("kind", { enum: ["direct", "campaign"] }).notNull(),
    ownerId: text("owner_id").notNull(),
    surveyId: uuid("survey_id").notNull(),
    appId: text("app_id").notNull(),
    agentVersion: integer("agent_version").notNull(),
    binding: text("binding").notNull(),
    turnTools: boolean("turn_tools").notNull(),
    participationFieldId: text("participation_field_id"),
    approval: text("approval").notNull(),
    approvedAt: instant("approved_at").notNull(),
    expiresAt: instant("expires_at").notNull(),
    start: instant("starts_at").notNull(),
    end: instant("ends_at").notNull(),
    timezone: text("timezone", { enum: ["UTC", "Asia/Kolkata"] }).notNull(),
    budgetDay: text("budget_day").notNull(),
    recipients: integer("recipients").notNull(),
    phase: text("phase", { enum: phases }).notNull(),
    state: text("state", { enum: states }).notNull(),
    dueAt: instant("due_at").notNull(),
    leaseId: uuid("lease_id"),
    leaseUntil: instant("lease_until"),
    sentAt: instant("sent_at"),
    providerAttemptId: text("provider_attempt_id"),
    reason: text("reason"),
    importStatus: text("import_status"),
    rejectedRecords: integer("rejected_records"),
    updatedAt: instant("updated_at").notNull().defaultNow(),
  },
  (t) => [
    index("dispatch_eligible").on(t.state, t.dueAt),
    index("dispatch_lease").on(t.state, t.leaseUntil),
    index("dispatch_budget").on(t.budgetDay),
  ],
);

export const dispatchInvitations = pgTable(
  "dispatch_invitations",
  {
    runId: uuid("run_id").primaryKey(),
    jobId: uuid("job_id")
      .notNull()
      .references(() => dispatchJobs.id),
    phoneHash: text("phone_hash").notNull(),
    encryptedPhone: text("encrypted_phone"),
  },
  (t) => [
    index("dispatch_by_job").on(t.jobId),
    index("dispatch_by_phone").on(t.phoneHash, t.jobId),
  ],
);

export const dispatchSuppressions = pgTable(
  "dispatch_suppressions",
  {
    ownerId: text("owner_id").notNull(),
    phoneHash: text("phone_hash").notNull(),
    createdAt: instant("created_at").notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.ownerId, t.phoneHash] })],
);
