const { execSync } = require('child_process');
const fs = require('fs');
const path = require('path');

const rootDir = path.resolve(__dirname, '..');
const installEnv = {
  ...process.env,
  NODE_ENV: 'development',
};
const buildEnv = {
  ...process.env,
  NODE_ENV: 'production',
};

function run(cmd, cwd = rootDir, env = buildEnv) {
  console.log(`\n[BUILD] Running: ${cmd} (in ${path.relative(rootDir, cwd) || '.'})`);
  execSync(cmd, { cwd, stdio: 'inherit', env });
}

// 1. Ensure workspace dependencies & devDependencies are installed cleanly (ignoring production NODE_ENV pruning)
run('npm install --include=dev --no-audit --no-fund', rootDir, installEnv);
run('npm --prefix client install --include=dev --no-audit --no-fund', rootDir, installEnv);
run('npm --prefix server install --include=dev --no-audit --no-fund', rootDir, installEnv);

// 2. Install Linux native bindings when deploying on Linux (e.g. Render)
if (process.platform === 'linux') {
  run(
    'npm --prefix client install @rolldown/binding-linux-x64-gnu@1.2.12 lightningcss-linux-x64-gnu@1.32.0 --no-save --include=dev --no-audit --no-fund',
    rootDir,
    installEnv
  );
}

// 3. Build frontend client in strict production mode (strips Dev-Only demo persona UI)
run('npm --prefix client run build', rootDir, buildEnv);

// 4. Sync Prisma datasource (PostgreSQL vs SQLite), generate client, and compile backend server
run('node scripts/sync-prisma-provider.js', path.join(rootDir, 'server'));
run('npx prisma generate', path.join(rootDir, 'server'));
run('npx tsc', path.join(rootDir, 'server'));

// 5. Bundle client build output into server/dist/public
const clientDist = path.join(rootDir, 'client', 'dist');
const serverPublic = path.join(rootDir, 'server', 'dist', 'public');
if (fs.existsSync(clientDist)) {
  fs.rmSync(serverPublic, { recursive: true, force: true });
  fs.cpSync(clientDist, serverPublic, { recursive: true });
  console.log(`\n[BUILD] Copied client/dist -> server/dist/public successfully.`);
} else {
  throw new Error('client/dist missing after frontend build.');
}
