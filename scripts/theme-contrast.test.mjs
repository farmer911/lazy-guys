import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';

const root = path.resolve(import.meta.dirname, '..');
const css = fs.readFileSync(path.join(root, 'apps', 'web', 'src', 'index.css'), 'utf8');

const extractTheme = (selector) => {
  const start = css.indexOf(`${selector} {`);
  assert.notEqual(start, -1, `Missing ${selector} block in index.css`);
  const body = css.slice(start, css.indexOf('}', start));
  const tokens = {};
  for (const match of body.matchAll(/--([a-z0-9-]+)\s*:\s*(#[0-9a-f]{6})\s*;/gi)) {
    tokens[match[1]] = match[2];
  }
  return tokens;
};

const luminance = (hex) => {
  const channels = hex
    .replace('#', '')
    .match(/../g)
    .map((part) => Number.parseInt(part, 16) / 255)
    .map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * channels[0] + 0.7152 * channels[1] + 0.0722 * channels[2];
};

const contrast = (foreground, background) => {
  const values = [luminance(foreground), luminance(background)].sort((a, b) => b - a);
  return (values[0] + 0.05) / (values[1] + 0.05);
};

const SURFACES = [
  'surface',
  'surface-lowest',
  'surface-low',
  'surface-container',
  'surface-high',
  'surface-highest',
];

test('theme CSS tokens meet WCAG AA 4.5:1 for semantic text/background pairs', () => {
  const themes = { light: extractTheme(':root'), dark: extractTheme('.dark') };
  const failures = [];

  for (const [themeName, tokens] of Object.entries(themes)) {
    for (const surface of SURFACES) {
      for (const foreground of [
        'on-surface',
        'on-surface-variant',
        'primary',
        'outline',
        'secondary',
        'tertiary',
        'error',
        'status-ok',
      ]) {
        if (!tokens[foreground] || !tokens[surface]) continue;
        const ratio = contrast(tokens[foreground], tokens[surface]);
        if (ratio < 4.5) failures.push(`${themeName} ${foreground} on ${surface} = ${ratio.toFixed(2)}`);
      }
    }
    for (const [foreground, background] of [
      ['on-primary', 'primary'],
      ['on-primary', 'primary-dim'],
      ['on-primary-container', 'primary-container'],
      ['on-secondary-container', 'secondary-container'],
      ['on-tertiary-container', 'tertiary-container'],
      ['on-error', 'error'],
    ]) {
      if (!tokens[foreground] || !tokens[background]) continue;
      const ratio = contrast(tokens[foreground], tokens[background]);
      if (ratio < 4.5) failures.push(`${themeName} ${foreground} on ${background} = ${ratio.toFixed(2)}`);
    }
  }

  assert.deepEqual(failures, [], `WCAG AA contrast failures:\n${failures.join('\n')}`);
});


test('text utilities do not lower opacity below WCAG AA on small text and placeholders stay full-opacity', () => {
  const cssSrc = fs.readFileSync(path.join(root, 'apps', 'web', 'src', 'index.css'), 'utf8');
  assert.ok(!/placeholder:text-on-surface-variant\/\d+/.test(cssSrc), 'placeholder text must not be alpha-reduced');
  const projects = fs.readFileSync(path.join(root, 'apps', 'web', 'src', 'components', 'ProjectsPage.tsx'), 'utf8');
  assert.ok(!/text-on-surface-variant opacity-\d+/.test(projects), 'muted text must not use opacity-75');
});
