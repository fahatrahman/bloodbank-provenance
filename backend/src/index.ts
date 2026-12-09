// Blood Bank Provenance System - CSE464 Term Project
// backend/src/index.ts
// Server entry point: Express app, JSON, CORS (frontend URL only), cookies,
// the routes for each role, and the error handler. When the website has been
// built (frontend/dist), the API serves it too, so one address (and one
// public link, scripts/start-demo.ps1) gives both.
import express from 'express';
import cors from 'cors';
import cookieParser from 'cookie-parser';
import { existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { config } from './config.js';
import { startPool, closePool } from './db/oracle.js';
import { requireAuth } from './middleware/auth.js';
import { requireRole } from './middleware/requireRole.js';
import { errorHandler } from './middleware/errorHandler.js';
import { authRouter } from './routes/auth.js';
import { commonRouter } from './routes/common.js';
import { deskRouter } from './routes/desk.js';
import { labRouter } from './routes/lab.js';
import { adminRouter } from './routes/admin.js';

const app = express();
app.disable('x-powered-by');
app.use(cors({ origin: config.frontendUrl, credentials: true }));
app.use(express.json({ limit: '100kb' }));
app.use(cookieParser());

app.get('/api/health', (_req, res) => { res.json({ ok: true }); });
app.use('/api/auth', authRouter);
app.use('/api', requireAuth, commonRouter);
// the admin may do everything the front desk and the lab can
app.use('/api/desk', requireAuth, requireRole('FRONT_DESK', 'ADMIN'), deskRouter);
app.use('/api/lab', requireAuth, requireRole('LAB_OFFICER', 'ADMIN'), labRouter);
app.use('/api/admin', requireAuth, requireRole('ADMIN'), adminRouter);
app.use('/api', (_req, res) => { res.status(404).json({ error: 'Not found' }); });
app.use(errorHandler);

// the built website (npm run build -w frontend): files, and index.html for every page address
const web = join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'frontend', 'dist');
if (existsSync(join(web, 'index.html'))) {
  // files in assets/ carry a content hash in their name: cache them for a year
  app.use('/assets', express.static(join(web, 'assets'), { immutable: true, maxAge: '1y' }));
  app.use(express.static(web, { index: false, maxAge: '1h' }));
  app.use((req, res, next) => {
    if (req.method !== 'GET' || req.path.startsWith('/api')) { next(); return; }
    res.sendFile(join(web, 'index.html'));
  });
}

await startPool();
// localhost only: reached through the website's dev proxy, or the tunnel on this machine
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
