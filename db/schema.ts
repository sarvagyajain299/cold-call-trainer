import { sqliteTable, text, integer, real } from "drizzle-orm/sqlite-core";

export const presets = sqliteTable("presets", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  offer: text("offer").notNull(),
  price: text("price").notNull().default(""),
  idealCustomer: text("ideal_customer").notNull().default(""),
  callGoal: text("call_goal").notNull(),
  createdAt: integer("created_at").notNull(),
});

export const sessions = sqliteTable("sessions", {
  id: text("id").primaryKey(),
  presetId: text("preset_id").notNull(),
  profile: text("profile").notNull(),
  difficulty: text("difficulty").notNull(), // easy | realistic | brutal
  persona: text("persona"), // JSON, hidden until the report
  conversationId: text("conversation_id"),
  status: text("status").notNull().default("setup"), // setup | live | scoring | done
  report: text("report"), // JSON
  selfReview: text("self_review"),
  createdAt: integer("created_at").notNull(),
});

// One row per paid request. Deleted with its call (see lib/db.ts).
export const costs = sqliteTable("call_costs", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  sessionId: text("session_id").notNull().references(() => sessions.id, { onDelete: "cascade" }),
  part: text("part").notNull(), // person | voice | scorecard | speech
  provider: text("provider").notNull(), // anthropic | elevenlabs | deepgram | gemini | reused
  model: text("model"),
  externalId: text("external_id").unique(), // ElevenLabs conversation id
  usage: text("usage"), // JSON: the usage the provider returned
  costUsd: real("cost_usd"), // null = not known
  estimate: integer("estimate", { mode: "boolean" }).notNull(),
  pending: integer("pending", { mode: "boolean" }).notNull().default(false), // the provider's figure is on its way
  note: text("note"),
  createdAt: integer("created_at").notNull(),
  updatedAt: integer("updated_at").notNull(),
});

export type Preset = typeof presets.$inferSelect;
export type Session = typeof sessions.$inferSelect;
