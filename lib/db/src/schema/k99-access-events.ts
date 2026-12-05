import { pgTable, text, timestamp, index } from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";

export const accessEvents = pgTable("k99_access_events", {
  id: text("id").primaryKey(),
  userId: text("user_id"),
  name: text("name").notNull(),
  phone: text("phone").notNull(),
  storeName: text("store_name").notNull().default(""),
  role: text("role").notNull(),
  kind: text("kind").notNull(),
  at: timestamp("at", { withTimezone: true }).notNull(),
  detail: text("detail").notNull().default(""),
}, table => [index("k99_access_events_time").on(table.at), index("k99_access_events_user_time").on(table.userId, table.at)]);
export const insertAccessEventSchema = createInsertSchema(accessEvents);
export type AccessEventRecord = typeof accessEvents.$inferSelect;
