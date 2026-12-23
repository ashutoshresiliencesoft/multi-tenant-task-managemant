import 'dotenv/config';
import process from 'node:process';
import { Pool } from 'pg';
import { drizzle } from 'drizzle-orm/node-postgres';

const databaseUrl = process.env['DATABASE_URL'];

if (!databaseUrl) {
    throw new Error('DATABASE_URL environment variable is not set.');
}

export const pool = new Pool({
    connectionString: databaseUrl,
    max: 10,
    idleTimeoutMillis: 10_000,
    connectionTimeoutMillis: 15_000,
    keepAlive: true,
    keepAliveInitialDelayMillis: 10_000,
    maxLifetimeSeconds: 300,
});

pool.on('error', (err) => {
    const code = (err as NodeJS.ErrnoException).code;
    console.warn(
        `PostgreSQL idle client error${code ? ` (${code})` : ''}: ${err.message}`,
    );
});

const TRANSIENT_ERROR_CODES = new Set([
    'ECONNRESET',
    'EPIPE',
    'ETIMEDOUT',
    'ECONNREFUSED',
    '57P01',
    '57P02',
    '57P03',
]);

function isTransientConnectionError(err: unknown): boolean {
    if (!(err instanceof Error)) {
        return false;
    }
    const code = (err as NodeJS.ErrnoException).code;
    if (code && TRANSIENT_ERROR_CODES.has(code)) {
        return true;
    }
    return /connection terminated unexpectedly|socket hang up|read ECONNRESET/i.test(
        err.message,
    );
}

function isReadOnlyQuery(queryArg: unknown): boolean {
    const text =
        typeof queryArg === 'string'
            ? queryArg
            : typeof queryArg === 'object' &&
                queryArg !== null &&
                'text' in queryArg &&
                typeof (queryArg as { text?: unknown }).text === 'string'
              ? (queryArg as { text: string }).text
              : '';
    return /^\s*select\b/i.test(text);
}

const originalPoolQuery = pool.query.bind(pool) as (...args: unknown[]) => unknown;

pool.query = ((...args: unknown[]) => {
    if (typeof args[args.length - 1] === 'function') {
        return originalPoolQuery(...args);
    }

    const execute = (): Promise<unknown> =>
        Promise.resolve(originalPoolQuery(...args));

    if (!isReadOnlyQuery(args[0])) {
        return execute();
    }

    return execute().catch(async (err: unknown) => {
        if (!isTransientConnectionError(err)) {
            throw err;
        }
        await new Promise((resolve) => setTimeout(resolve, 150));
        return execute();
    });
}) as typeof pool.query;

export const db = drizzle(pool);

export async function connectDb(): Promise<void> {
    let client;
    try {
        client = await pool.connect();
        await client.query('SELECT 1');
        console.log('Database connected successfully.');
    } catch (error) {
        console.error('Failed to connect to the database:', error);
        throw error;
    } finally {
        client?.release();
    }
}

export async function closeDb(): Promise<void> {
    try {
        await pool.end();
        console.log('Database connection pool closed.');
    } catch (error) {
        console.error('Error closing database connection pool:', error);
        throw error;
    }
}
