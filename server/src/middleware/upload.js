import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import multer from 'multer';
import { HttpError } from '../lib/errors.js';

const MAX_BYTES = 5 * 1024 * 1024;

// Detect real image type from magic bytes; never trust client mimetype/extension.
export function sniff(buf) {
  if (buf.length > 12) {
    if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'jpg';
    if (buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'png';
    if (buf.toString('ascii', 0, 4) === 'RIFF' && buf.toString('ascii', 8, 12) === 'WEBP') return 'webp';
  }
  return null;
}

/** Multer parser accepting at most one image in `field`; other fields are text. */
export function imageUpload(field) {
  const parser = multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: MAX_BYTES, files: 1, fields: 20, fieldSize: 8 * 1024, parts: 30 },
  }).single(field);

  return (req, res, next) =>
    parser(req, res, (err) => {
      if (!err) return next();
      if (err instanceof multer.MulterError) {
        const msg = err.code === 'LIMIT_FILE_SIZE' ? 'Photo must be 5MB or smaller' : `Upload error: ${err.message}`;
        return next(new HttpError(400, msg));
      }
      next(err);
    });
}

/** Validates and persists req.file; returns its public URL path, or null if none. */
export async function savePhoto(config, file) {
  if (!file) return null;
  const ext = sniff(file.buffer);
  if (!ext) throw new HttpError(400, 'Photo must be a JPEG, PNG or WebP image');
  await fs.mkdir(config.uploadDir, { recursive: true });
  const name = `${crypto.randomUUID()}.${ext}`;
  await fs.writeFile(path.join(config.uploadDir, name), file.buffer);
  return `/uploads/${name}`;
}
