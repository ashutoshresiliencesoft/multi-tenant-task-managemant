import { Router } from 'express';
import type { Response } from 'express';
import { and, eq, inArray } from 'drizzle-orm';
import { z } from 'zod';
import { db } from '../db/index.js';
import { tasks } from '../db/schema/tasks.js';
import { teams } from '../db/schema/teams.js';
import { users } from '../db/schema/users.js';
import { requireUser, requireRole } from '../middleware/auth.js';
import type { AuthRequest } from '../middleware/auth.js';

export const tasksRouter = Router();

tasksRouter.use(requireUser);

const createTaskSchema = z.object({
    teamId: z.number().int().positive(),
    title: z.string().min(1).max(255),
    description: z.string().nullable().optional(),
    assignedTo: z.number().int().positive().nullable().optional(),
    dueDate: z.string().datetime().nullable().optional(),
});

const updateTaskSchema = z.object({
    title: z.string().min(1).max(255).optional(),
    description: z.string().nullable().optional(),
    assignedTo: z.number().int().positive().nullable().optional(),
    status: z.enum(['todo', 'progress', 'completed']).optional(),
    dueDate: z.string().datetime().nullable().optional(),
});

const memberStatusSchema = z.object({
    status: z.enum(['todo', 'progress', 'completed']),
});

// List tasks in current organization
tasksRouter.get(
    '/',
    requireRole('ORG_ADMIN', 'MANAGER', 'MEMBER'),
    async (req: AuthRequest, res: Response) => {
        const authUser = req.user!;
        const orgId = authUser.organizationId;
        if (!orgId) {
            res.status(400).json({ error: 'Missing organization context' });
            return;
        }

        const conditions = [eq(tasks.organizationId, orgId)];

        const statusQuery = req.query['status'];
        if (
            statusQuery === 'todo' ||
            statusQuery === 'progress' ||
            statusQuery === 'completed'
        ) {
            conditions.push(eq(tasks.status, statusQuery));
        }

        const teamIdQuery = req.query['teamId'];
        if (typeof teamIdQuery === 'string' && Number.isInteger(Number(teamIdQuery))) {
            conditions.push(eq(tasks.teamId, Number(teamIdQuery)));
        }

        if (authUser.role === 'MEMBER') {
            conditions.push(eq(tasks.assignedTo, authUser.id));
        } else if (authUser.role === 'MANAGER') {
            const managedTeams = await db
                .select({ id: teams.id })
                .from(teams)
                .where(
                    and(
                        eq(teams.organizationId, orgId),
                        eq(teams.managerId, authUser.id),
                    ),
                );
            const managedTeamIds = managedTeams.map((t) => t.id);
            if (managedTeamIds.length === 0) {
                res.json({ tasks: [] });
                return;
            }
            conditions.push(inArray(tasks.teamId, managedTeamIds));
        }

        const list = await db
            .select()
            .from(tasks)
            .where(and(...conditions));

        res.json({ tasks: list });
    },
);

// Get task detail by id in current organization
tasksRouter.get(
    '/:id',
    requireRole('ORG_ADMIN', 'MANAGER', 'MEMBER'),
    async (req: AuthRequest, res: Response) => {
        const id = Number(req.params['id']);
        const orgId = req.user!.organizationId;
        if (!Number.isInteger(id) || !orgId) {
            res.status(400).json({ error: 'Invalid task id' });
            return;
        }

        const [task] = await db
            .select()
            .from(tasks)
            .where(and(eq(tasks.id, id), eq(tasks.organizationId, orgId)))
            .limit(1);

        if (!task) {
            res.status(404).json({ error: 'Task not found' });
            return;
        }

        if (req.user!.role === 'MEMBER' && task.assignedTo !== req.user!.id) {
            res.status(403).json({ error: 'Forbidden' });
            return;
        }

        res.json({ task });
    },
);

// Manager: create task in their organization
tasksRouter.post(
    '/',
    requireRole('MANAGER'),
    async (req: AuthRequest, res: Response) => {
        const authUser = req.user!;
        const orgId = authUser.organizationId;
        if (!orgId) {
            res.status(400).json({ error: 'Missing organization context' });
            return;
        }

        const parsed = createTaskSchema.safeParse(req.body);
        if (!parsed.success) {
            res.status(400).json({ error: parsed.error.flatten() });
            return;
        }

        // Verify team belongs to this org and is managed by this manager
        const [team] = await db
            .select({ id: teams.id })
            .from(teams)
            .where(
                and(
                    eq(teams.id, parsed.data.teamId),
                    eq(teams.organizationId, orgId),
                    eq(teams.managerId, authUser.id),
                ),
            )
            .limit(1);

        if (!team) {
            res.status(404).json({ error: 'Team not found or not managed by you' });
            return;
        }

        // Verify assignee belongs to same org if provided
        if (parsed.data.assignedTo) {
            const [assignee] = await db
                .select({ id: users.id })
                .from(users)
                .where(
                    and(
                        eq(users.id, parsed.data.assignedTo),
                        eq(users.organizationId, orgId),
                    ),
                )
                .limit(1);

            if (!assignee) {
                res.status(400).json({ error: 'Assignee not found in this organization' });
                return;
            }
        }

        const [created] = await db
            .insert(tasks)
            .values({
                organizationId: orgId,
                teamId: parsed.data.teamId,
                title: parsed.data.title,
                description: parsed.data.description ?? null,
                createdBy: authUser.id,
                assignedTo: parsed.data.assignedTo ?? null,
                status: 'todo',
                dueDate: parsed.data.dueDate ? new Date(parsed.data.dueDate) : null,
            })
            .returning();

        res.status(201).json({ task: created });
    },
);

// Manager or Member: update task
tasksRouter.patch(
    '/:id',
    requireRole('MANAGER', 'MEMBER'),
    async (req: AuthRequest, res: Response) => {
        const id = Number(req.params['id']);
        const authUser = req.user!;
        const orgId = authUser.organizationId;
        if (!Number.isInteger(id) || !orgId) {
            res.status(400).json({ error: 'Invalid task id' });
            return;
        }

        // Member can only update status on tasks assigned to them
        if (authUser.role === 'MEMBER') {
            const parsed = memberStatusSchema.safeParse(req.body);
            if (!parsed.success) {
                res.status(400).json({ error: parsed.error.flatten() });
                return;
            }

            const [updated] = await db
                .update(tasks)
                .set({ status: parsed.data.status, updatedAt: new Date() })
                .where(
                    and(
                        eq(tasks.id, id),
                        eq(tasks.organizationId, orgId),
                        eq(tasks.assignedTo, authUser.id),
                    ),
                )
                .returning();

            if (!updated) {
                res.status(404).json({ error: 'Task not found' });
                return;
            }

            res.json({ task: updated });
            return;
        }

        // Manager can update task details, status, and assignee
        const parsed = updateTaskSchema.safeParse(req.body);
        if (!parsed.success) {
            res.status(400).json({ error: parsed.error.flatten() });
            return;
        }

        if (parsed.data.assignedTo) {
            const [assignee] = await db
                .select({ id: users.id })
                .from(users)
                .where(
                    and(
                        eq(users.id, parsed.data.assignedTo),
                        eq(users.organizationId, orgId),
                    ),
                )
                .limit(1);

            if (!assignee) {
                res.status(400).json({ error: 'Assignee not found in this organization' });
                return;
            }
        }

        const updates: {
            title?: string;
            description?: string | null;
            assignedTo?: number | null;
            status?: 'todo' | 'progress' | 'completed';
            dueDate?: Date | null;
            updatedAt: Date;
        } = { updatedAt: new Date() };

        if (parsed.data.title !== undefined) {
            updates.title = parsed.data.title;
        }
        if (parsed.data.description !== undefined) {
            updates.description = parsed.data.description;
        }
        if (parsed.data.assignedTo !== undefined) {
            updates.assignedTo = parsed.data.assignedTo;
        }
        if (parsed.data.status !== undefined) {
            updates.status = parsed.data.status;
        }
        if (parsed.data.dueDate !== undefined) {
            updates.dueDate = parsed.data.dueDate ? new Date(parsed.data.dueDate) : null;
        }

        const [updated] = await db
            .update(tasks)
            .set(updates)
            .where(and(eq(tasks.id, id), eq(tasks.organizationId, orgId)))
            .returning();

        if (!updated) {
            res.status(404).json({ error: 'Task not found' });
            return;
        }

        res.json({ task: updated });
    },
);
