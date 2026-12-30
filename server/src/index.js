import 'dotenv/config';
import mongoose from 'mongoose';
import { loadConfig } from './config.js';
import { createApp } from './app.js';
import { Report } from './models/Report.js';

const config = loadConfig();
await mongoose.connect(config.mongoUri);
await Report.init(); // ensure indexes (2dsphere) exist
createApp(config).listen(config.port, () => console.log(`CivicLens API on :${config.port}`));
