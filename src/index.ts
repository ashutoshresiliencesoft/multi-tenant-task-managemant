import 'dotenv/config';
import process from 'node:process';
import cors from 'cors';
import express from 'express';
import type { NextFunction, Request, Response } from 'express';
import { connectDb, closeDb } from './db/index.js';
import { authRouter } from './routes/auth.js';
import { organizationsRouter } from './routes/organizations.js';
import { tasksRouter } from './routes/tasks.js';
import { teamsRouter } from './routes/teams.js';
import { usersRouter } from './routes/users.js';

const app = express();
const port = Number(process.env['PORT']) || 3000;

const corsOrigins = process.env['CORS_ORIGIN']
    ?.split(',')
    .map((origin) => origin.trim())
    .filter(Boolean);

app.use(
    cors({
        origin: corsOrigins && corsOrigins.length > 0 ? corsOrigins : true,
        credentials: true,
        allowedHeaders: ['Content-Type', 'Authorization'],
    }),
);
app.use(express.json());

app.get('/', (_req: Request, res: Response) => {
    res.json({ status: 'ok' });
});

app.use('/api/auth', authRouter);
app.use('/api/organizations', organizationsRouter);
app.use('/api/users', usersRouter);
app.use('/api/teams', teamsRouter);
app.use('/api/tasks', tasksRouter);

app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    console.error('Unhandled error:', err);
    res.status(500).json({ error: 'Internal server error' });
});

async function startServer(): Promise<void> {
    try {
        await connectDb();

        const server = app.listen(port, "0.0.0.0", () => {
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
