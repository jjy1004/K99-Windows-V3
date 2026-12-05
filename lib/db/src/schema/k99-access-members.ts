import { pgTable, text, integer, boolean, timestamp } from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";

// 소프트웨어 이용자 전용. 세탁 고객·접수 SQLite와 관계·동기화하지 않는다.
export const accessMembers = pgTable("k99_access_members", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  phone: text("phone").notNull().unique(),
  storeName: text("store_name").notNull().default(""),
  role: text("role").notNull(),
  passwordHash: text("password_hash"),
  recoveryPinHash: text("recovery_pin_hash"),
  recoveryPinSetAt: timestamp("recovery_pin_set_at", { withTimezone: true }),
  recoveryPinFailedAttempts: integer("recovery_pin_failed_attempts").notNull().default(0),
  recoveryPinLockedUntil: timestamp("recovery_pin_locked_until", { withTimezone: true }),
  blocked: boolean("blocked").notNull().default(false),
  failedAttempts: integer("failed_attempts").notNull().default(0),
  lockedAt: timestamp("locked_at", { withTimezone: true }),
  unlockedAt: timestamp("unlocked_at", { withTimezone: true }),
  approvalUntil: timestamp("approval_until", { withTimezone: true }),
  trialStartedAt: timestamp("trial_started_at", { withTimezone: true }),
  trialUntil: timestamp("trial_until", { withTimezone: true }),
  lastLoginAt: timestamp("last_login_at", { withTimezone: true }),
  consentedAt: timestamp("consented_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});
export const insertAccessMemberSchema = createInsertSchema(accessMembers);
export type AccessMemberRecord = typeof accessMembers.$inferSelect;
