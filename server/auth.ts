import crypto from 'node:crypto';
import { Router, type NextFunction, type Request, type Response } from 'express';
import rateLimit from 'express-rate-limit';
import type { AppConfig } from './config.js';

export const SESSION_COOKIE_NAME = 'ag_session';
const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000; // 7 days

/**
 * Compares two strings in constant time by hashing both to fixed 32-byte digests
 * so differing string lengths cannot leak via early returns.
 */
export function verifyPasscode(input: string, expected: string): boolean {
  const inputDigest = crypto.createHash('sha256').update(input, 'utf8').digest();
  const expectedDigest = crypto.createHash('sha256').update(expected, 'utf8').digest();
  return crypto.timingSafeEqual(inputDigest, expectedDigest);
}

export function signSessionToken(expiresAtMs: number, secret: string): string {
  const payload = String(expiresAtMs);
  const signature = crypto.createHmac('sha256', secret).update(payload).digest('hex');
  return `${payload}.${signature}`;
}

export function verifySessionToken(
  token: string | undefined,
  secret: string,
  nowMs: number = Date.now()
): boolean {
  if (!token) return false;
  const parts = token.split('.');
  if (parts.length !== 2) return false;

  const [payload, providedSig] = parts;
  if (!/^\d+$/.test(payload) || !/^[0-9a-f]{64}$/i.test(providedSig)) {
    return false;
  }

  const expiresAtMs = Number(payload);
  if (!Number.isFinite(expiresAtMs) || expiresAtMs <= nowMs) {
    return false;
  }

  const expectedSig = crypto.createHmac('sha256', secret).update(payload).digest('hex');
  const providedBuf = Buffer.from(providedSig, 'hex');
  const expectedBuf = Buffer.from(expectedSig, 'hex');
  if (providedBuf.length !== expectedBuf.length) {
    return false;
  }
  return crypto.timingSafeEqual(providedBuf, expectedBuf);
}

export function requireAuth(config: AppConfig) {
  return (req: Request, res: Response, next: NextFunction): void => {
    if (!config.authRequired) {
      next();
      return;
    }
    const token = req.cookies?.[SESSION_COOKIE_NAME] as string | undefined;
    if (!verifySessionToken(token, config.sessionSecret)) {
      res.status(401).json({ error: 'Authentication required' });
      return;
    }
    next();
  };
}

export function createAuthRouter(config: AppConfig): Router {
  const router = Router();

  const loginLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    max: 15,
    standardHeaders: true,
    legacyHeaders: false,
    message: { error: 'Too many login attempts. Please wait 15 minutes and try again.' }
  });

  router.get('/status', (req: Request, res: Response) => {
    if (!config.authRequired) {
      res.json({ authenticated: true, authRequired: false });
      return;
    }
    const token = req.cookies?.[SESSION_COOKIE_NAME] as string | undefined;
    const authenticated = verifySessionToken(token, config.sessionSecret);
    res.json({ authenticated, authRequired: true });
  });

  router.post('/login', loginLimiter, (req: Request, res: Response) => {
    if (!config.authRequired) {
      res.json({ authenticated: true, authRequired: false });
      return;
    }

    const passcode = typeof req.body?.passcode === 'string' ? req.body.passcode : '';
    if (!passcode || !verifyPasscode(passcode, config.appPasscode)) {
      res.status(401).json({ error: 'Invalid passcode' });
      return;
    }

    const expiresAtMs = Date.now() + SESSION_TTL_MS;
    const token = signSessionToken(expiresAtMs, config.sessionSecret);

    res.cookie(SESSION_COOKIE_NAME, token, {
      httpOnly: true,
      sameSite: 'lax',
      secure: config.isProduction,
      maxAge: SESSION_TTL_MS,
      path: '/'
    });

    res.json({ authenticated: true, authRequired: true });
  });

  router.post('/logout', (_req: Request, res: Response) => {
    res.clearCookie(SESSION_COOKIE_NAME, {
      httpOnly: true,
      sameSite: 'lax',
      secure: config.isProduction,
      path: '/'
    });
    res.json({ authenticated: !config.authRequired, authRequired: config.authRequired });
  });

  return router;
}
