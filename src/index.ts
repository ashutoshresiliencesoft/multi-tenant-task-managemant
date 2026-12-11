import 'dotenv/config';
import process from 'node:process';
import express from 'express';
import type { Request, Response } from 'express';
import { connectDb, closeDb } from './db/index.js';

const app = express();

const port = Number(process.env['PORT']) || 3000;

app.get('/', (_req: Request, res: Response) => {
    res.send('Hello, World!');
});

async function startServer(): Promise<void> {
    try {
        await connectDb();

        const server = app.listen(port, () => {
            console.log(`Server is running at http://localhost:${port}`);
        });

        const shutdown = async (signal: string): Promise<void> => {
            console.log(`Received ${signal}. Shutting down gracefully...`);
            server.close(async () => {
                try {
                    await closeDb();
                    process.exit(0);
                } catch {
                    process.exit(1);
                }
            });
        };

        process.on('SIGINT', () => {
            void shutdown('SIGINT');
        });

        process.on('SIGTERM', () => {
            void shutdown('SIGTERM');
        });
    } catch (error) {
        console.error('Server failed to start:', error);
        process.exit(1);
    }
}

void startServer();