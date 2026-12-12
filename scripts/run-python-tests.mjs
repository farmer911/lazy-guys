import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export function findPythonCommand() {
  const candidates = [];
  if (process.platform === 'win32') {
    const localPython = path.join(os.homedir(), '.local', 'bin', 'python.exe');
    if (fs.existsSync(localPython)) {
      candidates.push({ cmd: localPython, prefixArgs: [] });
    }
    candidates.push(
      { cmd: 'python', prefixArgs: [] },
      { cmd: 'py', prefixArgs: ['-3'] },
      { cmd: 'python3', prefixArgs: [] },
      { cmd: 'uv', prefixArgs: ['run', 'python'] }
    );
  } else {
    candidates.push(
      { cmd: 'python3', prefixArgs: [] },
      { cmd: 'python', prefixArgs: [] },
      { cmd: 'uv', prefixArgs: ['run', 'python'] }
    );
  }

  for (const candidate of candidates) {
    try {
      const out = execFileSync(
        candidate.cmd,
        [...candidate.prefixArgs, '-c', 'import sys; print(sys.version_info[0])'],
        { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], timeout: 5000 }
      ).trim();
      if (out === '3') {
        return candidate;
      }
    } catch {
      // Try next candidate
    }
  }
  return null;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const rootDir = path.resolve(import.meta.dirname, '..');
  const python = findPythonCommand();
  if (!python) {
    console.error('Missing Python 3 interpreter (tried python3, python, py -3, uv run python).');
    process.exit(1);
  }
  const env = {
    ...process.env,
    PYTHONPATH: path.join(rootDir, '.agents', 'workflows'),
  };
  const result = spawnSync(
    python.cmd,
    [...python.prefixArgs, '-m', 'unittest', 'discover', '-s', '.agents/workflows', '-p', 'test_*.py'],
    { cwd: rootDir, env, stdio: 'inherit' }
  );
  process.exit(result.status ?? 1);
}
