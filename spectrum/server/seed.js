// Adds the 3 sample counsellors from seed/dev.sql. For testing only.
//   node server/seed.js     (uses the same TURSO_* settings as the server)
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createClient } from '@libsql/client';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const url = process.env.TURSO_DATABASE_URL || 'file:' + path.join(ROOT, 'local.db');
const c = createClient({ url, authToken: process.env.TURSO_AUTH_TOKEN });
await c.executeMultiple(fs.readFileSync(path.join(ROOT, 'seed', 'dev.sql'), 'utf8'));
console.log('Sample counsellors added. Start the server once first so the tables exist.');
