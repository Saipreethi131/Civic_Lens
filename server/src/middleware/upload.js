import multer from 'multer';
import { HttpError } from '../lib/errors.js';
import { MAX_PHOTO_BYTES, Photo, photoUrl } from '../models/Photo.js';

const CONTENT_TYPES = { jpg: 'image/jpeg', png: 'image/png', webp: 'image/webp' };

// Detect real image type from magic bytes; never trust client mimetype/extension.
export function sniff(buf) {
  if (buf.length > 12) {
    if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'jpg';
    if (buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'png';
    if (buf.toString('ascii', 0, 4) === 'RIFF' && buf.toString('ascii', 8, 12) === 'WEBP') return 'webp';
  }
  return null;
}

/** Multer parser accepting at most one image (max 2 MB) in `field`; other fields are text. */
export function imageUpload(field) {
  const parser = multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: MAX_PHOTO_BYTES, files: 1, fields: 20, fieldSize: 8 * 1024, parts: 30 },
  }).single(field);

  return (req, res, next) =>
    parser(req, res, (err) => {
      if (!err) return next();
      if (err instanceof multer.MulterError) {
        const msg = err.code === 'LIMIT_FILE_SIZE' ? 'Photo must be 2 MB or smaller' : `Upload error: ${err.message}`;
        return next(new HttpError(400, msg));
      }
      next(err);
    });
}

/** Validates req.file and stores it in the Photo collection; returns its URL, or null if none. */
export async function savePhoto(file) {
  if (!file) return null;
  const type = sniff(file.buffer);
  if (!type) throw new HttpError(400, 'Photo must be a JPEG, PNG or WebP image');
  const doc = await Photo.create({ data: file.buffer, contentType: CONTENT_TYPES[type], size: file.buffer.length });
  return photoUrl(doc._id);
}
