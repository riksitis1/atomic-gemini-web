import fs from 'node:fs';
import path from 'node:path';
import cookieParser from 'cookie-parser';
import express, { type Express } from 'express';
import helmet from 'helmet';
import { createAuthRouter, requireAuth } from './auth.js';
import { createChatRouter } from './chat.js';
import type { AppConfig } from './config.js';
import { RequestQueue } from './queue.js';

export interface CreateAppOptions {
  fetchImpl?: typeof fetch;
  clientDistDir?: string;
  queue?: RequestQueue;
}

export function createApp(config: AppConfig, options: CreateAppOptions = {}): Express {
  const app = express();
  const queue = options.queue ?? new RequestQueue(25);

  // Render terminates TLS at its reverse proxy; trust the first hop for Secure cookies & IP rate limits.
  app.set('trust proxy', 1);

  app.use(
    helmet({
      contentSecurityPolicy: {
        directives: {
          defaultSrc: ["'self'"],
          scriptSrc: ["'self'"],
          styleSrc: ["'self'", "'unsafe-inline'", 'https://fonts.googleapis.com'],
          fontSrc: ["'self'", 'https://fonts.gstatic.com', 'data:'],
          imgSrc: ["'self'", 'data:', 'blob:'],
          connectSrc: ["'self'"]
        }
      }
    })
  );

  app.use(express.json({ limit: '2mb' }));
  app.use(cookieParser());

  // Public health & queue snapshot (also polled by the local PC Control Panel).
  app.get('/api/health', (_req, res) => {
    res.json({
      ok: true,
      modelId: config.atomicModelId,
      authRequired: config.authRequired,
      queue: queue.getStats()
    });
  });

  app.get('/api/queue', (_req, res) => {
    res.json(queue.getStats());
  });

  app.use('/api/auth', createAuthRouter(config));
  app.use('/api', requireAuth(config), createChatRouter(config, queue, options.fetchImpl));

  const clientDistDir =
    options.clientDistDir ?? path.resolve(process.cwd(), 'dist', 'client');

  if (fs.existsSync(clientDistDir)) {
    app.use(express.static(clientDistDir));
    app.get('*', (req, res, next) => {
      if (req.path.startsWith('/api/')) {
        next();
        return;
      }
      res.sendFile(path.join(clientDistDir, 'index.html'));
    });
  }

  return app;
}
