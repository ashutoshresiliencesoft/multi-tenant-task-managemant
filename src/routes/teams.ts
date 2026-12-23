import { Router } from 'express';
import type { Response } from 'express';
import { and, eq, inArray } from 'drizzle-orm';
import { z } from 'zod';
import { db } from '../db/index.js';
import { teamMembers } from '../db/schema/team-member.js';
import { teams } from '../db/schema/teams.js';
import { users } from '../db/schema/users.js';
import { requireUser, requireRole } from '../middleware/auth.js';
import type { AuthRequest } from '../middleware/auth.js';

export const teamsRouter = Router();

teamsRouter.use(requireUser);

const createTeamSchema = z.object({
    name: z.string().min(1).max(255),
    description: z.string().nullable().optional(),
    managerId: z.number().int().positive().nullable().optional(),
});

const updateTeamSchema = z.object({
    name: z.string().min(1).max(255).optional(),
    description: z.string().nullable().optional(),
    managerId: z.number().int().positive().nullable().optional(),
});

const addMemberSchema = z.object({
    userId: z.number().int().positive(),
});

// List teams (Org Admin: all org teams; Manager: managed teams; Member: joined teams)
teamsRouter.get(
    '/',
    requireRole('ORG_ADMIN', 'MANAGER', 'MEMBER'),
    async (req: AuthRequest, res: Response) => {
        const authUser = req.user!;
        const orgId = authUser.organizationId;
        if (!orgId) {
            res.status(400).json({ error: 'Missing organization context' });
            return;
        }

        if (authUser.role === 'ORG_ADMIN') {
            const list = await db
                .select()
                .from(teams)
                .where(eq(teams.organizationId, orgId));
            res.json({ teams: list });
            return;
        }

        if (authUser.role === 'MANAGER') {
            const list = await db
                .select()
                .from(teams)
                .where(
                    and(
                        eq(teams.organizationId, orgId),
                        eq(teams.managerId, authUser.id),
                    ),
                );
            res.json({ teams: list });
            return;
        }

        // MEMBER: teams they belong to in this org
        const memberships = await db
            .select({ teamId: teamMembers.teamId })
            .from(teamMembers)
            .where(eq(teamMembers.userId, authUser.id));

        const teamIds = memberships.map((m) => m.teamId);
        if (teamIds.length === 0) {
            res.json({ teams: [] });
            return;
        }

        const list = await db
            .select()
            .from(teams)
            .where(and(eq(teams.organizationId, orgId), inArray(teams.id, teamIds)));

        res.json({ teams: list });
    },
);

// Org Admin: create a team
teamsRouter.post(
    '/',
    requireRole('ORG_ADMIN'),
    async (req: AuthRequest, res: Response) => {
        const orgId = req.user!.organizationId;
        if (!orgId) {
            res.status(400).json({ error: 'Missing organization context' });
            return;
        }

        const parsed = createTeamSchema.safeParse(req.body);
        if (!parsed.success) {
            res.status(400).json({ error: parsed.error.flatten() });
            return;
        }

        if (parsed.data.managerId) {
            const [manager] = await db
                .select({ id: users.id })
                .from(users)
                .where(
                    and(
                        eq(users.id, parsed.data.managerId),
                        eq(users.organizationId, orgId),
                    ),
                )
                .limit(1);

            if (!manager) {
                res.status(400).json({ error: 'Manager not found in this organization' });
                return;
            }
        }

        const [created] = await db
            .insert(teams)
            .values({
                organizationId: orgId,
                name: parsed.data.name,
                description: parsed.data.description ?? null,
                managerId: parsed.data.managerId ?? null,
            })
            .returning();

        res.status(201).json({ team: created });
    },
);

// Org Admin: edit team or assign manager
teamsRouter.patch(
    '/:id',
    requireRole('ORG_ADMIN'),
    async (req: AuthRequest, res: Response) => {
        const id = Number(req.params['id']);
        const orgId = req.user!.organizationId;
        if (!Number.isInteger(id) || !orgId) {
            res.status(400).json({ error: 'Invalid team id' });
            return;
        }

        const parsed = updateTeamSchema.safeParse(req.body);
        if (!parsed.success) {
            res.status(400).json({ error: parsed.error.flatten() });
            return;
        }

        if (parsed.data.managerId) {
            const [manager] = await db
                .select({ id: users.id })
                .from(users)
                .where(
                    and(
                        eq(users.id, parsed.data.managerId),
                        eq(users.organizationId, orgId),
                    ),
                )
                .limit(1);

            if (!manager) {
                res.status(400).json({ error: 'Manager not found in this organization' });
                return;
            }
        }

        const updates: {
            name?: string;
            description?: string | null;
            managerId?: number | null;
            updatedAt: Date;
        } = { updatedAt: new Date() };

        if (parsed.data.name !== undefined) {
            updates.name = parsed.data.name;
        }
        if (parsed.data.description !== undefined) {
            updates.description = parsed.data.description;
        }
        if (parsed.data.managerId !== undefined) {
            updates.managerId = parsed.data.managerId;
        }

        const [updated] = await db
            .update(teams)
            .set(updates)
            .where(and(eq(teams.id, id), eq(teams.organizationId, orgId)))
            .returning();

        if (!updated) {
            res.status(404).json({ error: 'Team not found' });
            return;
        }

        res.json({ team: updated });
    },
);

// Org Admin: delete team
teamsRouter.delete(
    '/:id',
    requireRole('ORG_ADMIN'),
    async (req: AuthRequest, res: Response) => {
        const id = Number(req.params['id']);
        const orgId = req.user!.organizationId;
        if (!Number.isInteger(id) || !orgId) {
            res.status(400).json({ error: 'Invalid team id' });
            return;
        }

        const [deleted] = await db
            .delete(teams)
            .where(and(eq(teams.id, id), eq(teams.organizationId, orgId)))
            .returning({ id: teams.id });

        if (!deleted) {
            res.status(404).json({ error: 'Team not found' });
            return;
        }

        res.json({ deleted: true, id: deleted.id });
    },
);

// List members of a team in the same organization
teamsRouter.get(
    '/:id/members',
    requireRole('ORG_ADMIN', 'MANAGER', 'MEMBER'),
    async (req: AuthRequest, res: Response) => {
        const teamId = Number(req.params['id']);
        const orgId = req.user!.organizationId;
        if (!Number.isInteger(teamId) || !orgId) {
            res.status(400).json({ error: 'Invalid team id' });
            return;
        }

        const [team] = await db
            .select({ id: teams.id })
            .from(teams)
            .where(and(eq(teams.id, teamId), eq(teams.organizationId, orgId)))
            .limit(1);

        if (!team) {
            res.status(404).json({ error: 'Team not found' });
            return;
        }

        const members = await db
            .select({
                id: users.id,
                organizationId: users.organizationId,
                name: users.name,
                email: users.email,
                role: users.role,
                status: users.status,
            })
            .from(teamMembers)
            .innerJoin(users, eq(teamMembers.userId, users.id))
            .where(
                and(
                    eq(teamMembers.teamId, teamId),
                    eq(users.organizationId, orgId),
                ),
            );

        res.json({ members });
    },
);

// Org Admin: add a user to a team
teamsRouter.post(
    '/:id/members',
    requireRole('ORG_ADMIN'),
    async (req: AuthRequest, res: Response) => {
        const teamId = Number(req.params['id']);
        const orgId = req.user!.organizationId;
        if (!Number.isInteger(teamId) || !orgId) {
            res.status(400).json({ error: 'Invalid team id' });
            return;
        }

        const parsed = addMemberSchema.safeParse(req.body);
        if (!parsed.success) {
            res.status(400).json({ error: parsed.error.flatten() });
            return;
        }

        const [[team], [member]] = await Promise.all([
            db
                .select({ id: teams.id })
                .from(teams)
                .where(and(eq(teams.id, teamId), eq(teams.organizationId, orgId)))
                .limit(1),
            db
                .select({ id: users.id })
                .from(users)
                .where(
                    and(
                        eq(users.id, parsed.data.userId),
                        eq(users.organizationId, orgId),
                    ),
                )
                .limit(1),
        ]);

        if (!team) {
            res.status(404).json({ error: 'Team not found' });
            return;
        }
        if (!member) {
            res.status(404).json({ error: 'User not found in this organization' });
            return;
        }

        const [added] = await db
            .insert(teamMembers)
            .values({ teamId, userId: parsed.data.userId })
            .onConflictDoNothing()
            .returning();

        res.status(201).json({ membership: added ?? { teamId, userId: parsed.data.userId } });
    },
);

// Org Admin: remove a user from a team
teamsRouter.delete(
    '/:id/members/:userId',
    requireRole('ORG_ADMIN'),
    async (req: AuthRequest, res: Response) => {
        const teamId = Number(req.params['id']);
        const userId = Number(req.params['userId']);
        const orgId = req.user!.organizationId;
        if (!Number.isInteger(teamId) || !Number.isInteger(userId) || !orgId) {
            res.status(400).json({ error: 'Invalid team or user id' });
            return;
        }

        const [team] = await db
            .select({ id: teams.id })
            .from(teams)
            .where(and(eq(teams.id, teamId), eq(teams.organizationId, orgId)))
            .limit(1);

        if (!team) {
            res.status(404).json({ error: 'Team not found' });
            return;
        }

        await db
            .delete(teamMembers)
            .where(and(eq(teamMembers.teamId, teamId), eq(teamMembers.userId, userId)));

        res.json({ removed: true, teamId, userId });
    },
);
