import fs from 'node:fs';
import path from 'node:path';
import cors from 'cors';
import express, { type NextFunction, type Request, type Response } from 'express';
import { config } from './config.js';
import { closeDb, getDbKind } from './db/index.js';
import { seedDatabase } from './db/seed.js';
import { orderSimulator } from './lib/simulator.js';
import { handleMcpRequest } from './mcp/server.js';
import { authRouter } from './routes/auth.js';
import { commerceRouter } from './routes/commerce.js';
import { genieRouter } from './routes/genie.js';
import { groupRouter } from './routes/group.js';

export function createApp() {
  const app = express();

  app.use(
    cors({
      origin: config.corsOrigin === '*' ? true : config.corsOrigin.split(',').map((s) => s.trim()),
      credentials: true,
      allowedHeaders: ['Content-Type', 'Authorization', 'Mcp-Session-Id', 'Accept'],
      exposedHeaders: ['Mcp-Session-Id'],
    })
  );
  app.use(express.json({ limit: '1mb' }));

  // Health & diagnostics (no secrets exposed)
  app.get('/api/health', (_req, res) => {
    res.json({
      status: 'ok',
      service: 'twiggy-genie',
      database: getDbKind(),
      llm_provider: config.llm.provider,
      llm_model: config.llm.model,
      mcp_endpoint: '/mcp',
      timestamp: new Date().toISOString(),
    });
  });

  // Remote Streamable HTTP MCP Server endpoint (authenticated per user via Bearer token)
  app.all('/mcp', (req, res) => {
    handleMcpRequest(req, res).catch((err) => {
      console.error('[mcp] Unhandled error:', err);
      if (!res.headersSent) {
        res.status(500).json({ jsonrpc: '2.0', error: { code: -32603, message: 'Internal error' }, id: null });
      }
    });
  });

  // REST API routes
  app.use('/api', authRouter);
  app.use('/api', groupRouter);
  app.use('/api/genie', genieRouter);
  app.use('/api', commerceRouter);

  // Serve built Genie web app (single-service zero-conflict deployment!)
  if (fs.existsSync(config.webDistDir)) {
    app.use(express.static(config.webDistDir));
    app.get('*', (req, res, next) => {
      if (req.path.startsWith('/api') || req.path.startsWith('/mcp')) {
        next();
        return;
      }
      res.sendFile(path.join(config.webDistDir, 'index.html'));
    });
  } else {
    app.get('/', (_req, res) => {
      res.json({
        name: 'Twiggy Genie API & MCP Server',
        mcp: '/mcp',
        health: '/api/health',
        note: 'Frontend not built yet. Run npm run build:web or npm run dev:web.',
      });
    });
  }

  // Centralized error handler
  app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    console.error('[server] Error:', err);
    if (res.headersSent) return;
    res.status(500).json({
      error: 'INTERNAL_SERVER_ERROR',
      message:
        config.nodeEnv === 'production'
          ? 'An unexpected server error occurred.'
          : err instanceof Error
            ? err.message
            : 'Internal error',
    });
  });

  return app;
}

async function start() {
  const seedInfo = await seedDatabase();
  console.log(
    seedInfo.skipped
      ? `[startup] Database already seeded (${seedInfo.restaurants} restaurants, ${seedInfo.dishes} dishes)`
      : `[startup] Seeded ${seedInfo.restaurants} restaurants, ${seedInfo.dishes} dishes`
  );

  const app = createApp();
  const server = app.listen(config.port, '0.0.0.0', () => {
    console.log(`[startup] Twiggy Genie running at http://localhost:${config.port}`);
    console.log(`[startup] Remote MCP endpoint: http://localhost:${config.port}/mcp`);
    console.log(`[startup] Active LLM provider: ${config.llm.provider} (${config.llm.model})`);
  });

  const shutdown = async () => {
    console.log('[shutdown] Stopping gracefully...');
    orderSimulator.shutdown();
    server.close(async () => {
      await closeDb();
      process.exit(0);
    });
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

start().catch(async (err) => {
  console.error('[startup] Fatal error:', err);
  await closeDb();
  process.exit(1);
});
