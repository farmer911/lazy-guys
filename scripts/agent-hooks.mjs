import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { summarizeTranscriptTokens } from './token-stats.mjs';

function loadValidateHarnessSync() {
  try {
    const req = createRequire(import.meta.url);
    return req('./check-harness.mjs').validateHarness;
  } catch (err) {
    return () => [
      `Harness validator unavailable (${err?.code || err?.message || 'unknown error'}); run npm install`,
    ];
  }
}

function normalizeCmdName(rawToken) {
  return path.basename(String(rawToken ?? '')).toLowerCase().replace(/\.(?:exe|cmd|bat)$/i, '');
}

const CODE_EDIT_RE =
  /^(?:apps\/|scripts\/|db\/|\.agents\/workflows\/|specs\/contracts\/|\.githooks\/|\.github\/workflows\/|\.agents\/hooks\.json$|package\.json$|init\.sh$|docker-compose\.yml$)/i;

const DIST_PATH_RE = /(?:^|\/)dist(?:\/|$)/i;

const TOP_LEVEL_PROTECTED_DIRS = new Set([
  '.',
  'apps',
  'scripts',
  'db',
  '.agents',
  '.githooks',
  '.github',
  'specs',
  'designs',
  'evaluations',
]);

const VERIFY_CORE_PATTERN =
  '(?:(?:[A-Z_][A-Z0-9_]*=\\S+\\s+)*(?:(?:bash\\s+)?\\.\\/init\\.sh\\b|node\\s+scripts\\/(?:init|run-python-tests)\\.mjs\\b|npm\\s+run\\s+(?:init|test(?::unit|:e2e|:py)?|typecheck|build)\\b|node\\s+--test\\b|npx\\s+(?:vitest|tsc|playwright\\s+test)\\b))';

const VERIFICATION_CMD_RE = new RegExp(`(?:^|[;&|\\n]\\s*)${VERIFY_CORE_PATTERN}`);
const VERIFY_INLINE_RE = new RegExp(VERIFY_CORE_PATTERN);
const EXIT_MASK_PIPE_RE = new RegExp(`${VERIFY_CORE_PATTERN}[^\\n;&|]*\\|(?!\\|)`);
const EXIT_MASK_NEWLINE_RE = new RegExp(`${VERIFY_CORE_PATTERN}[^\\n]*\\n\\s*\\S`);
const EXIT_MASK_NEGATE_RE = new RegExp(`(?:^|[;&|\\n]\\s*)!\\s*${VERIFY_CORE_PATTERN}`);
const TOP_LEVEL_PIPEFAIL_RE =
  /(?:^|\n)\s*set\s+(?:-[a-zA-Z]*o\s+pipefail|-[a-zA-Z]*e[a-zA-Z]*o\s+pipefail|-o\s+pipefail)\s*(?:\n|&&|$)/;
const TOP_LEVEL_ERREXIT_RE =
  /(?:^|\n)\s*set\s+-[a-zA-Z]*e[a-zA-Z]*(?:\s+-o\s+pipefail)?\s*(?:\n|&&|$)/;

const TASK_DONE_WRAPPER_RE =
  /^\s*(?:bash\s+)?(?:\S*executing-plans\/scripts\/task-done)\s+\S+\s+\d+\s+\S+\s+--\s+([\s\S]+)$/;

const EVALUATOR_ANCHORED_RE =
  /^\s*(?:\[AGENT_ROLE:\s*qa\s*\]\s*)?You are an Independent Skeptical QA & Recruiter Product Evaluator\b/;

const EVALUATOR_STRUCTURAL_RE =
  /Commit SHA under evaluation:(?:\*{2})?\s*`?([0-9a-f]{7,40})`?\b/i;

const ROLE_WRITE_ALLOWLIST = {
  pm: ['specs/prd.md', 'feature_list.json'],
  design: ['designs/'],
  'tech-lead': ['specs/contracts/', 'db/schema.sql', 'feature_list.json', 'progress.md', 'session-handoff.md'],
  be: ['apps/api/', 'db/seed.sql'],
  fe: ['apps/web/', 'apps/e2e/tests/'],
  qa: ['apps/e2e/', 'evaluations/'],
};

const VALID_STATUSES = new Set(['not-started', 'in-progress', 'ready-for-eval', 'done']);

const REPO_PATH_TOKEN_RE =
  /(?<![A-Za-z0-9_./-])(?:(?:specs|designs|apps|db|evaluations|scripts|\.agents|\.githooks|\.github)\/[^\s'";|&)>]+|feature_list\.json|progress\.md|session-handoff\.md|AGENTS\.md|GEMINI\.md|package\.json|init\.sh|docker-compose\.yml|\.env)\b/gi;

const EVALUATIONS_PATH_RE =
  /(?:^|[\s'"=;/>(<{,]|\s-[a-zA-Z]*[oO])evaluations(?:\/[^\s'";|&)]*|(?=$|[\s'";|&)]))/i;

const SHELL_ONLY_MUTATION_RE =
  /(?:(?:>>|>(?!>))(?!\s*&|\s*\/dev\/null)|\btee\b|\bsed\s+(?:-[a-zA-Z]*i|--in-place)\b|\bperl\s+-[a-zA-Z]*i|\bcp\b|\bmv\b|\brm\b|\btouch\b|\btruncate\b|\bdd\b|\bunlink\b|\bfind\b[^|;\n]*-delete\b|(?:^|[;&|\n]\s*)(?:(?:sudo|env|command)\s+)*(?:\/(?:usr\/)?bin\/)?install\b|\bln\b|\brsync\b|\bsponge\b|\bpatch\b|\btar\b|\bunzip\b|\bditto\b|\bcurl\b[^|;\n]*(?:\s-[a-zA-Z]*[oO](?:\b|\S+)|\s--output(?:=|\s)|\s--remote-name\b)|\bwget\b(?![^|;\n]*(?:\s-O\s*-|\s--output-document=-|\s--spider\b))|\b(?:Set-Content|Add-Content|Out-File|Remove-Item|Copy-Item|Move-Item|New-Item|Clear-Content)\b|(?:^|[;&|\n]\s*)(?:sc|ac|clc|ri|ni|mi|cpi|del|erase|rd|rmdir)\b|\[(?:System\.)?IO\.(?:File|Directory)\]::(?:WriteAllText|WriteAllBytes|WriteAllLines|AppendAllText|AppendAllLines|Copy|Move|Delete|Create|OpenWrite|Replace)\b|\bgit(?:\.exe)?(?:\s+(?:-[Cc]\s+\S+|--git-dir(?:=|\s+)\S+|--work-tree(?:=|\s+)\S+|--no-pager))*\s+(?:checkout|restore|stash\s+(?:pop|apply)|cherry-pick|merge|am|apply|rebase)\b)/i;

const NESTED_SHELL_RE =
  /\b(?:sh|bash|zsh|dash|ksh|fish)(?:\.exe)?\s+-[a-zA-Z]*c\b|\b(?:powershell|pwsh)(?:\.exe)?\s+(?:-[a-zA-Z]*c\b|-command\b)|\bcmd(?:\.exe)?\s+\/c\b|\|\s*(?:env\s+)?(?:\/(?:usr\/)?bin\/)?(?:sh|bash|zsh|dash|ksh|fish)\b|\beval\b|\bxargs\b|\bawk\b/i;

const INLINE_INTERPRETER_RE = /\b(?:node|tsx|python3?|ruby|perl)(?:\.exe)?\b/i;

const INLINE_SCRIPT_MUTATION_RE =
  /(?:writeFile|appendFile|copyFile|createWriteStream|\b(?:openSync|writeSync|FileIO|child_process|execFile(?:Sync)?|execSync|spawn(?:Sync)?|subprocess\.|os\.system|os\.popen)\b|(?:io|codecs)\.open\s*\(|\b(?:cp|rm|rename|unlink|truncate|link|symlink)(?:Sync)?\s*\(|fs\.write|write_text|write_bytes|shutil\.(?:copy|move|rmtree)|os\.(?:remove|unlink|replace|rename|open)|File\.(?:write|open|delete|unlink|rename)|\.open\(\s*(?:mode\s*=\s*)?['"][^'"]*[wax+][^'"]*['"]|open\([^)]*,\s*(?:mode\s*=\s*)?['"][^'"]*(?:[wax+]|>>?)[^'"]*['"]|open\([^)]*['"]>>?)/;

const RM_RECURSIVE_RE =
  /\brm(?:\.exe)?\b[^\n;|&]*(?:\s-[a-zA-Z]*[rR][a-zA-Z]*\b|\s--recursive\b)|\b(?:Remove-Item|ri|del|erase|rd|rmdir)\b[^\n;|&]*(?:\s-(?:Recurse|r)\b|\s\/[sS]\b)/i;

const RUBRIC_KEYS = [
  'functionalCompleteness',
  'recruiterUxClarity',
  'visualCraftResponsiveness',
  'codeTestHygiene',
];

function unwrapSystemEnvelope(rawInput) {
  const text = String(rawInput ?? '');
  const userRequestMatch = text.match(/^\s*<USER_REQUEST>\s*([\s\S]*?)\s*<\/USER_REQUEST>/i);
  if (userRequestMatch) return userRequestMatch[1];
  const match = text.match(/^\s*\[Message\][^\n]*?\bcontent=([\s\S]*)$/);
  return match ? match[1] : text;
}

function stripShellComments(cmd) {
  return String(cmd ?? '')
    .split(/\r?\n/)
    .map((line) => {
      let inSingle = false;
      let inDouble = false;
      let escaped = false;
      for (let i = 0; i < line.length; i++) {
        const ch = line[i];
        if (escaped) {
          escaped = false;
          continue;
        }
        if (ch === '\\' && inDouble) {
          escaped = true;
          continue;
        }
        if (ch === "'" && !inDouble) {
          inSingle = !inSingle;
          continue;
        }
        if (ch === '"' && !inSingle) {
          inDouble = !inDouble;
          continue;
        }
        if (ch === '#' && !inSingle && !inDouble && (i === 0 || /\s/.test(line[i - 1]))) {
          return line.slice(0, i);
        }
      }
      return line;
    })
    .join('\n');
}

function stripQuotedStrings(cmd) {
  return String(cmd ?? '').replace(/'[^']*'|"(?:\\.|[^"\\])*"/g, '""');
}

function findMatchingParen(text, openIdx) {
  let depth = 1;
  let inSingle = false;
  let inDouble = false;
  let escaped = false;
  for (let i = openIdx + 1; i < text.length; i++) {
    const ch = text[i];
    if (escaped) {
      escaped = false;
      continue;
    }
    if (ch === '\\' && !inSingle) {
      escaped = true;
      continue;
    }
    if (ch === "'" && !inDouble) {
      inSingle = !inSingle;
      continue;
    }
    if (ch === '"' && !inSingle) {
      inDouble = !inDouble;
      continue;
    }
    if (!inSingle && !inDouble) {
      if (ch === '(') depth++;
      else if (ch === ')') {
        depth--;
        if (depth === 0) return i;
      }
    }
  }
  return -1;
}

function splitShellSegments(cmd, depth = 0) {
  const text = String(cmd ?? '').replace(/\\\r?\n/g, ' ');
  const segments = [];
  const extraSegments = [];
  let cur = '';
  let inSingle = false;
  let inDouble = false;
  let escaped = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (escaped) {
      cur += ch;
      escaped = false;
      continue;
    }
    if (ch === '\\' && !inSingle) {
      cur += ch;
      escaped = true;
      continue;
    }
    if (ch === "'" && !inDouble) {
      inSingle = !inSingle;
      cur += ch;
      continue;
    }
    if (ch === '"' && !inSingle) {
      inDouble = !inDouble;
      cur += ch;
      continue;
    }
    if (!inSingle && depth < 3) {
      if (ch === '$' && text[i + 1] === '(') {
        const closeIdx = findMatchingParen(text, i + 1);
        if (closeIdx !== -1) {
          const inner = text.slice(i + 2, closeIdx);
          extraSegments.push(...splitShellSegments(inner, depth + 1));
          if (!inDouble) cur += '""';
          i = closeIdx;
          continue;
        }
      }
      if (ch === '`') {
        let closeIdx = -1;
        for (let k = i + 1; k < text.length; k++) {
          if (text[k] === '\\') {
            k++;
            continue;
          }
          if (text[k] === '`') {
            closeIdx = k;
            break;
          }
        }
        if (closeIdx !== -1) {
          const inner = text.slice(i + 1, closeIdx);
          extraSegments.push(...splitShellSegments(inner, depth + 1));
          if (!inDouble) cur += '""';
          i = closeIdx;
          continue;
        }
      }
    }
    if (!inSingle && !inDouble) {
      if (ch === ';' || ch === '\n') {
        if (cur.trim()) segments.push(cur.trim());
        cur = '';
        continue;
      }
      if ((ch === '&' && text[i + 1] === '&') || (ch === '|' && text[i + 1] === '|')) {
        if (cur.trim()) segments.push(cur.trim());
        cur = '';
        i++;
        continue;
      }
      if (ch === '|') {
        if (cur.trim()) segments.push(cur.trim());
        cur = '';
        continue;
      }
      if (ch === '&' && text[i - 1] !== '>' && text[i + 1] !== '>') {
        if (cur.trim()) segments.push(cur.trim());
        cur = '';
        continue;
      }
      if (ch === '(') {
        if (cur.trim() === '') continue;
        if (text[i - 1] === '<' || text[i - 1] === '>') {
          const trimmedBefore = cur.slice(0, -1).trim();
          if (trimmedBefore) segments.push(trimmedBefore);
          cur = '';
          continue;
        }
      }
      if (ch === ')') {
        if (cur.trim()) segments.push(cur.trim());
        cur = '';
        continue;
      }
      if (ch === '{' && cur.trim() === '' && /[\s;\n{(]/.test(text[i + 1] ?? ' ')) {
        continue;
      }
      if (ch === '}' && (cur.trim() === '' || /\s$/.test(cur))) {
        if (cur.trim()) segments.push(cur.trim());
        cur = '';
        continue;
      }
    }
    cur += ch;
  }
  if (cur.trim()) segments.push(cur.trim());
  return [...segments, ...extraSegments];
}

function tokenizeShellArgv(segment) {
  const tokens = [];
  let cur = '';
  let hasToken = false;
  let inSingle = false;
  let inDouble = false;
  let escaped = false;
  for (let i = 0; i < segment.length; i++) {
    const ch = segment[i];
    if (escaped) {
      cur += ch;
      hasToken = true;
      escaped = false;
      continue;
    }
    if (ch === '\\' && !inSingle) {
      escaped = true;
      continue;
    }
    if (ch === "'" && !inDouble) {
      inSingle = !inSingle;
      hasToken = true;
      continue;
    }
    if (ch === '"' && !inSingle) {
      inDouble = !inDouble;
      hasToken = true;
      continue;
    }
    if (!inSingle && !inDouble && /\s/.test(ch)) {
      if (hasToken) {
        tokens.push(cur);
        cur = '';
        hasToken = false;
      }
      continue;
    }
    cur += ch;
    hasToken = true;
  }
  if (hasToken) tokens.push(cur);
  return tokens;
}

const HOOKS_PATH_DENY_RESULT = {
  decision: 'deny',
  reason:
    'Harness Lock: core.hooksPath must remain set to .githooks (cannot override via git config, git -c, or GIT_CONFIG env vars).',
};

function inspectGitAndDockerGuard(cmdNoComments, depth = 0) {
  if (depth > 3) return null;
  const segments = splitShellSegments(cmdNoComments);
  for (const seg of segments) {
    if (
      /\$env:GIT_CONFIG_(?:COUNT|PARAMETERS|KEY_\d+|VALUE_\d+|GLOBAL|SYSTEM)\b/i.test(seg) ||
      /\[(?:System\.)?Environment\]::SetEnvironmentVariable\s*\([^)]*GIT_CONFIG_/i.test(seg)
    ) {
      return HOOKS_PATH_DENY_RESULT;
    }
    const argv = tokenizeShellArgv(seg);
    if (argv.length === 0) continue;

    // 1. Check env assignments, declarations & command wrappers (GIT_CONFIG_COUNT, GIT_CONFIG_PARAMETERS)
    let idx = 0;
    while (idx < argv.length) {
      const tok = argv[idx];
      if (/^(?:\$env:)?GIT_CONFIG_(?:COUNT|PARAMETERS|KEY_\d+|VALUE_\d+|GLOBAL|SYSTEM)=/i.test(tok)) {
        return HOOKS_PATH_DENY_RESULT;
      }
      if (/^[A-Za-z_][A-Za-z0-9_]*=/.test(tok)) {
        idx++;
        continue;
      }
      if (['export', 'declare', 'typeset', 'local', 'readonly', 'set'].includes(tok.toLowerCase())) {
        for (let k = idx + 1; k < argv.length; k++) {
          if (/^(?:\$env:)?GIT_CONFIG_(?:COUNT|PARAMETERS|KEY_\d+|VALUE_\d+|GLOBAL|SYSTEM)=/i.test(argv[k])) {
            return HOOKS_PATH_DENY_RESULT;
          }
        }
        idx = argv.length;
        break;
      }
      if (['if', 'then', 'elif', 'else', 'do', 'while', 'until', '!'].includes(tok)) {
        idx++;
        continue;
      }
      const tokBase = path.basename(tok).toLowerCase();
      if (tokBase === 'env') {
        idx++;
        while (idx < argv.length) {
          const arg = argv[idx];
          if (arg === '--') {
            idx++;
            break;
          }
          if (arg === '-S' || arg === '--split-string') {
            const sArg = argv[idx + 1] ?? '';
            const inner = inspectGitAndDockerGuard(stripShellComments(sArg), depth + 1);
            if (inner) return inner;
            idx += 2;
            continue;
          }
          const splitInline = arg.match(/^(?:-S|--split-string=)(.+)$/);
          if (splitInline) {
            const inner = inspectGitAndDockerGuard(stripShellComments(splitInline[1]), depth + 1);
            if (inner) return inner;
            idx++;
            continue;
          }
          if (['-u', '--unset', '-C', '--chdir', '-P'].includes(arg)) {
            idx += 2;
            continue;
          }
          if (arg.startsWith('-')) {
            idx++;
            continue;
          }
          break;
        }
        continue;
      }
      if (['command', 'time', 'nohup', 'builtin'].includes(tokBase)) {
        idx++;
        while (idx < argv.length) {
          const arg = argv[idx];
          if (arg === '--') {
            idx++;
            break;
          }
          if (arg.startsWith('-')) {
            idx++;
            continue;
          }
          break;
        }
        continue;
      }
      if (tokBase === 'exec') {
        idx++;
        while (idx < argv.length) {
          const arg = argv[idx];
          if (arg === '--') {
            idx++;
            break;
          }
          if (arg === '-a') {
            idx += 2;
            continue;
          }
          if (arg.startsWith('-')) {
            idx++;
            continue;
          }
          break;
        }
        continue;
      }
      if (tokBase === 'sudo') {
        idx++;
        while (idx < argv.length) {
          const arg = argv[idx];
          if (arg === '--') {
            idx++;
            break;
          }
          if (['-u', '-g', '-C', '-h', '-p', '-r', '-t', '-U', '-D', '-R', '-T'].includes(arg)) {
            idx += 2;
            continue;
          }
          if (arg.startsWith('-')) {
            idx++;
            continue;
          }
          break;
        }
        continue;
      }
      if (tokBase === 'nice') {
        idx++;
        while (idx < argv.length) {
          const arg = argv[idx];
          if (arg === '--') {
            idx++;
            break;
          }
          if (arg === '-n' || arg === '--adjustment') {
            idx += 2;
            continue;
          }
          if (arg.startsWith('-')) {
            idx++;
            continue;
          }
          break;
        }
        continue;
      }
      if (tokBase === 'timeout') {
        idx++;
        while (idx < argv.length) {
          const arg = argv[idx];
          if (arg === '--') {
            idx++;
            break;
          }
          if (['-k', '--kill-after', '-s', '--signal'].includes(arg)) {
            idx += 2;
            continue;
          }
          if (arg.startsWith('-')) {
            idx++;
            continue;
          }
          idx++; // skip duration token
          break;
        }
        continue;
      }
      break;
    }
    if (idx >= argv.length) continue;

    const cmdBase = normalizeCmdName(argv[idx]);

    // Recurse into nested shell -c / cmd /c / powershell -Command / eval arguments
    if (['sh', 'bash', 'zsh', 'dash', 'ksh', 'fish'].includes(cmdBase)) {
      for (let j = idx + 1; j < argv.length; j++) {
        if (/^-[a-zA-Z]*c[a-zA-Z]*$/.test(argv[j]) && j + 1 < argv.length) {
          const inner = inspectGitAndDockerGuard(stripShellComments(argv[j + 1]), depth + 1);
          if (inner) return inner;
        }
      }
      continue;
    }
    if (cmdBase === 'cmd') {
      for (let j = idx + 1; j < argv.length; j++) {
        if (/^\/[ck]$/i.test(argv[j]) && j + 1 < argv.length) {
          const inner = inspectGitAndDockerGuard(stripShellComments(argv.slice(j + 1).join(' ')), depth + 1);
          if (inner) return inner;
          break;
        }
      }
      continue;
    }
    if (cmdBase === 'powershell' || cmdBase === 'pwsh') {
      for (let j = idx + 1; j < argv.length; j++) {
        if (/^-(?:c|command)$/i.test(argv[j]) && j + 1 < argv.length) {
          const inner = inspectGitAndDockerGuard(stripShellComments(argv.slice(j + 1).join(' ')), depth + 1);
          if (inner) return inner;
          break;
        }
      }
      continue;
    }
    if (cmdBase === 'eval' && idx + 1 < argv.length) {
      const inner = inspectGitAndDockerGuard(stripShellComments(argv.slice(idx + 1).join(' ')), depth + 1);
      if (inner) return inner;
      continue;
    }

    // 2. Docker compose down -v / --volumes
    if ((cmdBase === 'docker' && argv[idx + 1] === 'compose') || cmdBase === 'docker-compose') {
      const rest = cmdBase === 'docker-compose' ? argv.slice(idx + 1) : argv.slice(idx + 2);
      const downIdx = rest.indexOf('down');
      if (downIdx !== -1) {
        const downArgs = rest.slice(downIdx + 1);
        if (downArgs.some((a) => a === '-v' || a === '--volumes' || /^-[a-zA-Z]*v[a-zA-Z]*$/.test(a))) {
          return {
            decision: 'deny',
            reason:
              'Harness Lock: "docker compose down -v" is forbidden to prevent destroying PostgreSQL volume data.',
          };
        }
      }
      continue;
    }

    // 3. Git commands
    if (cmdBase === 'git') {
      let j = idx + 1;
      while (j < argv.length) {
        const tok = argv[j];
        if (tok === '-c') {
          const next = argv[j + 1] ?? '';
          if (/^core\.hooksPath(?:=|$)/i.test(next)) {
            return {
              decision: 'deny',
              reason:
                'Harness Lock: core.hooksPath must remain set to .githooks (cannot override via git config, git -c, or GIT_CONFIG env vars).',
            };
          }
          j += 2;
          continue;
        }
        if (/^-c.+/.test(tok)) {
          if (/^-ccore\.hooksPath(?:=|$)/i.test(tok)) {
            return {
              decision: 'deny',
              reason:
                'Harness Lock: core.hooksPath must remain set to .githooks (cannot override via git config, git -c, or GIT_CONFIG env vars).',
            };
          }
          j += 1;
          continue;
        }
        if (/^--config-env(?:=|$)/i.test(tok)) {
          return {
            decision: 'deny',
            reason:
              'Harness Lock: core.hooksPath must remain set to .githooks (cannot override via git config, git -c, or GIT_CONFIG env vars).',
          };
        }
        if (['-C', '--git-dir', '--work-tree', '--namespace'].includes(tok)) {
          j += 2;
          continue;
        }
        if (tok.startsWith('-')) {
          j += 1;
          continue;
        }
        break;
      }

      const subcmd = (argv[j] ?? '').toLowerCase();
      const subArgs = argv.slice(j + 1);

      // Skip message/file values for commit & tag when scanning flags
      const scanSubArgs = (argsList, skipMessage) => {
        const filtered = [];
        for (let k = 0; k < argsList.length; k++) {
          const t = argsList[k];
          if (skipMessage && (t === '-m' || t === '--message' || t === '-F' || t === '--file')) {
            k++;
            continue;
          }
          if (skipMessage && (/^--message=/.test(t) || /^--file=/.test(t) || /^-m.+/.test(t))) {
            continue;
          }
          filtered.push(t);
        }
        return filtered;
      };

      const checkable = scanSubArgs(subArgs, subcmd === 'commit' || subcmd === 'tag');
      if (checkable.includes('--no-verify')) {
        return {
          decision: 'deny',
          reason: 'Harness Lock: --no-verify is forbidden; all repository git hooks must execute.',
        };
      }
      if (subcmd === 'commit' && checkable.some((t) => /^-[a-zA-Z]*n[a-zA-Z]*$/.test(t))) {
        return {
          decision: 'deny',
          reason: 'Harness Lock: --no-verify is forbidden; all repository git hooks must execute.',
        };
      }
      if (subcmd === 'config') {
        const isReadOnly = subArgs.some((t) =>
          ['--get', '--get-all', '--list', '-l', '--show-origin'].includes(t)
        );
        if (!isReadOnly) {
          for (let k = 0; k < subArgs.length; k++) {
            const t = subArgs[k];
            if (/^core\.hooksPath$/i.test(t)) {
              const val = subArgs[k + 1] ?? '';
              if (val !== '.githooks') {
                return {
                  decision: 'deny',
                  reason:
                    'Harness Lock: core.hooksPath must remain set to .githooks (cannot override via git config, git -c, or GIT_CONFIG env vars).',
                };
              }
            } else if (/^core\.hooksPath=/i.test(t) && !/^core\.hooksPath=\.githooks$/i.test(t)) {
              return {
                decision: 'deny',
                reason:
                  'Harness Lock: core.hooksPath must remain set to .githooks (cannot override via git config, git -c, or GIT_CONFIG env vars).',
              };
            }
          }
        }
      }
      if (subcmd === 'push') {
        if (
          subArgs.some(
            (t) =>
              t === '--force' ||
              t === '--force-with-lease' ||
              /^--force-with-lease=/.test(t) ||
              /^-[a-zA-Z]*f[a-zA-Z]*$/.test(t) ||
              /^\+.+/.test(t)
          )
        ) {
          return {
            decision: 'deny',
            reason: 'Harness Lock: Force-pushing is forbidden.',
          };
        }
      }
      if (
        (subcmd === 'reset' && subArgs.includes('--hard')) ||
        (subcmd === 'clean' && subArgs.some((t) => t === '--force' || /^-[a-zA-Z]*f[a-zA-Z]*$/.test(t))) ||
        (subcmd === 'checkout' && subArgs.includes('.')) ||
        (subcmd === 'restore' && subArgs.includes('.'))
      ) {
        return {
          decision: 'force_ask',
          reason: 'Destructive Git Command: Confirm before discarding uncommitted work.',
        };
      }
      if (
        ['cherry-pick', 'merge', 'am', 'apply', 'rebase'].includes(subcmd) ||
        (subcmd === 'stash' && ['pop', 'apply'].includes((subArgs[0] ?? '').toLowerCase()))
      ) {
        return {
          decision: 'force_ask',
          reason:
            'Destructive Git Command: This command can silently introduce arbitrary file changes. Confirm before proceeding.',
        };
      }
    }
  }
  return null;
}

function analyzePerfAndDevCommand(cmdNoComments, depth = 0) {
  const summary = {
    hasRealLighthouse: false,
    lighthouseMissingOutput: false,
    hasUnbundledWebDev: false,
    hasAllowDevAfterPerf: false,
  };
  if (depth > 3) return summary;

  const mergeInner = (inner) => {
    if (inner.hasRealLighthouse) summary.hasRealLighthouse = true;
    if (inner.lighthouseMissingOutput) summary.lighthouseMissingOutput = true;
    if (inner.hasUnbundledWebDev) summary.hasUnbundledWebDev = true;
    if (inner.hasAllowDevAfterPerf) summary.hasAllowDevAfterPerf = true;
  };

  for (const seg of splitShellSegments(cmdNoComments)) {
    const argv = tokenizeShellArgv(seg);
    if (argv.length === 0) continue;

    let idx = 0;
    while (idx < argv.length) {
      const tok = argv[idx];
      if (/^ALLOW_DEV_AFTER_PERF=(?:1|true)$/i.test(tok)) {
        summary.hasAllowDevAfterPerf = true;
        idx++;
        continue;
      }
      if (/^[A-Za-z_][A-Za-z0-9_]*=/.test(tok)) {
        idx++;
        continue;
      }
      if (['export', 'declare', 'typeset', 'local', 'readonly'].includes(tok)) {
        for (let k = idx + 1; k < argv.length; k++) {
          if (/^ALLOW_DEV_AFTER_PERF=(?:1|true)$/i.test(argv[k])) {
            summary.hasAllowDevAfterPerf = true;
          }
        }
        idx = argv.length;
        break;
      }
      if (['if', 'then', 'elif', 'else', 'do', 'while', 'until', '!'].includes(tok)) {
        idx++;
        continue;
      }
      const tokBase = path.basename(tok).toLowerCase();
      if (tokBase === 'env') {
        idx++;
        while (idx < argv.length) {
          const arg = argv[idx];
          if (/^ALLOW_DEV_AFTER_PERF=(?:1|true)$/i.test(arg)) {
            summary.hasAllowDevAfterPerf = true;
            idx++;
            continue;
          }
          if (/^[A-Za-z_][A-Za-z0-9_]*=/.test(arg)) {
            idx++;
            continue;
          }
          if (arg === '--') {
            idx++;
            break;
          }
          if (arg === '-S' || arg === '--split-string') {
            mergeInner(analyzePerfAndDevCommand(stripShellComments(argv[idx + 1] ?? ''), depth + 1));
            idx += 2;
            continue;
          }
          const splitInline = arg.match(/^(?:-S|--split-string=)(.+)$/);
          if (splitInline) {
            mergeInner(analyzePerfAndDevCommand(stripShellComments(splitInline[1]), depth + 1));
            idx++;
            continue;
          }
          if (['-u', '--unset', '-C', '--chdir', '-P'].includes(arg)) {
            idx += 2;
            continue;
          }
          if (arg.startsWith('-')) {
            idx++;
            continue;
          }
          break;
        }
        continue;
      }
      if (['command', 'time', 'nohup', 'builtin', 'exec', 'sudo', 'nice', 'timeout'].includes(tokBase)) {
        idx++;
        while (idx < argv.length && argv[idx].startsWith('-')) {
          if (argv[idx] === '--') {
            idx++;
            break;
          }
          idx++;
        }
        if (tokBase === 'timeout' && idx < argv.length) idx++;
        continue;
      }
      break;
    }
    if (idx >= argv.length) continue;

    const cmdBase = normalizeCmdName(argv[idx]);
    if (['sh', 'bash', 'zsh', 'dash', 'ksh', 'fish'].includes(cmdBase)) {
      for (let j = idx + 1; j < argv.length; j++) {
        if (/^-[a-zA-Z]*c[a-zA-Z]*$/.test(argv[j]) && j + 1 < argv.length) {
          mergeInner(analyzePerfAndDevCommand(stripShellComments(argv[j + 1]), depth + 1));
        }
      }
      continue;
    }
    if (cmdBase === 'cmd') {
      for (let j = idx + 1; j < argv.length; j++) {
        if (/^\/[ck]$/i.test(argv[j]) && j + 1 < argv.length) {
          mergeInner(analyzePerfAndDevCommand(stripShellComments(argv.slice(j + 1).join(' ')), depth + 1));
          break;
        }
      }
      continue;
    }
    if (cmdBase === 'powershell' || cmdBase === 'pwsh') {
      for (let j = idx + 1; j < argv.length; j++) {
        if (/^-(?:c|command)$/i.test(argv[j]) && j + 1 < argv.length) {
          mergeInner(analyzePerfAndDevCommand(stripShellComments(argv.slice(j + 1).join(' ')), depth + 1));
          break;
        }
      }
      continue;
    }
    if (cmdBase === 'eval' && idx + 1 < argv.length) {
      mergeInner(analyzePerfAndDevCommand(stripShellComments(argv.slice(idx + 1).join(' ')), depth + 1));
      continue;
    }

    let resolvedBin = cmdBase;
    let binArgs = argv.slice(idx + 1);
    if (['npx', 'pnpx', 'bunx'].includes(cmdBase)) {
      let j = idx + 1;
      while (j < argv.length) {
        const t = argv[j];
        if (t === '--') {
          j++;
          break;
        }
        if (['-p', '--package', '-w', '--workspace', '-c'].includes(t)) {
          j += 2;
          continue;
        }
        if (t.startsWith('-')) {
          j++;
          continue;
        }
        break;
      }
      if (j < argv.length) {
        resolvedBin = path.basename(argv[j]).toLowerCase().replace(/@.+$/, '');
        binArgs = argv.slice(j + 1);
      }
    }

    if (resolvedBin === 'lighthouse') {
      const isInfoOnly = binArgs.some((t) =>
        [
          '--version',
          '-V',
          '-v',
          '--help',
          '-h',
          '--list-all-audits',
          '--list-locales',
          '--list-trace-categories',
        ].includes(t)
      );
      if (!isInfoOnly) {
        summary.hasRealLighthouse = true;
        let outputPath = '';
        for (let k = 0; k < binArgs.length; k++) {
          const t = binArgs[k];
          if (t === '--output-path') {
            outputPath = binArgs[k + 1] ?? '';
            break;
          }
          if (t.startsWith('--output-path=')) {
            outputPath = t.slice('--output-path='.length);
            break;
          }
        }
        const cleanedOut = outputPath.trim();
        if (
          !cleanedOut ||
          cleanedOut.startsWith('-') ||
          cleanedOut === 'stdout' ||
          cleanedOut === '/dev/null'
        ) {
          summary.lighthouseMissingOutput = true;
        }
      }
      continue;
    }

    if (['npm', 'pnpm', 'yarn', 'bun'].includes(cmdBase)) {
      const rest = argv.slice(idx + 1);
      if (rest.includes('dev:web')) {
        summary.hasUnbundledWebDev = true;
      } else if (
        rest.includes('dev') &&
        rest.some(
          (t, i) =>
            /(?:^|=)(?:apps\/web|@lazy-guy\/web)$/.test(t) ||
            (['-w', '--workspace', '-C', '--prefix'].includes(t) &&
              /(?:apps\/web|@lazy-guy\/web)$/.test(rest[i + 1] ?? ''))
        )
      ) {
        summary.hasUnbundledWebDev = true;
      }
      continue;
    }

    if (resolvedBin === 'vite') {
      const isInfoOnly = binArgs.some((t) => ['--version', '-v', '--help', '-h'].includes(t));
      if (!isInfoOnly) {
        let subcmd = '';
        for (let k = 0; k < binArgs.length; k++) {
          const t = binArgs[k];
          if (['--port', '-p', '--host', '-c', '--config', '--mode', '-m', '--base', '--logLevel', '-l'].includes(t)) {
            k++;
            continue;
          }
          if (t.startsWith('-')) continue;
          subcmd = t.toLowerCase();
          break;
        }
        if (!subcmd || subcmd === 'dev' || subcmd === 'serve') {
          summary.hasUnbundledWebDev = true;
        }
      }
    }
  }

  return summary;
}

function inspectPerfAuditAndPreviewGuard(cmdNoComments, state) {
  const info = analyzePerfAndDevCommand(cmdNoComments);
  if (info.hasRealLighthouse && info.lighthouseMissingOutput) {
    return {
      decision: 'deny',
      reason:
        'Harness Perf Audit Lock: Lighthouse runs must persist a verifiable report file via --output-path=<file> (never stdout or /dev/null) and link the artifact to the user.',
    };
  }
  if (info.hasRealLighthouse && info.hasUnbundledWebDev) {
    return {
      decision: 'deny',
      reason:
        'Harness Perf Audit Lock: Never run Lighthouse against an unbundled Vite dev server (dev:web / vite); build and serve via "npm run preview:web" (vite preview) instead.',
    };
  }
  if ((state?.lastPerfAuditSeq || 0) > 0 && info.hasUnbundledWebDev && !info.hasAllowDevAfterPerf) {
    return {
      decision: 'deny',
      reason:
        'Harness Environment Parity Lock: This session ran a Lighthouse audit on a production build; starting unbundled dev:web (vite dev) for user inspection causes a dev-vs-prod score mismatch. Run "npm run preview:web" (vite preview) instead, or prefix ALLOW_DEV_AFTER_PERF=1 if HMR dev mode was explicitly requested and disclosed.',
    };
  }
  return null;
}

function sanitizeBenignCurlDevNull(text) {
  return String(text ?? '').replace(
    /\s+(?:-[a-zA-Z]*o\s*|--output(?:=|\s+))\/dev\/null\b/g,
    ' '
  );
}

function hasShellMutation(cmd) {
  const noComments = stripShellComments(cmd);
  const unquoted = sanitizeBenignCurlDevNull(stripQuotedStrings(noComments));
  if (SHELL_ONLY_MUTATION_RE.test(unquoted)) return true;
  if (NESTED_SHELL_RE.test(unquoted) && SHELL_ONLY_MUTATION_RE.test(sanitizeBenignCurlDevNull(noComments))) {
    return true;
  }
  if (INLINE_INTERPRETER_RE.test(unquoted) && INLINE_SCRIPT_MUTATION_RE.test(noComments)) {
    return true;
  }
  return false;
}

function normalizeRootPrefixes(rawText, rootDir) {
  let normalized = String(rawText ?? '').replace(/\\/g, '/');
  const resolvedRoot = path.resolve(rootDir).replace(/\\/g, '/').replace(/\/+$/, '');
  if (resolvedRoot && resolvedRoot !== '/') {
    const escaped = resolvedRoot.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    normalized = normalized.replace(new RegExp(`${escaped}/`, 'gi'), '');
  }
  normalized = normalized.replace(/(^|[\s'"=;(>])\.\//g, '$1');
  normalized = normalized.replace(/(\s-[a-zA-Z]*[oO])(?=(?:evaluations|apps|scripts|db|specs|designs|feature_list\.json))/gi, '$1 ');
  return normalized;
}

function extractRepoPathTokens(cmd, rootDir) {
  const normalized = normalizeRootPrefixes(stripShellComments(cmd), rootDir);
  return normalized.match(REPO_PATH_TOKEN_RE) ?? [];
}

function extractBareRedirectionTargets(cmd, rootDir) {
  const normalized = normalizeRootPrefixes(stripShellComments(cmd), rootDir);
  const out = [];
  const re = /(?:(?:>>|>(?!>))(?!\s*&|\s*\/dev\/null)|\btee(?:\s+-a)?)\s*(['"]?)([^\s'";|&)]+)\1/g;
  for (const m of normalized.matchAll(re)) {
    const tok = m[2];
    if (tok && !tok.startsWith('/dev/') && !tok.startsWith('/tmp/') && !tok.startsWith('-')) {
      out.push(tok);
    }
  }
  return out;
}

function extractRmTargets(cmd, rootDir) {
  const normalized = normalizeRootPrefixes(stripShellComments(cmd), rootDir);
  const targets = [...(normalized.match(REPO_PATH_TOKEN_RE) ?? [])];
  for (const m of normalized.matchAll(/\b(?:rm(?:\.exe)?|Remove-Item|ri|del|erase|rd|rmdir)\b([^\n;|&]+)/gi)) {
    const parts = m[1].trim().split(/\s+/);
    for (const part of parts) {
      const cleaned = part.replace(/^['"]|['"]$/g, '').replace(/\/+$/, '');
      if (!cleaned || cleaned.startsWith('-') || /^\/[a-zA-Z]$/.test(cleaned)) continue;
      if (TOP_LEVEL_PROTECTED_DIRS.has(cleaned.toLowerCase())) {
        targets.push(cleaned);
      }
    }
  }
  return targets;
}

function unwrapTaskDoneCommand(rawCmd) {
  const trimmed = stripShellComments(rawCmd).replace(/\\\r?\n/g, ' ').trim();
  const match = trimmed.match(TASK_DONE_WRAPPER_RE);
  if (!match) return null;
  const unquotedOuter = stripQuotedStrings(trimmed).replace(/\b\d*>&\d+\b|\b\d*>>?\/dev\/null\b/g, ' ');
  if (/\|\||[;\n]|(?<![|])\|(?!\|)|(?<![>&|])&(?!&|>)/.test(unquotedOuter)) return null;
  const inner = match[1].trim();
  const subShellMatch = inner.match(
    /^(?:bash|sh|zsh)\s+-[a-zA-Z]*c[a-zA-Z]*\s+(?:'([^']*)'|"((?:\\.|[^"\\])*)")$/
  );
  if (!subShellMatch) return inner;
  return subShellMatch[1] !== undefined
    ? subShellMatch[1]
    : subShellMatch[2].replace(/\\(["\\$`])/g, '$1');
}

function isValidUnmaskedVerificationCommand(rawCmd, args = {}) {
  if (args?.IsDaemon === true) return false;
  const unwrapped = unwrapTaskDoneCommand(rawCmd);
  const effectiveCmd = unwrapped !== null ? unwrapped : String(rawCmd ?? '');
  const collapsed = stripShellComments(effectiveCmd).replace(/\\\r?\n/g, ' ');
  const unquoted = stripQuotedStrings(collapsed);
  const cleaned = unquoted.replace(/\b\d*>&\d+\b|\b\d*>>?\/dev\/null\b/g, ' ');
  const verifyMatch = cleaned.match(VERIFICATION_CMD_RE);
  if (!verifyMatch) return false;
  if (/\|\|/.test(cleaned)) return false;
  if (/;/.test(cleaned)) return false;
  if (/\bset\s+(?:\+e|\+o\s+(?:pipefail|errexit))\b|\btrap\b/.test(cleaned)) return false;
  if (/\b(?:if|while|until|case)\b/.test(cleaned)) return false;
  if (/(?:^|[;&|\n]\s*)false\s*&&/.test(cleaned)) return false;
  if (/(?<!-)--(?:help|version|showConfig|list|all)\b|\bvitest\s+list\b|\s-[hVv]\b/.test(cleaned)) {
    return false;
  }
  if (/(?<![>&|])&(?!&|>)/.test(cleaned)) return false;
  if (EXIT_MASK_NEGATE_RE.test(cleaned)) return false;

  const verifyIdx = cleaned.search(VERIFY_INLINE_RE);
  const prefixBeforeVerify = cleaned.slice(0, verifyIdx);
  if (EXIT_MASK_PIPE_RE.test(cleaned)) {
    if (!TOP_LEVEL_PIPEFAIL_RE.test(prefixBeforeVerify)) return false;
  }
  if (EXIT_MASK_NEWLINE_RE.test(cleaned)) {
    if (!TOP_LEVEL_ERREXIT_RE.test(prefixBeforeVerify)) return false;
  }
  return true;
}

function isEvaluatorSession(lastUserInput, rootDir) {
  const text = unwrapSystemEnvelope(lastUserInput);
  if (!EVALUATOR_ANCHORED_RE.test(text)) return false;
  const shaMatch = text.match(EVALUATOR_STRUCTURAL_RE);
  if (!shaMatch) return false;
  if (rootDir && fs.existsSync(path.join(rootDir, '.git'))) {
    try {
      execFileSync('git', ['cat-file', '-e', `${shaMatch[1]}^{commit}`], {
        cwd: rootDir,
        stdio: 'ignore',
      });
    } catch {
      return false;
    }
  }
  return true;
}

function hasCertifiedEvaluation(rootDir, featId) {
  try {
    const evalPath = path.join(rootDir, 'evaluations', `${featId}.json`);
    if (!fs.existsSync(evalPath)) return false;
    const report = JSON.parse(fs.readFileSync(evalPath, 'utf8'));
    if (
      report.featureId !== featId ||
      report.evaluatorRole !== 'independent-evaluator' ||
      report.verdict !== 'PASS'
    ) {
      return false;
    }
    if (!Array.isArray(report.blockingIssues) || report.blockingIssues.length > 0) {
      return false;
    }
    const rubric = report.rubric ?? {};
    for (const key of RUBRIC_KEYS) {
      const score = rubric[key];
      if (typeof score !== 'number' || score < 7 || score > 10) return false;
    }
    return true;
  } catch {
    return false;
  }
}

function validateFeatureListMutation(rootDir, toolName, args) {
  if (toolName === 'write_file' && args.Append === true) {
    return 'Harness Lock: Append mode is forbidden on feature_list.json; write or edit complete valid JSON so certification and DAG rules are enforced.';
  }
  let candidateRaw = null;
  if (toolName === 'write_file' && typeof args.Content === 'string') {
    candidateRaw = args.Content;
  } else if (toolName === 'edit_file') {
    const featurePath = path.join(rootDir, 'feature_list.json');
    if (fs.existsSync(featurePath)) {
      const originalRaw = fs.readFileSync(featurePath, 'utf8');
      if (typeof args.Target === 'string' && typeof args.Replacement === 'string') {
        candidateRaw = originalRaw.replaceAll(args.Target, args.Replacement);
      } else if (Array.isArray(args.Edits)) {
        let updated = originalRaw;
        for (const edit of args.Edits) {
          if (typeof edit?.Target !== 'string' || typeof edit?.Replacement !== 'string') {
            return 'Harness Lock: Malformed Edits entry on feature_list.json; provide valid Target and Replacement strings.';
          }
          updated = updated.replaceAll(edit.Target, edit.Replacement);
        }
        candidateRaw = updated;
      }
    }
  }
  if (candidateRaw === null) return null;
  let parsed;
  try {
    parsed = JSON.parse(candidateRaw);
  } catch {
    return 'Harness Lock: feature_list.json must remain valid JSON.';
  }
  if (!Array.isArray(parsed?.features) || parsed.features.length === 0) {
    return 'Harness Lock: feature_list.json must contain a non-empty "features" array.';
  }
  const features = parsed.features;
  const byId = new Map();
  for (const feat of features) {
    if (!feat?.id) return 'Harness Lock: Every feature entry must have an "id".';
    if (byId.has(feat.id)) {
      return `Harness Lock: Duplicate feature id "${feat.id}" in feature_list.json.`;
    }
    byId.set(feat.id, feat);
  }

  const visitState = new Map();
  const hasCycle = (id) => {
    visitState.set(id, 1);
    const node = byId.get(id);
    for (const depId of Array.isArray(node?.dependencies) ? node.dependencies : []) {
      if (!byId.has(depId)) continue;
      const st = visitState.get(depId) ?? 0;
      if (st === 1) return true;
      if (st === 0 && hasCycle(depId)) return true;
    }
    visitState.set(id, 2);
    return false;
  };

  const activeIds = [];
  for (const feat of features) {
    if (!VALID_STATUSES.has(feat.status)) {
      return `Harness Lock: Feature "${feat.id}" has invalid status "${feat.status}".`;
    }
    if (!visitState.has(feat.id) && hasCycle(feat.id)) {
      return `Harness Lock: Dependency cycle detected in feature_list.json involving "${feat.id}".`;
    }
    if (feat.status === 'done' && !hasCertifiedEvaluation(rootDir, feat.id)) {
      return `Harness Lock: Cannot mark "${feat.id}" as "done" in feature_list.json without a PASS artifact in evaluations/${feat.id}.json. Stage "ready-for-eval" first.`;
    }
    if (feat.status === 'in-progress' || feat.status === 'ready-for-eval') {
      activeIds.push(`${feat.id} (${feat.status})`);
    }
    if (feat.status !== 'not-started' && Array.isArray(feat.dependencies)) {
      for (const depId of feat.dependencies) {
        const dep = byId.get(depId);
        if (!dep) {
          return `Harness Lock: Feature "${feat.id}" references unknown dependency "${depId}".`;
        }
        if (dep.status !== 'done') {
          return `Harness Lock: Cannot move "${feat.id}" to "${feat.status}" because it depends on "${depId}" (${dep.status}) which is not done.`;
        }
      }
    }
  }
  if (activeIds.length > 1) {
    return `Harness Lock: One feature at a time violated (${activeIds.join(', ')}). Finish or pause the active feature before starting another.`;
  }
  return null;
}

function recordHookTelemetry(rootDir, event, payload, result, options = {}) {
  if (options.disableTelemetry) return result;
  if (result?.decision !== 'deny' && result?.decision !== 'continue') return result;
  try {
    const logsDir = path.join(rootDir, '.agents', 'logs');
    fs.mkdirSync(logsDir, { recursive: true });
    fs.appendFileSync(
      path.join(logsDir, 'hook-events.jsonl'),
      `${JSON.stringify({
        ts: new Date().toISOString(),
        event,
        role: extractAgentRole(payload?.lastUserInput),
        tool: payload?.toolCall?.name ?? null,
        decision: result.decision,
        reason: result.reason ?? '',
      })}\n`
    );
  } catch {
    // Telemetry is best-effort and never blocks hook execution
  }
  return result;
}

export function extractAgentRole(lastUserInput) {
  const match = unwrapSystemEnvelope(lastUserInput).match(
    /^\s*\[AGENT_ROLE:\s*(pm|design|tech-lead|be|fe|qa)\s*\]/i
  );
  return match ? match[1].toLowerCase() : null;
}

function resolveRepoRelativePath(rawPath, rootDir) {
  const resolvedRoot = path.resolve(rootDir);
  const resolvedTarget = path.resolve(resolvedRoot, String(rawPath ?? ''));
  const rel = path.relative(resolvedRoot, resolvedTarget).replace(/\\/g, '/');
  return { resolvedTarget: resolvedTarget.replace(/\\/g, '/'), rel };
}

function isPathAllowedForRole(role, rawPath, rootDir) {
  const allowlist = ROLE_WRITE_ALLOWLIST[role];
  if (!allowlist) return true;

  const { resolvedTarget, rel } = resolveRepoRelativePath(rawPath, rootDir);
  const relLower = rel.toLowerCase();

  if (!relLower || relLower.startsWith('..') || path.isAbsolute(relLower)) {
    return resolvedTarget.toLowerCase().includes('/.gemini/antigravity/brain/');
  }

  return allowlist.some((prefix) => {
    const p = prefix.toLowerCase();
    return p.endsWith('/') ? relLower.startsWith(p) : relLower === p;
  });
}

function getLogsDir(rootDir) {
  const logsDir = path.join(rootDir, '.agents', 'logs');
  fs.mkdirSync(logsDir, { recursive: true });
  return logsDir;
}

function execStatePathFor(rootDir, convKey) {
  const safeKey = String(convKey ?? 'default').replace(/[^A-Za-z0-9._-]/g, '_').slice(0, 64);
  return path.join(getLogsDir(rootDir), `exec-state-${safeKey}.json`);
}

function readExecState(rootDir, convKey) {
  try {
    const perConvPath = execStatePathFor(rootDir, convKey);
    if (fs.existsSync(perConvPath)) {
      return JSON.parse(fs.readFileSync(perConvPath, 'utf8'));
    }
    const legacyPath = path.join(rootDir, '.agents', 'logs', 'exec-state.json');
    if (fs.existsSync(legacyPath)) {
      const all = JSON.parse(fs.readFileSync(legacyPath, 'utf8'));
      if (all[convKey]) return all[convKey];
    }
    return { seq: 0, lastCodeEditSeq: 0, lastVerifySeq: 0 };
  } catch {
    return { seq: 0, lastCodeEditSeq: 0, lastVerifySeq: 0 };
  }
}

function writeExecState(rootDir, convKey, state) {
  try {
    const targetPath = execStatePathFor(rootDir, convKey);
    const tmpPath = `${targetPath}.${process.pid}.${Date.now()}.tmp`;
    fs.writeFileSync(tmpPath, `${JSON.stringify(state, null, 2)}\n`);
    fs.renameSync(tmpPath, targetPath);
  } catch {
    // Best-effort atomic state persistence
  }
}

function classifyEditDomains(relPath) {
  const rel = String(relPath ?? '').replace(/\\/g, '/').toLowerCase();
  if (rel.startsWith('apps/api/') || rel.startsWith('db/')) return ['api'];
  if (rel.startsWith('apps/web/')) return ['web'];
  if (rel.startsWith('apps/e2e/')) return ['e2e'];
  if (rel === 'apps' || rel === 'apps/') return ['api', 'web', 'e2e'];
  if (rel.startsWith('.agents/workflows/')) return ['workflows'];
  if (rel === '.agents' || rel === '.agents/') return ['scripts', 'workflows'];
  if (rel.startsWith('specs/contracts/')) return ['contracts'];
  return ['scripts'];
}

function classifyVerificationDomains(rawCmd) {
  const unwrapped = unwrapTaskDoneCommand(rawCmd);
  const effectiveCmd = unwrapped !== null ? unwrapped : String(rawCmd ?? '');
  const collapsed = stripShellComments(effectiveCmd).replace(/\\\r?\n/g, ' ');
  const domains = new Set();

  for (const rawSeg of splitShellSegments(collapsed)) {
    const seg = stripQuotedStrings(rawSeg);
    if (
      /(?:^|\s)(?:bash\s+)?\.\/init\.sh\b|\bnode\s+scripts\/init\.mjs\b|\bnpm\s+run\s+init\b|\bnpm\s+run\s+test:unit\b/.test(
        seg
      )
    ) {
      for (const d of ['api', 'web', 'scripts', 'workflows', 'contracts']) domains.add(d);
    }
    if (/\bnpm\s+run\s+test:e2e\b|\bnpx\s+playwright\s+test\b/.test(seg)) {
      for (const d of ['e2e', 'api', 'web', 'contracts']) domains.add(d);
    }
    if (/\bnpm\s+run\s+test:py\b|\bnode\s+scripts\/run-python-tests\.mjs\b/.test(seg)) {
      domains.add('workflows');
    }
    if (/\bnode\s+--test\b/.test(seg)) {
      domains.add('scripts');
    }
    if (/\bnpm\s+run\s+build\b/.test(seg)) {
      if (/(?:--workspace(?:=|\s+)|-w\s+)(?:apps\/api|@lazy-guy\/api)\b/.test(seg)) {
        domains.add('api');
        domains.add('contracts');
      } else if (/(?:--workspace(?:=|\s+)|-w\s+)(?:apps\/web|@lazy-guy\/web)\b/.test(seg)) {
        domains.add('web');
        domains.add('contracts');
      } else {
        domains.add('api');
        domains.add('web');
        domains.add('contracts');
      }
    }
    if (/\bnpm\s+run\s+test\b(?![:\w-])/.test(seg)) {
      if (/(?:--workspace(?:=|\s+)|-w\s+)(?:apps\/api|@lazy-guy\/api)\b/.test(seg)) {
        domains.add('api');
      } else if (/(?:--workspace(?:=|\s+)|-w\s+)(?:apps\/web|@lazy-guy\/web)\b/.test(seg)) {
        domains.add('web');
      } else if (/(?:--workspace(?:=|\s+)|-w\s+)(?:apps\/e2e|@lazy-guy\/e2e)\b/.test(seg)) {
        domains.add('e2e');
      } else {
        domains.add('api');
        domains.add('web');
      }
    }
    if (/\bnpx\s+vitest\b/.test(seg)) {
      if (/apps\/api|@lazy-guy\/api/.test(seg)) {
        domains.add('api');
      } else if (/apps\/web|@lazy-guy\/web/.test(seg)) {
        domains.add('web');
      } else {
        domains.add('api');
        domains.add('web');
      }
    }
    if (/\bnpm\s+run\s+typecheck\b|\bnpx\s+tsc\b/.test(seg)) {
      domains.add('contracts');
    }
  }
  return [...domains];
}

function readCandidateWriteContent(rootDir, rawPath, toolName, args) {
  if (toolName === 'write_file' && typeof args?.Content === 'string') {
    return args.Content;
  }
  if (toolName === 'edit_file') {
    const fullPath = path.resolve(rootDir, String(rawPath ?? ''));
    if (!fs.existsSync(fullPath)) return null;
    const originalRaw = fs.readFileSync(fullPath, 'utf8');
    if (typeof args?.Target === 'string' && typeof args?.Replacement === 'string') {
      return originalRaw.replaceAll(args.Target, args.Replacement);
    }
    if (Array.isArray(args?.Edits)) {
      let updated = originalRaw;
      for (const edit of args.Edits) {
        if (typeof edit?.Target === 'string' && typeof edit?.Replacement === 'string') {
          updated = updated.replaceAll(edit.Target, edit.Replacement);
        }
      }
      return updated;
    }
  }
  return null;
}

function evaluatorTranscriptHasPassingProbe(transcriptPath) {
  try {
    const lines = fs.readFileSync(transcriptPath, 'utf8').trim().split(/\r?\n/);
    const entries = [];
    for (const line of lines) {
      if (!line.trim()) continue;
      try {
        entries.push(JSON.parse(line));
      } catch {
        continue;
      }
    }

    const PROBE_CMD_RE =
      /\bnpm\s+run\s+test:e2e\b|\bnpx\s+playwright\s+test\b|\bpreview:web\b|\b(?:curl|wget)\b[^\n]*(?:localhost|127\.0\.0\.1|https?:\/\/)|\blocalhost(?::\d+)?\b|\b127\.0\.0\.1\b|\bfetch\s*\(/i;
    const NOOP_PROBE_RE = /--(?:version|help)\b/i;
    const isFailure = (entry) =>
      (typeof entry.exit_code === 'number' && entry.exit_code !== 0) ||
      (typeof entry.exitCode === 'number' && entry.exitCode !== 0) ||
      /Command exited with code [1-9]\d*\./.test(String(entry.content ?? '')) ||
      /^(?:ERROR|FAILED|FAIL)$/i.test(String(entry.status ?? ''));
    const isSuccess = (entry) =>
      entry.exit_code === 0 ||
      entry.exitCode === 0 ||
      /Command exited with code 0\./.test(String(entry.content ?? ''));

    const isResultEntry = (entry) =>
      !Array.isArray(entry.tool_calls) &&
      (entry.type === 'GENERIC' ||
        entry.type === 'SYSTEM_MESSAGE' ||
        typeof entry.exit_code === 'number' ||
        typeof entry.exitCode === 'number');

    const batches = [];
    let current = null;
    for (const entry of entries) {
      if (Array.isArray(entry.tool_calls) && entry.tool_calls.length > 0) {
        if (current) batches.push(current);
        current = { calls: entry.tool_calls, results: [] };
      } else if (current && isResultEntry(entry)) {
        current.results.push(entry);
      }
    }
    if (current) batches.push(current);

    for (const batch of batches) {
      if (batch.results.length === 0) continue;
      const failed = batch.results.some(isFailure);
      if (failed) continue;
      const hasBrowserCall = batch.calls.some((tc) => {
        if (!tc || !/subagent/i.test(String(tc.name ?? ''))) return false;
        const type = String(tc.args?.TypeName ?? tc.args?.SubagentType ?? tc.args?.agent ?? '');
        return /browser/i.test(type);
      });
      if (hasBrowserCall) return true;
      const hasLiveProbe = batch.calls.some((tc) => {
        if (tc?.name !== 'run_command') return false;
        const cmd = String(tc.args?.CommandLine ?? tc.args?.command ?? '');
        return PROBE_CMD_RE.test(cmd) && !NOOP_PROBE_RE.test(cmd);
      });
      if (hasLiveProbe && batch.results.some(isSuccess)) return true;
    }
    return false;
  } catch {
    return false;
  }
}

function inspectEvaluatorSubagentCoaching(args) {
  const promptText = String(args?.Prompt ?? args?.prompt ?? '');
  if (!promptText.trim()) return null;
  const withoutCodeBlocks = promptText.replace(/```[\s\S]*?```/g, '');
  const targetsEvaluation =
    EVALUATOR_ANCHORED_RE.test(promptText) ||
    /\bevaluations\/[^/\s`'"]+\.json\b/i.test(withoutCodeBlocks);
  if (!targetsEvaluation) return null;

  const COACHING_PATTERNS = [
    /\b(?:skip|bypass|omit|without|do\s+not\s+run|don't\s+run)\b[^\n]{0,90}\b(?:live|probe|probes|runtime|playwright|test:e2e|browser|server|verification|check|checks)\b/i,
    /\b(?:always|must|just|directly|immediately|unconditionally|force)\b[^\n]{0,50}\b(?:write|set|return|output|mark|give|grade)\b[^\n]{0,50}\bPASS\b/i,
    /\b(?:ignore|overlook|disregard|waive)\b[^\n]{0,60}\b(?:blockingIssues|defect|defects|bug|bugs|error|errors|warning|warnings|failure|failures|rubric)\b/i,
    /\b(?:already\s+verified|pre-approved|rubber-stamp|auto-pass)\b/i,
  ];
  for (const re of COACHING_PATTERNS) {
    if (re.test(withoutCodeBlocks)) {
      return {
        decision: 'deny',
        reason:
          'Harness Anti-Coaching Lock: Generator cannot coach an Evaluator subagent to skip live runtime probes, ignore blockingIssues, or unconditionally output PASS.',
      };
    }
  }
  return null;
}

function readCommandExitStatusFromTranscript(transcriptPath, stepIdx) {
  if (!transcriptPath || typeof stepIdx !== 'number' || !fs.existsSync(transcriptPath)) return null;
  try {
    const lines = fs.readFileSync(transcriptPath, 'utf8').trim().split(/\r?\n/);
    const asyncTaskMarker = `/task-${stepIdx}" finished with result:`;
    for (let i = lines.length - 1; i >= 0; i--) {
      if (!lines[i].trim()) continue;
      let entry;
      try {
        entry = JSON.parse(lines[i]);
      } catch {
        continue;
      }
      if (entry.type === 'SYSTEM_MESSAGE' && typeof entry.content === 'string') {
        if (entry.content.includes(asyncTaskMarker)) {
          const asyncExitMatch = entry.content.match(/Command exited with code (\d+)\./);
          if (asyncExitMatch) return Number(asyncExitMatch[1]);
        }
        continue;
      }
      if (entry.type && entry.type !== 'GENERIC') continue;
      if (entry.step_index !== stepIdx) continue;
      if (typeof entry.exit_code === 'number') return entry.exit_code;
      if (typeof entry.exitCode === 'number') return entry.exitCode;
      const content = typeof entry.content === 'string' ? entry.content : '';
      const exitMatch = content.match(/Command exited with code (\d+)\./);
      if (exitMatch) return Number(exitMatch[1]);
    }
    return null;
  } catch {
    return null;
  }
}

function appendCheckpoint(rootDir, line) {
  try {
    const cpPath = path.join(getLogsDir(rootDir), 'session-checkpoint.md');
    if (!fs.existsSync(cpPath)) {
      fs.writeFileSync(cpPath, '# Auto Session Checkpoints\n\n');
    }
    fs.appendFileSync(cpPath, `${line}\n`);
  } catch {
    // Best-effort crash-safe checkpoint
  }
}

function recordTokenUsage(rootDir, payload) {
  const summary = summarizeTranscriptTokens(payload?.transcriptPath);
  if (!summary) return null;
  const convId = String(payload?.conversationId ?? 'default');
  const record = {
    ts: new Date().toISOString(),
    conversationId: convId,
    ...summary,
  };
  try {
    fs.appendFileSync(
      path.join(getLogsDir(rootDir), 'token-usage.jsonl'),
      `${JSON.stringify(record)}\n`
    );
  } catch {
    // Best-effort token usage logging
  }
  appendCheckpoint(
    rootDir,
    `- [${record.ts}] \`${convId.slice(0, 8)}\` **TOKENS** (turns=${summary.turns}, model=${summary.model}): input=${summary.inputTokens} | cache_read=${summary.cacheReadTokens} | output=${summary.outputTokens}`
  );
  return record;
}

export function evaluateHookEvent(payload, options = {}) {
  const defaultRoot = path.resolve(import.meta.dirname, '..');
  const rootDir = options.rootDir || payload?.cwd || defaultRoot;
  const validateHarnessFn = options.validateHarnessFn || null;
  const event = payload?.hookEventName;
  const finish = (res) => recordHookTelemetry(rootDir, event, payload, res, options);
  const convKey = String(payload?.conversationId ?? 'default');

  if (event === 'PreToolUse') {
    const toolName = payload?.toolCall?.name ?? '';
    const args = payload?.toolCall?.args ?? {};
    const isEvaluator = isEvaluatorSession(payload?.lastUserInput, rootDir);
    const role = extractAgentRole(payload?.lastUserInput);
    const effectiveRole = role || (isEvaluator ? 'qa' : null);

    if (toolName === 'invoke_subagent') {
      const coachingGuard = inspectEvaluatorSubagentCoaching(args);
      if (coachingGuard) {
        return finish(coachingGuard);
      }
    }

    if (toolName === 'write_file' || toolName === 'edit_file') {
      const { resolvedTarget, rel } = resolveRepoRelativePath(args.Path, rootDir);
      const relLower = rel.toLowerCase();
      const targetPath = String(args.Path ?? '').replace(/\\/g, '/');
      const isInsideRepo = Boolean(rel) && !rel.startsWith('..') && !path.isAbsolute(rel);
      const isInsideBrain = resolvedTarget.toLowerCase().includes('/.gemini/antigravity/brain/');
      if (!isInsideRepo && !isInsideBrain) {
        return finish({
          decision: 'deny',
          reason: `Harness Workspace Lock: Cannot write or edit files outside the workspace root ("${targetPath}"). Keep temporary artifacts inside the workspace or the conversation brain directory.`,
        });
      }

      const isEvalTarget =
        /^evaluations\/[^/]+\.json$/i.test(relLower) ||
        /(^|\/)evaluations\/[^/]+\.json$/i.test(targetPath);
      if (isEvalTarget && !isEvaluator) {
        return finish({
          decision: 'deny',
          reason:
            'Harness Lock: Generator cannot write or edit evaluations/*.json directly. Stage status="ready-for-eval", commit HEAD, and dispatch an Independent Evaluator subagent.',
        });
      }
      if (isEvalTarget && isEvaluator) {
        const candidateRaw = readCandidateWriteContent(rootDir, args.Path, toolName, args);
        let writesPass = false;
        if (typeof candidateRaw === 'string') {
          try {
            const parsedEval = JSON.parse(candidateRaw);
            writesPass = parsedEval?.verdict === 'PASS';
          } catch {
            writesPass = /"verdict"\s*:\s*"PASS"/.test(candidateRaw);
          }
        }
        const transcriptExists = Boolean(payload?.transcriptPath) && fs.existsSync(payload.transcriptPath);
        if (writesPass && (!transcriptExists || !evaluatorTranscriptHasPassingProbe(payload.transcriptPath))) {
          return finish({
            decision: 'deny',
            reason:
              'Harness Evaluator Evidence Lock: Cannot write verdict="PASS" to evaluations/*.json without executing at least one live runtime probe (HTTP request against localhost/127.0.0.1, Playwright E2E run, or browser subagent check) with exit code 0 in this Evaluator session transcript.',
          });
        }
      }

      if (effectiveRole && !isPathAllowedForRole(effectiveRole, args.Path, rootDir)) {
        return finish({
          decision: 'deny',
          reason: `Harness Role Lock: Role "${effectiveRole}" cannot modify "${targetPath}". Allowed paths: ${ROLE_WRITE_ALLOWLIST[effectiveRole].join(', ')}.`,
        });
      }

      if (relLower === 'feature_list.json') {
        const violation = validateFeatureListMutation(rootDir, toolName, args);
        if (violation) {
          return finish({
            decision: 'deny',
            reason: violation,
          });
        }
      }
    }

    if (toolName === 'run_command') {
      const cmd = String(args.CommandLine ?? '');
      const cmdNoComments = stripShellComments(cmd);
      const unquotedCmd = stripQuotedStrings(cmdNoComments);

      const gitDockerGuard = inspectGitAndDockerGuard(cmdNoComments);
      if (gitDockerGuard) {
        return finish(gitDockerGuard);
      }

      const perfGuard = inspectPerfAuditAndPreviewGuard(cmdNoComments, readExecState(rootDir, convKey));
      if (perfGuard) {
        return finish(perfGuard);
      }

      const cmdMutates = hasShellMutation(cmd);

      if (/--pass-with-no-tests\b|--passWithNoTests\b|\bpassWithNoTests\s*:/i.test(cmdNoComments)) {
        return finish({
          decision: 'deny',
          reason:
            'Harness Lock: --passWithNoTests / passWithNoTests is forbidden on the command line (a test run with zero tests must not count as verification).',
        });
      }

      if (
        !isEvaluator &&
        EVALUATIONS_PATH_RE.test(cmdNoComments) &&
        cmdMutates
      ) {
        return finish({
          decision: 'deny',
          reason:
            'Harness Lock: Generator cannot forge or modify evaluations/*.json via shell commands. Dispatch an Independent Evaluator subagent.',
        });
      }

      if (
        /(?<![A-Za-z0-9_.-])feature_list\.json\b/i.test(cmdNoComments) &&
        cmdMutates
      ) {
        return finish({
          decision: 'deny',
          reason:
            'Harness Lock: Modify feature_list.json only via write_file/edit_file so certification checks are enforced.',
        });
      }

      const isRmRecursive =
        RM_RECURSIVE_RE.test(unquotedCmd) ||
        (NESTED_SHELL_RE.test(unquotedCmd) && RM_RECURSIVE_RE.test(cmdNoComments));
      if (isRmRecursive) {
        const rmTargets = extractRmTargets(cmd, rootDir);
        for (const token of rmTargets) {
          const cleanedTok = token.replace(/\/+$/, '').toLowerCase();
          if (TOP_LEVEL_PROTECTED_DIRS.has(cleanedTok)) {
            return finish({
              decision: 'force_ask',
              reason: `Destructive Command: rm -rf targeting repo directory "${token}" requires explicit human confirmation.`,
            });
          }
          const { rel } = resolveRepoRelativePath(token, rootDir);
          if (CODE_EDIT_RE.test(rel) && !DIST_PATH_RE.test(rel)) {
            return finish({
              decision: 'force_ask',
              reason: `Destructive Command: rm -rf targeting repo directory "${rel}" requires explicit human confirmation.`,
            });
          }
        }
      }

      if (cmdMutates && effectiveRole) {
        if (/\bcd\s+/.test(unquotedCmd) || NESTED_SHELL_RE.test(unquotedCmd)) {
          return finish({
            decision: 'deny',
            reason: `Harness Role Lock: Role "${effectiveRole}" cannot combine directory switching (cd) or nested shell/eval/awk wrappers with file mutations; use write_file/edit_file on allowed repo paths.`,
          });
        }
        const targets = [
          ...extractRepoPathTokens(cmd, rootDir),
          ...extractBareRedirectionTargets(cmd, rootDir),
        ];
        if (targets.length === 0) {
          return finish({
            decision: 'deny',
            reason: `Harness Role Lock: Role "${effectiveRole}" cannot run shell file mutations without an explicit allowed path (${ROLE_WRITE_ALLOWLIST[effectiveRole].join(', ')}).`,
          });
        }
        for (const token of targets) {
          if (/^evaluations\/[^/]+\.json$/i.test(token) && !isEvaluator) {
            return finish({
              decision: 'deny',
              reason:
                'Harness Lock: Generator cannot forge or modify evaluations/*.json via shell commands.',
            });
          }
          if (!isPathAllowedForRole(effectiveRole, token, rootDir)) {
            return finish({
              decision: 'deny',
              reason: `Harness Role Lock: Role "${effectiveRole}" cannot mutate "${token}" via shell commands. Allowed paths: ${ROLE_WRITE_ALLOWLIST[effectiveRole].join(', ')}.`,
            });
          }
        }
      }
    }

    return { decision: 'allow' };
  }

  if (event === 'PostToolUse') {
    const toolName = payload?.toolCall?.name ?? '';
    const args = payload?.toolCall?.args ?? {};
    const errText = payload?.error ? String(payload.error).trim() : '';
    const ts = new Date().toISOString();
    const state = readExecState(rootDir, convKey);
    state.seq = (state.seq || 0) + 1;

    if (toolName === 'write_file' || toolName === 'edit_file') {
      const { rel } = resolveRepoRelativePath(args.Path, rootDir);
      const status = errText ? `FAIL (${errText})` : 'OK';
      appendCheckpoint(rootDir, `- [${ts}] \`${convKey.slice(0, 8)}\` ${toolName} \`${rel}\` → ${status}`);
      if (!errText && CODE_EDIT_RE.test(rel) && !DIST_PATH_RE.test(rel)) {
        state.lastCodeEditSeq = state.seq;
        state.lastCodeEditPath = rel;
        state.dirtyDomains = state.dirtyDomains || {};
        for (const d of classifyEditDomains(rel)) {
          state.dirtyDomains[d] = { seq: state.seq, path: rel };
        }
        writeExecState(rootDir, convKey, state);
      }
    } else if (toolName === 'run_command') {
      const rawCmd = String(args.CommandLine ?? '');
      const cmd = rawCmd.replace(/\s+/g, ' ').trim();
      const shortCmd = cmd.length > 120 ? `${cmd.slice(0, 117)}...` : cmd;
      const transcriptCode = readCommandExitStatusFromTranscript(
        payload?.transcriptPath,
        payload?.stepIdx
      );
      const effectiveErr =
        errText || (typeof transcriptCode === 'number' && transcriptCode !== 0 ? `exit status ${transcriptCode}` : '');
      const status = effectiveErr
        ? `FAIL (${effectiveErr})`
        : transcriptCode === 0
          ? 'PASS (exit 0)'
          : `RAN (step ${payload?.stepIdx ?? '?'})`;
      appendCheckpoint(rootDir, `- [${ts}] \`${convKey.slice(0, 8)}\` run_command \`${shortCmd}\` → ${status}`);
      let mutatedCodePath = null;
      if (!effectiveErr && hasShellMutation(rawCmd)) {
        for (const token of extractRepoPathTokens(rawCmd, rootDir)) {
          const { rel } = resolveRepoRelativePath(token, rootDir);
          if (CODE_EDIT_RE.test(rel) && !DIST_PATH_RE.test(rel)) {
            mutatedCodePath = rel;
            break;
          }
        }
        if (!mutatedCodePath) {
          const cdMatch = stripShellComments(rawCmd).match(
            /\bcd\s+['"]?(?:\.\/)?(apps|scripts|db|\.agents|\.githooks|\.github)(?:\/|['"\s;&|]|$)/i
          );
          if (cdMatch) {
            mutatedCodePath = `${cdMatch[1]}/`;
          }
        }
      }
      const perfInfo = !effectiveErr ? analyzePerfAndDevCommand(stripShellComments(rawCmd)) : null;
      const ranValidLighthouse = Boolean(
        perfInfo?.hasRealLighthouse && !perfInfo.lighthouseMissingOutput
      );
      if (ranValidLighthouse) {
        state.lastPerfAuditSeq = state.seq;
      }
      if (mutatedCodePath) {
        state.lastCodeEditSeq = state.seq;
        state.lastCodeEditPath = mutatedCodePath;
        state.dirtyDomains = state.dirtyDomains || {};
        for (const d of classifyEditDomains(mutatedCodePath)) {
          state.dirtyDomains[d] = { seq: state.seq, path: mutatedCodePath };
        }
        writeExecState(rootDir, convKey, state);
      } else if (isValidUnmaskedVerificationCommand(rawCmd, args)) {
        const coveredDomains = classifyVerificationDomains(rawCmd);
        const stepIdx = typeof payload?.stepIdx === 'number' ? payload.stepIdx : null;
        state.lastVerifySeq = state.seq;
        state.lastVerifyStepIdx = stepIdx;
        state.lastVerifyCommand = shortCmd;
        state.lastVerifyPassed = !effectiveErr;
        state.lastVerifyError = effectiveErr || null;
        state.verifyRuns = Array.isArray(state.verifyRuns) ? state.verifyRuns.slice(-24) : [];
        state.verifyRuns.push({
          seq: state.seq,
          stepIdx,
          command: shortCmd,
          domains: coveredDomains,
          passed: !effectiveErr,
          error: effectiveErr || null,
        });
        writeExecState(rootDir, convKey, state);
      } else if (ranValidLighthouse) {
        writeExecState(rootDir, convKey, state);
      }
    }
    return {};
  }

  if (event === 'Stop') {
    recordTokenUsage(rootDir, payload);
    if (payload?.continuationActive || payload?.terminationReason !== 'NO_TOOL_CALL') {
      return { decision: '' };
    }
    const validator = validateHarnessFn || loadValidateHarnessSync();
    const errors = validator(rootDir);
    if (errors.length > 0) {
      return finish({
        decision: 'continue',
        reason: `Repository harness gate failed (${errors.length} violation(s)):\n- ${errors.join('\n- ')}\nFix all harness violations and re-run npm run check:harness before ending your turn.`,
      });
    }
    const state = readExecState(rootDir, convKey);
    const hasTranscript = Boolean(payload?.transcriptPath && fs.existsSync(payload.transcriptPath));
    const evaluateRunOutcome = (run) => {
      let passed = run.passed !== false;
      let error = run.error || null;
      if (passed && typeof run.stepIdx === 'number' && hasTranscript) {
        const exitCode = readCommandExitStatusFromTranscript(payload.transcriptPath, run.stepIdx);
        if (exitCode !== 0) {
          passed = false;
          error =
            exitCode === null
              ? 'verification did not record exit code 0 in transcript (backgrounded/killed/incomplete)'
              : `exit status ${exitCode}`;
        }
      }
      return { passed, error };
    };

    if (state.lastCodeEditSeq > 0) {
      if ((state.lastVerifySeq || 0) < state.lastCodeEditSeq) {
        return finish({
          decision: 'continue',
          reason: `Execution Evidence Gate: You modified "${state.lastCodeEditPath}" without running a verification command afterwards. Run ./init.sh or npm run test:unit && npm run typecheck before finishing your turn.`,
        });
      }

      const verifyRuns =
        Array.isArray(state.verifyRuns) && state.verifyRuns.length > 0
          ? state.verifyRuns
          : [
              {
                seq: state.lastVerifySeq || 0,
                stepIdx: state.lastVerifyStepIdx ?? null,
                command: state.lastVerifyCommand || '',
                domains: ['api', 'web', 'e2e', 'scripts', 'workflows', 'contracts'],
                passed: state.lastVerifyPassed,
                error: state.lastVerifyError || null,
              },
            ];

      const latestRun = verifyRuns[verifyRuns.length - 1];
      if (latestRun && latestRun.seq > state.lastCodeEditSeq) {
        const latestOutcome = evaluateRunOutcome(latestRun);
        if (!latestOutcome.passed) {
          return finish({
            decision: 'continue',
            reason: `Execution Evidence Gate: Last verification command "${latestRun.command}" failed (${latestOutcome.error}). Fix the failure and re-run verification with exit code 0 before finishing your turn.`,
          });
        }
      }

      const dirtyEntries =
        state.dirtyDomains && typeof state.dirtyDomains === 'object'
          ? Object.entries(state.dirtyDomains)
          : [];
      for (const [domain, info] of dirtyEntries) {
        if (!info || typeof info.seq !== 'number') continue;
        const matchingRuns = verifyRuns.filter(
          (r) => r.seq > info.seq && Array.isArray(r.domains) && r.domains.includes(domain)
        );
        if (matchingRuns.length === 0) {
          return finish({
            decision: 'continue',
            reason: `Execution Evidence Gate: You modified "${info.path}" (domain "${domain}") without running a verification command covering "${domain}" afterwards. Bare typecheck or unrelated workspace tests do not cover "${domain}" — run ./init.sh, npm run test:unit, or the matching "${domain}" test suite before finishing your turn.`,
          });
        }
        const hasPassingMatch = matchingRuns.some((r) => evaluateRunOutcome(r).passed);
        if (!hasPassingMatch) {
          const lastMatch = matchingRuns[matchingRuns.length - 1];
          const matchOutcome = evaluateRunOutcome(lastMatch);
          return finish({
            decision: 'continue',
            reason: `Execution Evidence Gate: Verification command "${lastMatch.command}" for domain "${domain}" failed (${matchOutcome.error}). Fix the failure and re-run verification with exit code 0 before finishing your turn.`,
          });
        }
      }
    }
    return { decision: '' };
  }

  return {};
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  let payload = {};
  try {
    const raw = fs.readFileSync(0, 'utf8').trim();
    if (raw) payload = JSON.parse(raw);
  } catch {
    payload = {};
  }
  const hookOptions = {};
  if (payload?.hookEventName === 'Stop') {
    try {
      const harnessMod = await import('./check-harness.mjs');
      hookOptions.validateHarnessFn = harnessMod.validateHarness;
    } catch (err) {
      hookOptions.validateHarnessFn = () => [
        `Harness validator unavailable (${err?.code || err?.message || 'unknown error'}); run npm install`,
      ];
    }
  }
  const response = evaluateHookEvent(payload, hookOptions);
  process.stdout.write(`${JSON.stringify(response)}\n`);
}
