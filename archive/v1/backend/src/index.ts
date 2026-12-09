// Blood Bank Provenance System - CSE464 Term Project
// backend/src/index.ts
// Server entry point: Express app, JSON, CORS (frontend URL only), cookies,
// the routes for each role, and the error handler.
import express from 'express';
import cors from 'cors';
import cookieParser from 'cookie-parser';
import { config } from './config.js';
import { startPool, closePool } from './db/oracle.js';
import { requireAuth } from './middleware/auth.js';
import { requireRole } from './middleware/requireRole.js';
import { errorHandler } from './middleware/errorHandler.js';
import { authRouter } from './routes/auth.js';
import { commonRouter } from './routes/common.js';
import { frontDeskRouter } from './routes/frontDesk.js';
import { labRouter } from './routes/lab.js';
import { adminRouter } from './routes/admin.js';
import { traceRouter } from './routes/trace.js';

const app = express();
app.disable('x-powered-by');
app.use(cors({ origin: config.frontendUrl, credentials: true }));
app.use(express.json({ limit: '100kb' }));
app.use(cookieParser());

app.get('/api/health', (_req, res) => { res.json({ ok: true }); });
app.use('/api/auth', authRouter);
app.use('/api', requireAuth, commonRouter);
app.use('/api/front-desk', requireAuth, requireRole('FRONT_DESK'), frontDeskRouter);
app.use('/api/lab', requireAuth, requireRole('LAB_OFFICER'), labRouter);
app.use('/api/admin', requireAuth, requireRole('ADMIN'), adminRouter);
app.use('/api/trace', requireAuth, requireRole('LAB_OFFICER', 'ADMIN'), traceRouter);
app.use('/api', (_req, res) => { res.status(404).json({ error: 'Not found' }); });
app.use(errorHandler);

await startPool();
// localhost only: the API is reached through the website's dev proxy
const server = app.listen(config.port, '127.0.0.1', () => {
  console.log(`API on http://localhost:${config.port}`);
});
server.on('error', async (err: NodeJS.ErrnoException) => {
  console.error(err.code === 'EADDRINUSE'
    ? `Port ${config.port} is already used by another program: set PORT in backend/.env`
    : err);
  await closePool();
  process.exit(1);
});

async function shutdown(): Promise<void> {
  server.close();
  await closePool();
  process.exit(0);
}
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
