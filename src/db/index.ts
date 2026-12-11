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
    idleTimeoutMillis: 30_000,
    connectionTimeoutMillis: 5_000,
});

pool.on('error', (err) => {
    console.error('Unexpected PostgreSQL pool error:', err);
});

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
