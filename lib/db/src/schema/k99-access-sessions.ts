import { pgTable, text, timestamp, index } from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { accessMembers } from "./k99-access-members";

export const accessSessions = pgTable("k99_access_sessions", {
  tokenHash: text("token_hash").primaryKey(),
  userId: text("user_id").notNull().references(() => accessMembers.id),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  adminHash: text("admin_hash"),
  adminUserId: text("admin_user_id").references(() => accessMembers.id),
  adminUntil: timestamp("admin_until", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, table => [index("k99_access_sessions_user").on(table.userId)]);
export const insertAccessSessionSchema = createInsertSchema(accessSessions);
export type AccessSessionRecord = typeof accessSessions.$inferSelect;
