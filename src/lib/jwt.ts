import { Buffer } from 'node:buffer';
import { createHmac, timingSafeEqual } from 'node:crypto';
import process from 'node:process';
import type { Response } from 'express';
import type { UserRole } from '../middleware/auth.js';

export const AUTH_COOKIE_NAME = 'access_token';

const DEFAULT_ACCESS_EXPIRES_IN_SECONDS = 60 * 15; // 15 minutes
const DEFAULT_REFRESH_EXPIRES_IN_SECONDS = 60 * 60 * 24 * 7; // 7 days
const DEV_FALLBACK_SECRET = 'dev-only-jwt-secret-change-me-in-production';

let warnedAboutFallbackSecret = false;

function getJwtSecret(): string {
    const secret = process.env['JWT_SECRET'];
    if (secret && secret.length >= 16) {
        return secret;
    }

    if (process.env['NODE_ENV'] === 'production') {
        throw new Error('JWT_SECRET must be set (at least 16 characters) in production');
    }

    if (!warnedAboutFallbackSecret) {
        warnedAboutFallbackSecret = true;
        console.warn(
            'Warning: JWT_SECRET is not set (or shorter than 16 chars). Using an insecure development fallback.',
        );
    }

    return secret || DEV_FALLBACK_SECRET;
}

function getRefreshSecret(): string {
    const refreshSecret = process.env['JWT_REFRESH_SECRET'];
    if (refreshSecret && refreshSecret.length >= 16) {
        return refreshSecret;
    }
    return `${getJwtSecret()}:refresh`;
}

function getPositiveIntEnv(name: string, fallback: number): number {
    const raw = Number(process.env[name]);
    if (Number.isInteger(raw) && raw > 0) {
        return raw;
    }
    return fallback;
}

export type TokenType = 'access' | 'refresh';

export interface TokenPayload {
    sub: number;
    type: TokenType;
    role: UserRole;
    organizationId: number | null;
    iat: number;
    exp: number;
}

function base64UrlEncode(input: string | Buffer): string {
    return Buffer.from(input).toString('base64url');
}

function base64UrlDecode(input: string): string {
    return Buffer.from(input, 'base64url').toString('utf8');
}

function signHmac(data: string, secret: string): string {
    return createHmac('sha256', secret).update(data).digest('base64url');
}

function signToken(
    input: {
        sub: number;
        type: TokenType;
        role: UserRole;
        organizationId: number | null;
    },
    secret: string,
    expiresIn: number,
): { token: string; expiresIn: number } {
    const now = Math.floor(Date.now() / 1000);
    const header = base64UrlEncode(JSON.stringify({ alg: 'HS256', typ: 'JWT' }));
    const payload: TokenPayload = {
        sub: input.sub,
        type: input.type,
        role: input.role,
        organizationId: input.organizationId,
        iat: now,
        exp: now + expiresIn,
    };
    const encodedPayload = base64UrlEncode(JSON.stringify(payload));
    const signingInput = `${header}.${encodedPayload}`;
    const signature = signHmac(signingInput, secret);

    return {
        token: `${signingInput}.${signature}`,
        expiresIn,
    };
}

function verifyToken(token: string, expectedType: TokenType, secret: string): TokenPayload | null {
    const parts = token.split('.');
    if (parts.length !== 3) {
        return null;
    }

    const [encodedHeader, encodedPayload, encodedSignature] = parts;
    if (!encodedHeader || !encodedPayload || !encodedSignature) {
        return null;
    }

    const expectedSignature = signHmac(`${encodedHeader}.${encodedPayload}`, secret);

    const sigBuffer = Buffer.from(encodedSignature);
    const expectedBuffer = Buffer.from(expectedSignature);
    if (sigBuffer.length !== expectedBuffer.length) {
        return null;
    }
    if (!timingSafeEqual(sigBuffer, expectedBuffer)) {
        return null;
    }

    try {
        const header = JSON.parse(base64UrlDecode(encodedHeader)) as {
            alg?: unknown;
            typ?: unknown;
        };
        if (header.alg !== 'HS256') {
            return null;
        }

        const payload = JSON.parse(base64UrlDecode(encodedPayload)) as Partial<TokenPayload>;
        if (
            typeof payload.sub !== 'number' ||
            !Number.isInteger(payload.sub) ||
            payload.type !== expectedType ||
            typeof payload.exp !== 'number' ||
            typeof payload.iat !== 'number' ||
            typeof payload.role !== 'string'
        ) {
            return null;
        }

        const now = Math.floor(Date.now() / 1000);
        if (payload.exp <= now) {
            return null;
        }

        return {
            sub: payload.sub,
            type: payload.type,
            role: payload.role as UserRole,
            organizationId:
                typeof payload.organizationId === 'number' ? payload.organizationId : null,
            iat: payload.iat,
            exp: payload.exp,
        };
    } catch {
        return null;
    }
}

export function signAccessToken(input: {
    sub: number;
    role: UserRole;
    organizationId: number | null;
}): { token: string; expiresIn: number } {
    const expiresIn = getPositiveIntEnv(
        'JWT_ACCESS_EXPIRES_IN_SECONDS',
        DEFAULT_ACCESS_EXPIRES_IN_SECONDS,
    );
    return signToken({ ...input, type: 'access' }, getJwtSecret(), expiresIn);
}

export function verifyAccessToken(token: string): TokenPayload | null {
    return verifyToken(token, 'access', getJwtSecret());
}

export function signRefreshToken(input: {
    sub: number;
    role: UserRole;
    organizationId: number | null;
}): { token: string; expiresIn: number } {
    const expiresIn = getPositiveIntEnv(
        'JWT_REFRESH_EXPIRES_IN_SECONDS',
        DEFAULT_REFRESH_EXPIRES_IN_SECONDS,
    );
    return signToken({ ...input, type: 'refresh' }, getRefreshSecret(), expiresIn);
}

export function verifyRefreshToken(token: string): TokenPayload | null {
    return verifyToken(token, 'refresh', getRefreshSecret());
}

export function parseCookieHeader(cookieHeader: string | undefined): Record<string, string> {
    const cookies: Record<string, string> = {};
    if (!cookieHeader) {
        return cookies;
    }

    for (const pair of cookieHeader.split(';')) {
        const idx = pair.indexOf('=');
        if (idx === -1) {
            continue;
        }
        const key = pair.slice(0, idx).trim();
        const value = pair.slice(idx + 1).trim();
        if (key) {
            try {
                cookies[key] = decodeURIComponent(value);
            } catch {
                cookies[key] = value;
            }
        }
    }

    return cookies;
}

export function setAuthCookie(res: Response, token: string, maxAgeSeconds: number): void {
    res.cookie(AUTH_COOKIE_NAME, token, {
        httpOnly: true,
        sameSite: 'lax',
        secure: process.env['NODE_ENV'] === 'production',
        path: '/',
        maxAge: maxAgeSeconds * 1000,
    });
}

export function clearAuthCookie(res: Response): void {
    res.clearCookie(AUTH_COOKIE_NAME, {
        httpOnly: true,
        sameSite: 'lax',
        secure: process.env['NODE_ENV'] === 'production',
        path: '/',
    });
}
