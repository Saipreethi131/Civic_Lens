import 'dotenv/config';
import mongoose from 'mongoose';
import { loadConfig } from './config.js';
import { createApp } from './app.js';
import { Photo } from './models/Photo.js';
import { Report } from './models/Report.js';
import { Staff } from './models/Staff.js';

const config = loadConfig(); // throws (so the server won't start) without a valid JWT_SECRET
await mongoose.connect(config.mongoUri, { serverSelectionTimeoutMS: 30000 });
await Promise.all([Report.init(), Staff.init(), Photo.init()]); // ensure indexes (2dsphere, unique email) exist
createApp(config).listen(config.port, () => console.log(`CivicLens API on :${config.port}`));
