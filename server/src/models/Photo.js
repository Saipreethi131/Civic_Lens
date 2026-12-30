import mongoose from 'mongoose';

export const MAX_PHOTO_BYTES = 2 * 1024 * 1024;

// Photos live in MongoDB (Render's disk is wiped on deploy). Served by GET /api/photos/:id.
const photoSchema = new mongoose.Schema(
  {
    data: { type: Buffer, required: true, validate: (b) => b.length > 0 && b.length <= MAX_PHOTO_BYTES },
    contentType: { type: String, enum: ['image/jpeg', 'image/png', 'image/webp'], required: true },
    size: { type: Number, required: true },
    isSample: { type: Boolean, default: false, index: true },
  },
  { timestamps: { createdAt: true, updatedAt: false } },
);

export const Photo = mongoose.model('Photo', photoSchema);

export const photoUrl = (id) => `/api/photos/${id}`;
