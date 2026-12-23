import type { NextFunction, Request, Response } from 'express';
import { eq } from 'drizzle-orm';
import { db } from '../db/index.js';
import { organizations } from '../db/schema/organizations.js';
import { users } from '../db/schema/users.js';
import { AUTH_COOKIE_NAME, parseCookieHeader, verifyAccessToken } from '../lib/jwt.js';

export type UserRole = 'PLATFORM_ADMIN' | 'ORG_ADMIN' | 'MANAGER' | 'MEMBER';

export interface AuthUser {
    id: number;
    organizationId: number | null;
    role: UserRole;
    name: string;
    email: string;
}

export interface AuthRequest extends Request {
    user?: AuthUser;
}

function extractToken(req: Request): string | null {
    const authHeader = req.headers.authorization;
    if (typeof authHeader === 'string' && authHeader.startsWith('Bearer ')) {
        const token = authHeader.slice(7).trim();
        if (token) {
            return token;
        }
    }

    const cookies = parseCookieHeader(req.headers.cookie);
    const cookieToken = cookies[AUTH_COOKIE_NAME];
    if (cookieToken) {
        return cookieToken;
    }

    return null;
}

export async function requireUser(req: AuthRequest, res: Response, next: NextFunction): Promise<void> {
    const token = extractToken(req);
    if (!token) {
        res.status(401).json({ error: 'Authentication required' });
        return;
    }

    const payload = verifyAccessToken(token);
    if (!payload) {
        res.status(401).json({ error: 'Invalid or expired token' });
        return;
    }

    const [user] = await db
        .select({
            id: users.id,
            organizationId: users.organizationId,
            name: users.name,
            email: users.email,
            role: users.role,
            status: users.status,
        })
        .from(users)
        .where(eq(users.id, payload.sub))
        .limit(1);

    if (!user || user.status !== 'ACTIVE') {
        res.status(401).json({ error: 'User account is unknown or inactive' });
        return;
    }

    if (user.organizationId !== null) {
        const [org] = await db
            .select({ id: organizations.id, status: organizations.status })
            .from(organizations)
            .where(eq(organizations.id, user.organizationId))
            .limit(1);

        if (!org || org.status !== 'ACTIVE') {
            res.status(403).json({ error: 'Organization is inactive' });
            return;
        }
    }

    req.user = {
        id: user.id,
        organizationId: user.organizationId,
        role: (user.role ?? 'MEMBER') as UserRole,
        name: user.name,
        email: user.email,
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
