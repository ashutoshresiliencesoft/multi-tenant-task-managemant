import { integer, pgTable, serial, timestamp, unique } from "drizzle-orm/pg-core";
import { teams } from "./teams.js";
import { users } from "./users.js";

export const teamMembers = pgTable("team_members", {
    id: serial("id").primaryKey(),
    teamId: integer("team_id").notNull().references(() => teams.id, {
        onDelete: "cascade"
    }),
    userId: integer("user_id").notNull().references(() => users.id, {
        onDelete: "cascade"
    }),
    createdAt: timestamp("created_at").defaultNow().notNull()
}, (table) => [
    unique().on(table.teamId, table.userId)
]
);