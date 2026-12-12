import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { findPythonCommand } from './run-python-tests.mjs';

const ROOT_DIR = path.resolve(import.meta.dirname, '..');

function resolveNpmCommand(args) {
  if (process.platform === 'win32') {
    const npmCli = path.join(path.dirname(process.execPath), 'node_modules', 'npm', 'bin', 'npm-cli.js');
    if (fs.existsSync(npmCli)) {
      return { cmd: process.execPath, args: [npmCli, ...args] };
    }
    return { cmd: process.env.ComSpec || 'cmd.exe', args: ['/d', '/s', '/c', 'npm', ...args] };
  }
  return { cmd: 'npm', args };
}

function runInherit(cmd, args, extraEnv = {}) {
  const resolved = cmd === 'npm' ? resolveNpmCommand(args) : { cmd, args };
  const res = spawnSync(resolved.cmd, resolved.args, {
    cwd: ROOT_DIR,
    env: { ...process.env, ...extraEnv },
    stdio: 'inherit',
  });
  if (res.status !== 0) {
    process.exit(res.status ?? 1);
  }
}

function isPortFree(port) {
  return new Promise((resolve) => {
    const srv = net.createServer();
    srv.once('error', () => resolve(false));
    srv.once('listening', () => srv.close(() => resolve(true)));
    srv.listen(port, '127.0.0.1');
  });
}

function parseEnvFile(filePath) {
  const out = {};
  if (!fs.existsSync(filePath)) return out;
  for (const rawLine of fs.readFileSync(filePath, 'utf8').split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    const eq = line.indexOf('=');
    if (eq === -1) continue;
    const key = line.slice(0, eq).trim();
    let val = line.slice(eq + 1).trim();
    if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
      val = val.slice(1, -1);
    }
    out[key] = val;
  }
  return out;
}

async function main() {
  const skipInstall = process.argv.includes('--skip-install');

  console.log('[1/5] Checking prerequisites...');
  const nodeMajor = Number(process.versions.node.split('.')[0]);
  if (nodeMajor < 20) {
    console.error(`Node.js >= 20 is required (found ${process.version}).`);
    process.exit(1);
  }
  if (!findPythonCommand()) {
    console.error('Python 3 is required (install Python 3.11+ or uv).');
    process.exit(1);
  }
  if (fs.existsSync(path.join(ROOT_DIR, '.git'))) {
    execFileSync('git', ['config', 'core.hooksPath', '.githooks'], { cwd: ROOT_DIR, stdio: 'ignore' });
  }
  try {
    execFileSync('docker', ['info'], { cwd: ROOT_DIR, stdio: 'ignore' });
  } catch {
    console.error('Docker daemon is not running. Start Docker Desktop / Docker Engine and re-run npm run init.');
    process.exit(1);
  }

  console.log('[2/5] Preparing .env...');
  const envPath = path.join(ROOT_DIR, '.env');
  const examplePath = path.join(ROOT_DIR, '.env.example');
  if (!fs.existsSync(envPath)) {
    fs.copyFileSync(examplePath, envPath);
    console.log('Created .env from .env.example');
  } else {
    console.log('.env already exists, keeping current values');
  }

  const fileEnv = parseEnvFile(envPath);
  const pgUser = process.env.POSTGRES_USER || fileEnv.POSTGRES_USER || 'lazyguy';
  const pgPass = process.env.POSTGRES_PASSWORD || fileEnv.POSTGRES_PASSWORD || 'lazyguy_secret';
  const pgDb = process.env.POSTGRES_DB || fileEnv.POSTGRES_DB || 'lazy_guy_portfolio';
  let pgPort = Number(process.env.POSTGRES_PORT || fileEnv.POSTGRES_PORT || 5432);

  const runningContainer = execFileSync(
    'docker',
    ['ps', '--filter', 'name=^lazy-guy-postgres$', '--filter', 'status=running', '-q'],
    { cwd: ROOT_DIR, encoding: 'utf8' }
  ).trim();

  if (!runningContainer && !(await isPortFree(pgPort))) {
    const oldPort = pgPort;
    let candidatePort = null;
    for (let port = 5433; port <= 5450; port++) {
      if (await isPortFree(port)) {
        candidatePort = port;
        break;
      }
    }
    if (!candidatePort) {
      console.error('No free PostgreSQL port found between 5433 and 5450.');
      process.exit(1);
    }
    pgPort = candidatePort;
    let envText = fs.readFileSync(envPath, 'utf8');
    const portLine = `POSTGRES_PORT=${pgPort}`;
    const dbUrlLine = `DATABASE_URL=postgresql://${pgUser}:${pgPass}@localhost:${pgPort}/${pgDb}`;
    envText = /^POSTGRES_PORT=.*$/m.test(envText)
      ? envText.replace(/^POSTGRES_PORT=.*$/m, () => portLine)
      : `${envText.replace(/\r?\n*$/, '\n')}${portLine}\n`;
    envText = /^DATABASE_URL=.*$/m.test(envText)
      ? envText.replace(/^DATABASE_URL=.*$/m, () => dbUrlLine)
      : `${envText.replace(/\r?\n*$/, '\n')}${dbUrlLine}\n`;
    fs.writeFileSync(envPath, envText);
    console.log(`Port ${oldPort} is already in use; switched POSTGRES_PORT to ${pgPort} in .env`);
  }

  const runtimeEnv = {
    ...fileEnv,
    POSTGRES_USER: pgUser,
    POSTGRES_PASSWORD: pgPass,
    POSTGRES_DB: pgDb,
    POSTGRES_PORT: String(pgPort),
    DATABASE_URL: `postgresql://${pgUser}:${pgPass}@localhost:${pgPort}/${pgDb}`,
    COMPOSE_PROJECT_NAME: process.env.COMPOSE_PROJECT_NAME || fileEnv.COMPOSE_PROJECT_NAME || 'lazy-guys',
  };

  console.log('[3/5] Installing workspace dependencies...');
  if (!skipInstall) {
    runInherit('npm', ['install'], runtimeEnv);
  } else {
    console.log('Skipped npm install (--skip-install).');
  }

  console.log('[4/5] Starting PostgreSQL via Docker Compose...');
  runInherit('docker', ['compose', 'up', '-d'], runtimeEnv);

  console.log('Waiting for PostgreSQL to accept connections...');
  let pgReady = false;
  for (let i = 0; i < 30; i++) {
    const probe = spawnSync(
      'docker',
      ['compose', 'exec', '-T', 'postgres', 'pg_isready', '-U', pgUser, '-d', pgDb],
      { cwd: ROOT_DIR, env: { ...process.env, ...runtimeEnv }, stdio: 'ignore' }
    );
    if (probe.status === 0) {
      console.log(`PostgreSQL is ready on port ${pgPort}.`);
      pgReady = true;
      break;
    }
    await new Promise((r) => setTimeout(r, 1000));
  }
  if (!pgReady) {
    console.error('Timed out waiting for PostgreSQL.');
    process.exit(1);
  }

  console.log('Applying PostgreSQL schema and seed idempotently...');
  for (const sqlRel of ['db/schema.sql', 'db/seed.sql']) {
    const sqlContent = fs.readFileSync(path.join(ROOT_DIR, sqlRel), 'utf8');
    const apply = spawnSync(
      'docker',
      [
        'compose',
        'exec',
        '-T',
        '-e',
        'PGOPTIONS=--client-min-messages=warning',
        'postgres',
        'psql',
        '-q',
        '-U',
        pgUser,
        '-d',
        pgDb,
        '-v',
        'ON_ERROR_STOP=1',
      ],
      {
        cwd: ROOT_DIR,
        env: { ...process.env, ...runtimeEnv },
        input: sqlContent,
        stdio: ['pipe', 'ignore', 'inherit'],
      }
    );
    if (apply.status !== 0) {
      console.error(`Failed applying ${sqlRel}`);
      process.exit(apply.status ?? 1);
    }
  }

  console.log('[5/5] Verifying harness rules, typecheck, unit tests, and build...');
  runInherit('npm', ['run', 'check:harness'], runtimeEnv);
  runInherit('npm', ['run', 'typecheck'], runtimeEnv);
  runInherit('npm', ['run', 'test:unit'], runtimeEnv);
  runInherit('npm', ['run', 'build'], runtimeEnv);

  console.log('\nEnvironment ready. Start dev servers with:');
  console.log('  npm run dev:api');
  console.log('  npm run dev:web');
  console.log('Run E2E tests (Playwright auto-starts dev:api and dev:web if needed):');
  console.log('  npm run test:e2e');
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((err) => {
    console.error(err);
    process.exit(1);
  });
}
