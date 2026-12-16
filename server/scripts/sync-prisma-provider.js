const fs = require('fs');
const path = require('path');

const schemaPath = path.resolve(__dirname, '../prisma/schema.prisma');
const dbUrl = (process.env.DATABASE_URL || '').trim();
const isPostgres = dbUrl.startsWith('postgres://') || dbUrl.startsWith('postgresql://');

let schema = fs.readFileSync(schemaPath, 'utf8');
const targetDatasource = isPostgres
  ? `datasource db {\n  provider = "postgresql"\n  url      = env("DATABASE_URL")\n}`
  : `datasource db {\n  provider = "sqlite"\n  url      = "file:./dev.db"\n}`;

const updated = schema.replace(/datasource\s+db\s*\{[\s\S]*?\}/m, targetDatasource);
if (updated !== schema) {
  fs.writeFileSync(schemaPath, updated, 'utf8');
  console.log(`[Prisma Sync] Configured datasource provider: ${isPostgres ? 'postgresql' : 'sqlite'}`);
} else {
  console.log(`[Prisma Sync] Datasource already set to ${isPostgres ? 'postgresql' : 'sqlite'}`);
}
