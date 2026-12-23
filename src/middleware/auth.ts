import type { NextFunction, Request, Response } from 'express';
import { eq } from 'drizzle-orm';
import { db } from '../db/index.js';
import { users } from '../db/schema/users.js';

export type UserRole = 'PLATFORM_ADMIN' | 'ORG_ADMIN' | 'MANAGER' | 'MEMBER';

export interface AuthUser {
    id: number;
    organizationId: number | null;
    role: UserRole;
}

export interface AuthRequest extends Request {
    user?: AuthUser;
}

// TEMPORARY (no login yet): the caller identifies itself with the `x-user-id` header.
// The user is loaded from the database, so roles and organization come from real data.
// Replace with real authentication before any non-development use.
export async function requireUser(req: AuthRequest, res: Response, next: NextFunction): Promise<void> {
    const rawId = req.headers['x-user-id'];
    const userId = typeof rawId === 'string' ? Number(rawId) : NaN;
    if (!Number.isInteger(userId) || userId <= 0) {
        res.status(401).json({ error: 'Missing or invalid x-user-id header' });
        return;
    }

    const [user] = await db
        .select({
            id: users.id,
            organizationId: users.organizationId,
            role: users.role,
            status: users.status,
        })
        .from(users)
        .where(eq(users.id, userId))
        .limit(1);

    if (!user || user.status !== 'ACTIVE') {
        res.status(401).json({ error: 'Unknown or inactive user' });
        return;
    }

    req.user = {
        id: user.id,
        organizationId: user.organizationId,
        role: (user.role ?? 'MEMBER') as UserRole,
    };
    next();
}

export function requireRole(...roles: UserRole[]) {
    return (req: AuthRequest, res: Response, next: NextFunction): void => {
        if (!req.user) {
            res.status(401).json({ error: 'Unauthorized' });
            return;
        }

        if (!roles.includes(req.user.role)) {
            res.status(403).json({ error: 'Forbidden' });
            return;
        }

        next();
    };
}
