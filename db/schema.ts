import {integer,sqliteTable,text} from "drizzle-orm/sqlite-core";

// A revision points to an immutable snapshot in R2; concurrent saves from two
// devices contend for the same revision and never replace the other snapshot.
export const snapshots=sqliteTable("snapshots",{
  rev: integer("rev").primaryKey(),
  object: text("object").notNull(),
  time: text("time").notNull(),
});
