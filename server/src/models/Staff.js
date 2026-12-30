import mongoose from 'mongoose';
import { DEPARTMENT_LIST, ROLES } from '../lib/rules.js';

const staffSchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true, maxlength: 100 },
    email: { type: String, required: true, unique: true, lowercase: true, trim: true, maxlength: 254 },
    passwordHash: { type: String, required: true, select: false },
    role: { type: String, enum: ROLES, required: true },
    department: { type: String, enum: DEPARTMENT_LIST }, // officers only
    active: { type: Boolean, default: true },
    isSample: { type: Boolean, default: false, index: true },
  },
  { timestamps: { createdAt: true, updatedAt: false } },
);

staffSchema.pre('validate', function check(next) {
  if (this.role === 'officer' && !this.department) this.invalidate('department', 'Officers need a department');
  if (this.role === 'admin' && this.department) this.invalidate('department', 'Admins have no department');
  next();
});

export const Staff = mongoose.model('Staff', staffSchema);
