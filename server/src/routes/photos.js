import { Router } from 'express';
import { notFound } from '../lib/errors.js';
import { Photo } from '../models/Photo.js';

/** GET /api/photos/:id: bytes with the stored content type. Ids never change content, so cache hard. */
export function photosRouter() {
  const r = Router();

  r.get('/:id', async (req, res) => {
    const { id } = req.params;
    if (!/^[a-f\d]{24}$/i.test(id)) throw notFound('Photo not found');
    const photo = await Photo.findById(id);
    if (!photo) throw notFound('Photo not found');

    res.set({
      'Content-Type': photo.contentType,
      'X-Content-Type-Options': 'nosniff',
      'Cache-Control': 'public, max-age=31536000, immutable',
      'Content-Disposition': 'inline',
      'Cross-Origin-Resource-Policy': 'cross-origin',
      ETag: `"${photo.id}"`, // express answers If-None-Match with 304 from this
    });
    res.send(photo.data);
  });

  return r;
}
