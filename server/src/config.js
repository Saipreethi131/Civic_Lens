import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

export function loadConfig(env = process.env) {
  const adminPin = env.ADMIN_PIN;
  const jwtSecret = env.JWT_SECRET;
  if (!adminPin || adminPin.length < 6) throw new Error('ADMIN_PIN must be set in .env (min 6 chars)');
  if (!jwtSecret || jwtSecret.length < 16) throw new Error('JWT_SECRET must be set in .env (min 16 chars)');
  return {
    port: Number(env.PORT) || 4000,
    mongoUri: env.MONGODB_URI || 'mongodb://127.0.0.1:27017/civiclens',
    adminPin,
    jwtSecret,
    corsOrigin: env.CORS_ORIGIN || 'http://localhost:5173',
    uploadDir: env.UPLOAD_DIR ? path.resolve(env.UPLOAD_DIR) : path.join(root, 'uploads'),
    loginRateLimit: Number(env.LOGIN_RATE_LIMIT) || 10,
  };
}
