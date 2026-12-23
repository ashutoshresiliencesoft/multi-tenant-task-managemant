import { Router } from 'express';
import type { Response } from 'express';
import { and, eq } from 'drizzle-orm';
import { z } from 'zod';
import { db } from '../db/index.js';
import { users } from '../db/schema/users.js';
import { hashPassword } from '../lib/password.js';
import { requireUser, requireRole } from '../middleware/auth.js';
import type { AuthRequest } from '../middleware/auth.js';

export const usersRouter = Router();

usersRouter.use(requireUser);

const publicUserColumns = {
    id: users.id,
    organizationId: users.organizationId,
    name: users.name,
    email: users.email,
    role: users.role,
    status: users.status,
    createdAt: users.createdAt,
    updatedAt: users.updatedAt,
};

const createUserSchema = z.object({
    name: z.string().min(1).max(255),
    email: z.string().email().max(255),
    password: z.string().min(6),
    role: z.enum(['ORG_ADMIN', 'MANAGER', 'MEMBER']).optional(),
    organizationId: z.number().int().positive().optional(),
});

const updateUserSchema = z.object({
    name: z.string().min(1).max(255).optional(),
    role: z.enum(['MANAGER', 'MEMBER']).optional(),
    status: z.enum(['ACTIVE', 'INACTIVE']).optional(),
});

// List users in an organization (Platform Admin passes ?organizationId=<id>; Org Admin/Manager uses own org)
usersRouter.get(
    '/',
    requireRole('PLATFORM_ADMIN', 'ORG_ADMIN', 'MANAGER'),
    async (req: AuthRequest, res: Response) => {
        const isPlatformAdmin = req.user!.role === 'PLATFORM_ADMIN';
        const orgIdQuery = req.query['organizationId'];
        const orgId = isPlatformAdmin
            ? typeof orgIdQuery === 'string' && Number.isInteger(Number(orgIdQuery))
                ? Number(orgIdQuery)
                : null
            : req.user!.organizationId;

        if (!orgId || orgId <= 0) {
            res.status(400).json({
                error: isPlatformAdmin
                    ? 'organizationId query parameter is required'
                    : 'Missing organization context',
            });
            return;
        }

        const roleQuery = req.query['role'];
        const conditions = [eq(users.organizationId, orgId)];

        if (roleQuery === 'MANAGER' || roleQuery === 'MEMBER' || roleQuery === 'ORG_ADMIN') {
            conditions.push(eq(users.role, roleQuery));
        }

        const list = await db
            .select(publicUserColumns)
            .from(users)
            .where(and(...conditions));

        res.json({ users: list });
    },
);

// Create a user (Org Admin in own org, or Platform Admin in any org)
usersRouter.post(
    '/',
    requireRole('ORG_ADMIN', 'PLATFORM_ADMIN'),
    async (req: AuthRequest, res: Response) => {
        const parsed = createUserSchema.safeParse(req.body);
        if (!parsed.success) {
            res.status(400).json({ error: parsed.error.flatten() });
            return;
        }

        const isPlatformAdmin = req.user!.role === 'PLATFORM_ADMIN';
        const targetOrgId = isPlatformAdmin
            ? parsed.data.organizationId
            : req.user!.organizationId;

        if (!targetOrgId) {
            res.status(400).json({ error: 'organizationId is required' });
            return;
        }

        // Org Admins can only assign MANAGER or MEMBER
        const role = parsed.data.role ?? 'MEMBER';
        if (!isPlatformAdmin && role === 'ORG_ADMIN') {
            res.status(403).json({ error: 'Org Admin can only assign MANAGER or MEMBER' });
            return;
        }

        const normalizedEmail = parsed.data.email.trim().toLowerCase();

        const [existingEmail] = await db
            .select({ id: users.id })
            .from(users)
            .where(eq(users.email, normalizedEmail))
            .limit(1);

        if (existingEmail) {
            res.status(409).json({ error: 'Email is already registered' });
            return;
        }

        const [created] = await db
            .insert(users)
            .values({
                organizationId: targetOrgId,
                name: parsed.data.name,
                email: normalizedEmail,
                password: hashPassword(parsed.data.password),
                role,
                status: 'ACTIVE',
            })
            .returning(publicUserColumns);

        res.status(201).json({ user: created });
    },
);

// Org Admin: edit user name, role, or deactivate/activate user in own org
usersRouter.patch(
    '/:id',
    requireRole('ORG_ADMIN'),
    async (req: AuthRequest, res: Response) => {
        const id = Number(req.params['id']);
        const orgId = req.user!.organizationId;
        if (!Number.isInteger(id) || !orgId) {
            res.status(400).json({ error: 'Invalid user id' });
            return;
        }

        const parsed = updateUserSchema.safeParse(req.body);
        if (!parsed.success) {
            res.status(400).json({ error: parsed.error.flatten() });
            return;
        }

        const updates: {
            name?: string;
            role?: 'MANAGER' | 'MEMBER';
            status?: 'ACTIVE' | 'INACTIVE';
            updatedAt: Date;
        } = { updatedAt: new Date() };

        if (parsed.data.name !== undefined) {
            updates.name = parsed.data.name;
        }
        if (parsed.data.role !== undefined) {
            updates.role = parsed.data.role;
        }
        if (parsed.data.status !== undefined) {
            updates.status = parsed.data.status;
        }

        const [updated] = await db
            .update(users)
            .set(updates)
            .where(and(eq(users.id, id), eq(users.organizationId, orgId)))
            .returning(publicUserColumns);

        if (!updated) {
            res.status(404).json({ error: 'User not found' });
            return;
        }

        res.json({ user: updated });
    },
);
