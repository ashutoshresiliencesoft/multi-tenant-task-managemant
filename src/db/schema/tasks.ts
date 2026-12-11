import { integer, pgEnum, pgTable, serial, text, timestamp, varchar } from "drizzle-orm/pg-core";
import { organizations } from "./organizations.js";
import { teams } from "./teams.js";
import { users } from "./users.js";

export const taskStatusEnum = pgEnum("task_status", [
    "todo", "progress", "completed"
])

export const tasks = pgTable("tasks", {
    id: serial("id").primaryKey(),

    organizationId: integer("organization_id").notNull().references(() => organizations.id, {
        onDelete: "cascade"
    }),

    teamId: integer("team_id").notNull().references(() => teams.id, {
        onDelete: "cascade"
    }),

    title: varchar("title", { length: 255 }).notNull(),
    description: text("description"),

    createdBy: integer("created_by").notNull().references(() => users.id),
    assignedTo: integer("assigned_to").references(() => users.id, {
        onDelete: "set null"
    }),

    status: taskStatusEnum("status").notNull().default("todo"),

    dueDate: timestamp("due_date"),

    createdAt: timestamp("created_at").defaultNow().notNull(),

    updatedAt: timestamp("updated_at").defaultNow().notNull()

})