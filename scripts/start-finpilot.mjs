import { spawn, spawnSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, '..');

function readEnvValue(filePath, key) {
  try {
    if (!fs.existsSync(filePath)) return '';
    const raw = fs.readFileSync(filePath, 'utf8');
    for (const line of raw.split(/\r?\n/)) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith('#')) continue;
      const cleaned = trimmed.startsWith('export ') ? trimmed.slice(7).trim() : trimmed;
      const eqIdx = cleaned.indexOf('=');
      if (eqIdx <= 0) continue;
      const k = cleaned.slice(0, eqIdx).trim();
      if (k !== key) continue;
      let v = cleaned.slice(eqIdx + 1).trim();
      if (
        v.length >= 2 &&
        ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'")))
      ) {
        v = v.slice(1, -1);
      }
      return v;
    }
  } catch {
    // Non-fatal: ignore unreadable .env files
  }
  return '';
}

function resolveSharedToken() {
  const candidates = [
    { key: 'FINPILOT_INTERNAL_CFO_TOKEN', val: (process.env.FINPILOT_INTERNAL_CFO_TOKEN || '').trim(), source: 'env' },
    { key: 'FINPILOT_INTERNAL_CA_TOKEN', val: (process.env.FINPILOT_INTERNAL_CA_TOKEN || '').trim(), source: 'env (CA token)' },
    { key: 'FINPILOT_INTERNAL_CFO_TOKEN', val: readEnvValue(path.join(ROOT_DIR, '.env'), 'FINPILOT_INTERNAL_CFO_TOKEN').trim(), source: 'root .env' },
    { key: 'FINPILOT_INTERNAL_CA_TOKEN', val: readEnvValue(path.join(ROOT_DIR, '.env'), 'FINPILOT_INTERNAL_CA_TOKEN').trim(), source: 'root .env (CA token)' },
    { key: 'FINPILOT_INTERNAL_CFO_TOKEN', val: readEnvValue(path.join(ROOT_DIR, 'nidhish', '.env'), 'FINPILOT_INTERNAL_CFO_TOKEN').trim(), source: 'nidhish/.env' },
    { key: 'FINPILOT_INTERNAL_CA_TOKEN', val: readEnvValue(path.join(ROOT_DIR, 'nidhish', '.env'), 'FINPILOT_INTERNAL_CA_TOKEN').trim(), source: 'nidhish/.env (CA token)' },
  ];
  for (const item of candidates) {
    if (item.val) return { token: item.val, source: item.source };
  }

  return { token: crypto.randomBytes(24).toString('hex'), source: 'ephemeral session token' };
}

function pickPythonCommand() {
  const candidates =
    process.platform === 'win32'
      ? [
          { cmd: 'python', args: [] },
          { cmd: 'py', args: ['-3'] },
        ]
      : [
          { cmd: 'python3', args: [] },
          { cmd: 'python', args: [] },
        ];

  for (const candidate of candidates) {
    const check = spawnSync(candidate.cmd, [...candidate.args, '--version'], {
      stdio: 'ignore',
      windowsHide: true,
    });
    if (check.status === 0) return candidate;
  }
  return candidates[0];
}

function resolveTsxInvocation() {
  const localMjsCli = path.join(ROOT_DIR, 'node_modules', 'tsx', 'dist', 'cli.mjs');
  if (fs.existsSync(localMjsCli)) {
    return { cmd: process.execPath, args: [localMjsCli, 'src/server.ts'] };
  }
  const localCjsCli = path.join(ROOT_DIR, 'node_modules', 'tsx', 'dist', 'cli.cjs');
  if (fs.existsSync(localCjsCli)) {
    return { cmd: process.execPath, args: [localCjsCli, 'src/server.ts'] };
  }
  if (process.platform === 'win32') {
    const npxCliJs = path.join(path.dirname(process.execPath), 'node_modules', 'npm', 'bin', 'npx-cli.js');
    if (fs.existsSync(npxCliJs)) {
      return { cmd: process.execPath, args: [npxCliJs, 'tsx', 'src/server.ts'] };
    }
    throw new Error(
      'Could not locate local tsx CLI or npx-cli.js. Please run `npm install` in the repository root.'
    );
  }
  return { cmd: 'npx', args: ['tsx', 'src/server.ts'] };
}

function pipePrefixed(stream, prefix, target) {
  let buffer = '';
  stream.on('data', (chunk) => {
    buffer += chunk.toString('utf8');
    const lines = buffer.split(/\r?\n/);
    buffer = lines.pop() ?? '';
    for (const line of lines) {
      if (line.length > 0) target.write(`${prefix} ${line}\n`);
    }
  });
  stream.on('end', () => {
    if (buffer.length > 0) target.write(`${prefix} ${buffer}\n`);
  });
}

async function waitForHealth(url, timeoutMs = 25_000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const resp = await fetch(url, { signal: AbortSignal.timeout(1500) });
      if (resp.ok) return true;
    } catch {
      // Retry until deadline
    }
    await new Promise((r) => setTimeout(r, 350));
  }
  return false;
}

function stopProcessTree(child) {
  if (!child || child.exitCode !== null || child.killed) return;
  try {
    if (process.platform === 'win32' && child.pid) {
      spawnSync('taskkill', ['/pid', String(child.pid), '/T', '/F'], {
        stdio: 'ignore',
        windowsHide: true,
      });
    } else {
      child.kill('SIGTERM');
    }
  } catch {
    // Ignore errors during shutdown
  }
}

const appPort = String(process.env.PORT || '3000').trim();
const caPort = String(process.env.FINPILOT_CA_PORT || '8000').trim();
const caUrl = `http://127.0.0.1:${caPort}`;
const appUrl = `http://127.0.0.1:${appPort}`;
const { token: sharedToken, source: tokenSource } = resolveSharedToken();

const childEnv = {
  ...process.env,
  PORT: appPort,
  HOST: process.env.HOST || '127.0.0.1',
  CA_ENGINE_URL: caUrl,
  FINPILOT_CA_HOST: '127.0.0.1',
  FINPILOT_CA_PORT: caPort,
  FINPILOT_CFO_BASE_URL: appUrl,
  FINPILOT_INTERNAL_CFO_TOKEN: sharedToken,
  FINPILOT_INTERNAL_CA_TOKEN: sharedToken,
};

const py = pickPythonCommand();
const tsx = resolveTsxInvocation();

console.log(`[finpilot] Starting unified runtime (${tokenSource})...`);
console.log(`[finpilot] Core app: ${appUrl} | Tax & AI engine: ${caUrl} (proxied internally)`);

const children = [];
let shuttingDown = false;

function shutdown(exitCode = 0) {
  if (shuttingDown) return;
  shuttingDown = true;
  console.log('\n[finpilot] Shutting down FinPilot services...');
  for (const child of children) stopProcessTree(child);
  process.exit(exitCode);
}

process.on('SIGINT', () => shutdown(0));
process.on('SIGTERM', () => shutdown(0));
if (process.platform === 'win32') {
  process.on('SIGBREAK', () => shutdown(0));
}

const caProc = spawn(py.cmd, [...py.args, '-m', 'nidhish.run_server'], {
  cwd: ROOT_DIR,
  env: childEnv,
  stdio: ['ignore', 'pipe', 'pipe'],
  windowsHide: true,
});
children.push(caProc);
pipePrefixed(caProc.stdout, '[tax-api]', process.stdout);
pipePrefixed(caProc.stderr, '[tax-api]', process.stderr);

const appProc = spawn(tsx.cmd, tsx.args, {
  cwd: ROOT_DIR,
  env: childEnv,
  stdio: ['ignore', 'pipe', 'pipe'],
  windowsHide: true,
});
children.push(appProc);
pipePrefixed(appProc.stdout, '[finpilot]', process.stdout);
pipePrefixed(appProc.stderr, '[finpilot]', process.stderr);

for (const [label, proc] of [
  ['tax-api', caProc],
  ['finpilot', appProc],
]) {
  proc.on('exit', (code, signal) => {
    if (shuttingDown) return;
    console.error(`[${label}] exited unexpectedly (code=${code}, signal=${signal}).`);
    shutdown(typeof code === 'number' && code !== 0 ? code : 1);
  });
}

(async () => {
  const [caReady, appReady] = await Promise.all([
    waitForHealth(`${caUrl}/api/v1/ca/health`),
    waitForHealth(`${appUrl}/api/health`),
  ]);

  if (shuttingDown) return;

  if (appReady && caReady) {
    console.log('\n============================================================');
    console.log(`  FinPilot unified app is live at ${appUrl}/?app=1`);
    console.log('  Press Ctrl+C to stop both services cleanly.');
    console.log('============================================================\n');
  } else {
    console.warn(
      `[finpilot] Startup health check warning: core=${appReady ? 'OK' : 'TIMEOUT'}, tax-api=${caReady ? 'OK' : 'TIMEOUT'}`
    );
  }
})();
