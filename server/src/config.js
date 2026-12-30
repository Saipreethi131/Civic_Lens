import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

export function loadConfig(env = process.env) {
  const nodeEnv = env.NODE_ENV || 'development';
  const jwtSecret = env.JWT_SECRET;
  if (!jwtSecret) throw new Error('JWT_SECRET must be set in .env');
  if (jwtSecret.length < 16) throw new Error('JWT_SECRET must be at least 16 characters');
  if (nodeEnv === 'production' && jwtSecret.length < 32) {
    throw new Error('JWT_SECRET must be at least 32 characters in production');
  }
  const geminiModel = env.GEMINI_MODEL || 'gemini-flash-latest';
  if (!/^[A-Za-z0-9._-]+$/.test(geminiModel)) throw new Error('GEMINI_MODEL contains invalid characters');
  return {
    nodeEnv,
    geminiApiKey: env.GEMINI_API_KEY || '', // empty => analysis always uses the keyword fallback
    geminiModel,
    geminiBaseUrl: env.GEMINI_BASE_URL || 'https://generativelanguage.googleapis.com/v1beta',
    geminiTimeoutMs: Number(env.GEMINI_TIMEOUT_MS) || 20000,
    analyseRateLimit: Number(env.ANALYSE_RATE_LIMIT) || 10, // per IP per minute
    port: Number(env.PORT) || 4000,
    mongoUri: env.MONGODB_URI || 'mongodb://127.0.0.1:27017/civiclens',
    jwtSecret,
    tokenTtl: '12h',
    corsOrigin: env.CORS_ORIGIN || 'http://localhost:5173',
    uploadDir: env.UPLOAD_DIR ? path.resolve(env.UPLOAD_DIR) : path.join(root, 'uploads'),
    loginRateLimit: Number(env.LOGIN_RATE_LIMIT) || 10,
  };
}
