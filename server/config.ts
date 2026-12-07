import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

export interface AppConfig {
  port: number;
  isProduction: boolean;
  authRequired: boolean;
  appPasscode: string;
  sessionSecret: string;
  atomicBaseUrl: string;
  atomicModelId: string;
  atomicApiKey: string;
}

/**
 * Loads .env if present without overwriting existing environment variables.
 */
function loadDotEnvIfPresent(): void {
  const envPath = path.resolve(process.cwd(), '.env');
  if (fs.existsSync(envPath) && typeof process.loadEnvFile === 'function') {
    process.loadEnvFile(envPath);
  }
}

function validateHttpUrl(rawUrl: string): string {
  const trimmed = rawUrl.trim().replace(/\/+$/, '');
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new Error(`Invalid ATOMIC_BASE_URL: "${rawUrl}"`);
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error(`ATOMIC_BASE_URL must use http or https, got "${parsed.protocol}"`);
  }
  return trimmed;
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): AppConfig {
  if (env === process.env) {
    loadDotEnvIfPresent();
  }

  const isProduction = env.NODE_ENV === 'production';
  const rawPasscode = env.APP_PASSCODE?.trim() ?? '';
  const isPublicMode =
    !rawPasscode ||
    rawPasscode.toLowerCase() === 'none' ||
    rawPasscode.toLowerCase() === 'public';

  const authRequired = !isPublicMode;
  const appPasscode = isPublicMode ? '' : rawPasscode;

  if (!authRequired) {
    console.log('[config] Running in PUBLIC mode (no APP_PASSCODE set).');
  }

  let sessionSecret = env.SESSION_SECRET?.trim() ?? '';
  if (!sessionSecret) {
    if (isProduction) {
      sessionSecret = crypto.randomBytes(32).toString('hex');
    } else {
      sessionSecret = 'dev-only-insecure-session-secret';
    }
  }

  const atomicBaseUrl = validateHttpUrl(env.ATOMIC_BASE_URL || 'http://127.0.0.1:1337/v1');
  const atomicModelId =
    env.ATOMIC_MODEL_ID?.trim() || 'huihui-qwen3.6-35b-a3b-claude-4.7-opus';
  const atomicApiKey = env.ATOMIC_API_KEY?.trim() || 'not-needed';

  const parsedPort = Number.parseInt(env.PORT ?? '3001', 10);
  const port = Number.isFinite(parsedPort) && parsedPort > 0 ? parsedPort : 3001;

  return {
    port,
    isProduction,
    authRequired,
    appPasscode,
    sessionSecret,
    atomicBaseUrl,
    atomicModelId,
    atomicApiKey
  };
}
