import { integer, pgEnum, pgTable, serial, timestamp, varchar } from "drizzle-orm/pg-core";
import { organizations } from "./organizations.js";

export const userRoleEnum = pgEnum("user_role", ["PLATFORM_ADMIN", "ORG_ADMIN", "MANAGER", "MEMBER"])
export const userStatusEnum = pgEnum("user_status", ["ACTIVE", "INACTIVE"])

export const users = pgTable("users", {
    id: serial("id").primaryKey(),
    organizationId: integer("organization_id").references(() => organizations.id, { onDelete: "cascade" }),
    name: varchar("name", { length: 255 }).notNull(),
    email: varchar("email").notNull().unique(),
    password: varchar("password").notNull(),
    role: userRoleEnum("role").default("MEMBER"),
    status: userStatusEnum("status").default("ACTIVE"),
    createdAt: timestamp("created_at").defaultNow().notNull(),
    updatedAt: timestamp("updated_at").defaultNow().notNull()
})