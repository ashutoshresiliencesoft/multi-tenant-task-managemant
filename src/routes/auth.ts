import { Router } from 'express';
import type { Request, Response } from 'express';
import { eq } from 'drizzle-orm';
import { z } from 'zod';
import { db } from '../db/index.js';
import { organizations } from '../db/schema/organizations.js';
import { users } from '../db/schema/users.js';
import {
    clearAuthCookie,
    setAuthCookie,
    signAccessToken,
    signRefreshToken,
    verifyRefreshToken,
} from '../lib/jwt.js';
import { hashPassword, verifyPassword } from '../lib/password.js';
import { requireUser } from '../middleware/auth.js';
import type { AuthRequest, UserRole } from '../middleware/auth.js';

export const authRouter = Router();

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

const loginSchema = z.object({
    email: z.string().trim().email().max(255),
    password: z.string().min(1).max(128),
});

const refreshSchema = z.object({
    refreshToken: z.string().min(1),
});

const changePasswordSchema = z.object({
    currentPassword: z.string().min(1).max(128),
    newPassword: z.string().min(6).max(128),
});

function issueSessionTokens(
    res: Response,
    subject: { id: number; role: UserRole; organizationId: number | null },
) {
    const access = signAccessToken({
        sub: subject.id,
        role: subject.role,
        organizationId: subject.organizationId,
    });
    const refresh = signRefreshToken({
        sub: subject.id,
        role: subject.role,
        organizationId: subject.organizationId,
    });

    setAuthCookie(res, access.token, access.expiresIn);

    return {
        accessToken: access.token,
        refreshToken: refresh.token,
        expiresIn: access.expiresIn,
        refreshExpiresIn: refresh.expiresIn,
    };
}

// Log in with email and password; returns accessToken + refreshToken (for SecureStore) and user/org (for AsyncStorage)
authRouter.post('/login', async (req: Request, res: Response) => {
    const parsed = loginSchema.safeParse(req.body);
    if (!parsed.success) {
        res.status(400).json({ error: parsed.error.flatten() });
        return;
    }

    const normalizedEmail = parsed.data.email.toLowerCase();

    const [user] = await db
        .select({
            id: users.id,
            organizationId: users.organizationId,
            name: users.name,
            email: users.email,
            password: users.password,
            role: users.role,
            status: users.status,
            createdAt: users.createdAt,
            updatedAt: users.updatedAt,
        })
        .from(users)
        .where(eq(users.email, normalizedEmail))
        .limit(1);

    if (!user || !verifyPassword(parsed.data.password, user.password)) {
        res.status(401).json({ error: 'Invalid email or password' });
        return;
    }

    if (user.status !== 'ACTIVE') {
        res.status(403).json({ error: 'User account is inactive' });
        return;
    }

    let organization = null;
    if (user.organizationId !== null) {
        const [org] = await db
            .select()
            .from(organizations)
            .where(eq(organizations.id, user.organizationId))
            .limit(1);

        if (!org || org.status !== 'ACTIVE') {
            res.status(403).json({ error: 'Organization is inactive' });
            return;
        }
        organization = org;
    }

    const role = (user.role ?? 'MEMBER') as UserRole;
    const tokens = issueSessionTokens(res, {
        id: user.id,
        role,
        organizationId: user.organizationId,
    });

    const { password: _password, ...publicUser } = user;

    res.json({
        ...tokens,
        user: publicUser,
        organization,
    });
});

// Exchange a valid refreshToken for a fresh accessToken + refreshToken pair
authRouter.post('/refresh', async (req: Request, res: Response) => {
    const parsed = refreshSchema.safeParse(req.body);
    if (!parsed.success) {
        res.status(400).json({ error: parsed.error.flatten() });
        return;
    }

    const payload = verifyRefreshToken(parsed.data.refreshToken);
    if (!payload) {
        res.status(401).json({ error: 'Invalid or expired refresh token' });
        return;
    }

    const [user] = await db
        .select(publicUserColumns)
        .from(users)
        .where(eq(users.id, payload.sub))
        .limit(1);

    if (!user || user.status !== 'ACTIVE') {
        res.status(401).json({ error: 'User account is unknown or inactive' });
        return;
    }

    let organization = null;
    if (user.organizationId !== null) {
        const [org] = await db
            .select()
            .from(organizations)
            .where(eq(organizations.id, user.organizationId))
            .limit(1);

        if (!org || org.status !== 'ACTIVE') {
            res.status(403).json({ error: 'Organization is inactive' });
            return;
        }
        organization = org;
    }

    const role = (user.role ?? 'MEMBER') as UserRole;
    const tokens = issueSessionTokens(res, {
        id: user.id,
        role,
        organizationId: user.organizationId,
    });

    res.json({
        ...tokens,
        user,
        organization,
    });
});

// Return current authenticated user and organization (session hydration)
authRouter.get('/me', requireUser, async (req: AuthRequest, res: Response) => {
    const authUser = req.user!;

    const [user] = await db
        .select(publicUserColumns)
        .from(users)
        .where(eq(users.id, authUser.id))
        .limit(1);

    if (!user) {
        res.status(404).json({ error: 'User not found' });
        return;
    }

    let organization = null;
    if (user.organizationId !== null) {
        const [org] = await db
            .select()
            .from(organizations)
            .where(eq(organizations.id, user.organizationId))
            .limit(1);
        organization = org ?? null;
    }

    res.json({ user, organization });
});

// Log out (clears cookie; mobile clients should also clear SecureStore and AsyncStorage)
authRouter.post('/logout', (_req: Request, res: Response) => {
    clearAuthCookie(res);
    res.json({ message: 'Logged out' });
});

// Change password for the currently authenticated user
authRouter.patch('/password', requireUser, async (req: AuthRequest, res: Response) => {
    const parsed = changePasswordSchema.safeParse(req.body);
    if (!parsed.success) {
        res.status(400).json({ error: parsed.error.flatten() });
        return;
    }

    const authUser = req.user!;

    const [existing] = await db
        .select({ id: users.id, password: users.password })
        .from(users)
        .where(eq(users.id, authUser.id))
        .limit(1);

    if (!existing || !verifyPassword(parsed.data.currentPassword, existing.password)) {
        res.status(400).json({ error: 'Current password is incorrect' });
        return;
    }

    await db
        .update(users)
        .set({
            password: hashPassword(parsed.data.newPassword),
            updatedAt: new Date(),
        })
        .where(eq(users.id, authUser.id));

    res.json({ message: 'Password updated' });
});
