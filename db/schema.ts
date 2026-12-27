import {integer,sqliteTable,text} from "drizzle-orm/sqlite-core";

// A revision points to an immutable snapshot in R2; concurrent saves from two
// devices contend for the same revision and never replace the other snapshot.
export const snapshots=sqliteTable("snapshots",{
  rev: integer("rev").primaryKey(),
  object: text("object").notNull(),
  time: text("time").notNull(),
});

// Keep planning and per-run receipts independent of the stock journal.
export const plans = sqliteTable("atelier_plans", {
  id: text("id").primaryKey(),
  pos: integer("pos").notNull(),
  changed: integer("changed").notNull(),
  data: text("data").notNull(),
});
export const analyses = sqliteTable("atelier_runs", {
  id: text("id").primaryKey(),
  item: text("item").notNull(),
  kind: text("kind").notNull(),
  state: text("state").notNull(),
  stamp: integer("stamp").notNull(),
  updated: integer("updated").notNull(),
  payload: text("payload").notNull(),
  lease: text("lease"),
  result: text("result"),
  usage: text("usage")
});
export const relay = sqliteTable("atelier_relay",{
  id: text("id").primaryKey(),
  seen: integer("seen").notNull(),
  info: text("info").notNull()
});
