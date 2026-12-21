import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';

const root = path.resolve(import.meta.dirname, '..');
const seed = fs.readFileSync(path.join(root, 'db', 'seed.sql'), 'utf8');

test('seed has no known broken demo URLs and points portfolio source at the real repository', () => {
  for (const dead of [
    'https://lazyguy.dev',
    'https://cal.com/lazyguy/20min',
    'https://github.com/lazyguy/lazy-guy',
    'https://github.com/lazyguy/pulse-metrics',
    'https://linkedin.com/in/lazyguy',
  ]) {
    assert.ok(!seed.includes(dead), `seed must not contain broken URL: ${dead}`);
  }
  assert.match(seed, /https:\/\/github\.com\/farmer911\/lazy-guys/);
  assert.match(seed, /https:\/\/github\.com\/farmer911/);
});

test('seed upserts propagate removed/broken link columns to an existing database', () => {
  const profileUpsert = seed.slice(seed.indexOf('ON CONFLICT (id)'), seed.indexOf('INSERT INTO experiences'));
  assert.match(profileUpsert, /github_url\s*=\s*EXCLUDED\.github_url/);
  assert.match(profileUpsert, /linkedin_url\s*=\s*EXCLUDED\.linkedin_url/);
  assert.match(profileUpsert, /calendar_url\s*=\s*EXCLUDED\.calendar_url/);

  const projectUpsert = seed.slice(seed.indexOf('ON CONFLICT (slug)'));
  assert.match(projectUpsert, /repo_url\s*=\s*EXCLUDED\.repo_url/);
  assert.match(projectUpsert, /live_url\s*=\s*EXCLUDED\.live_url/);
});

test('seed contains an idempotent cleanup for legacy seeded analytics rows', () => {
  assert.match(seed, /DELETE\s+FROM\s+analytics_daily_metrics/i);
  for (const date of ['2026-11-23', '2026-11-24', '2026-11-25']) {
    assert.match(seed, new RegExp(date));
  }
});
