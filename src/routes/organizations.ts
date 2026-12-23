import { Router } from 'express';
import type { Response } from 'express';
import { eq } from 'drizzle-orm';
import { z } from 'zod';
import { db } from '../db/index.js';
import { organizations } from '../db/schema/organizations.js';
import { tasks } from '../db/schema/tasks.js';
import { teams } from '../db/schema/teams.js';
import { users } from '../db/schema/users.js';
import { requireUser, requireRole } from '../middleware/auth.js';
import type { AuthRequest } from '../middleware/auth.js';

export const organizationsRouter = Router();

organizationsRouter.use(requireUser);

const createOrgSchema = z.object({
    name: z.string().min(1).max(255),
    email: z.string().email().max(255).nullable().optional(),
    status: z.enum(['ACTIVE', 'INACTIVE']).optional(),
});

const updateOrgSchema = z.object({
    name: z.string().min(1).max(255).optional(),
    email: z.string().email().max(255).nullable().optional(),
    status: z.enum(['ACTIVE', 'INACTIVE']).optional(),
});

// Platform Admin: list all organizations
organizationsRouter.get(
    '/',
    requireRole('PLATFORM_ADMIN'),
    async (_req: AuthRequest, res: Response) => {
        const list = await db.select().from(organizations);
        res.json({ organizations: list });
    },
);

// Platform Admin: create organization
organizationsRouter.post(
    '/',
    requireRole('PLATFORM_ADMIN'),
    async (req: AuthRequest, res: Response) => {
        const parsed = createOrgSchema.safeParse(req.body);
        if (!parsed.success) {
            res.status(400).json({ error: parsed.error.flatten() });
            return;
        }

        const [created] = await db
            .insert(organizations)
            .values({
                name: parsed.data.name,
                email: parsed.data.email ?? null,
                status: parsed.data.status ?? 'ACTIVE',
            })
            .returning();

        res.status(201).json({ organization: created });
    },
);

// Org users: view their own organization + dashboard summary
organizationsRouter.get(
    '/me',
    requireRole('ORG_ADMIN', 'MANAGER', 'MEMBER'),
    async (req: AuthRequest, res: Response) => {
        const orgId = req.user!.organizationId;
        if (!orgId) {
            res.status(400).json({ error: 'User does not belong to an organization' });
            return;
        }

        const [org] = await db
            .select()
            .from(organizations)
            .where(eq(organizations.id, orgId))
            .limit(1);

        if (!org) {
            res.status(404).json({ error: 'Organization not found' });
            return;
        }

        const [orgUsers, orgTeams, orgTasks] = await Promise.all([
            db.select({ id: users.id }).from(users).where(eq(users.organizationId, orgId)),
            db.select({ id: teams.id }).from(teams).where(eq(teams.organizationId, orgId)),
            db
                .select({ id: tasks.id, status: tasks.status })
                .from(tasks)
                .where(eq(tasks.organizationId, orgId)),
        ]);

        const activeTasks = orgTasks.filter((t) => t.status !== 'completed').length;

        res.json({
            organization: org,
            summary: {
                totalUsers: orgUsers.length,
                totalTeams: orgTeams.length,
                totalTasks: orgTasks.length,
                activeTasks,
            },
        });
    },
);

// Platform Admin or Org Admin (own org): view organization by id
organizationsRouter.get(
    '/:id',
    requireRole('PLATFORM_ADMIN', 'ORG_ADMIN'),
    async (req: AuthRequest, res: Response) => {
        const id = Number(req.params['id']);
        if (!Number.isInteger(id)) {
            res.status(400).json({ error: 'Invalid organization id' });
            return;
        }

        if (req.user!.role === 'ORG_ADMIN' && req.user!.organizationId !== id) {
            res.status(403).json({ error: 'Forbidden' });
            return;
        }

        const [org] = await db
            .select()
            .from(organizations)
            .where(eq(organizations.id, id))
            .limit(1);

        if (!org) {
            res.status(404).json({ error: 'Organization not found' });
            return;
        }

        res.json({ organization: org });
    },
);

// Platform Admin or Org Admin (own org): update organization details
organizationsRouter.patch(
    '/:id',
    requireRole('PLATFORM_ADMIN', 'ORG_ADMIN'),
    async (req: AuthRequest, res: Response) => {
        const id = Number(req.params['id']);
        if (!Number.isInteger(id)) {
            res.status(400).json({ error: 'Invalid organization id' });
            return;
        }

        if (req.user!.role === 'ORG_ADMIN' && req.user!.organizationId !== id) {
            res.status(403).json({ error: 'Forbidden' });
            return;
        }

        const parsed = updateOrgSchema.safeParse(req.body);
        if (!parsed.success) {
            res.status(400).json({ error: parsed.error.flatten() });
            return;
        }

        const updates: {
            name?: string;
            email?: string | null;
            status?: 'ACTIVE' | 'INACTIVE';
            updatedAt: Date;
        } = { updatedAt: new Date() };

        if (parsed.data.name !== undefined) {
            updates.name = parsed.data.name;
        }
        if (parsed.data.email !== undefined) {
            updates.email = parsed.data.email;
        }
        if (parsed.data.status !== undefined) {
            updates.status = parsed.data.status;
        }

        const [updated] = await db
            .update(organizations)
            .set(updates)
            .where(eq(organizations.id, id))
            .returning();

        if (!updated) {
            res.status(404).json({ error: 'Organization not found' });
            return;
        }

        res.json({ organization: updated });
    },
);
