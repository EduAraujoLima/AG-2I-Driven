#!/usr/bin/env node
// Bloqueia segredos no commit. Nunca imprime o trecho encontrado, só arquivo:linha e a regra.
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { basename } from 'node:path';
import { fileURLToPath } from 'node:url';

const RULES = [
  { rule: 'anthropic-key', re: /sk-ant-[A-Za-z0-9_-]{20,}/ },
  { rule: 'openai-key', re: /sk-(proj-)?[A-Za-z0-9]{32,}/ },
  { rule: 'private-key', re: /-----BEGIN [A-Z ]*PRIVATE KEY-----/ },
  // NOME_KEY=valor, NOME_PASSWORD: "valor" ... com 8+ caracteres de valor
  { rule: 'assigned-secret', re: /\b[A-Z0-9_]*(KEY|PASSWORD|SECRET|TOKEN)\b\s*[:=]\s*["']?[^\s"'`$<>{}(),;]{8,}/ },
];

export function findSecrets(text) {
  const found = [];
  text.split(/\r?\n/).forEach((line, i) => {
    for (const { rule, re } of RULES) {
      if (re.test(line)) {
        found.push({ line: i + 1, rule });
        break;
      }
    }
  });
  return found;
}

export function isForbiddenPath(path) {
  const name = basename(path);
  return name === '.env' || (name.startsWith('.env.') && name !== '.env.example');
}

function stagedFiles() {
  const out = execFileSync('git', ['diff', '--cached', '--name-only', '--diff-filter=ACMR'], { encoding: 'utf8' });
  return out.split('\n').filter(Boolean);
}

function main(argv) {
  const staged = argv[0] === '--staged';
  const files = staged ? stagedFiles() : argv;
  const problems = [];
  for (const file of files) {
    if (isForbiddenPath(file)) {
      problems.push(`${file}: arquivo proibido`);
      continue;
    }
    if (file.endsWith('package-lock.json')) continue;
    let text;
    try {
      text = staged ? execFileSync('git', ['show', `:${file}`], { encoding: 'utf8', maxBuffer: 64 << 20 }) : readFileSync(file, 'utf8');
    } catch {
      continue;
    }
    if (text.includes('\u0000')) continue; // binário
    for (const f of findSecrets(text)) problems.push(`${file}:${f.line}: possível segredo (${f.rule})`);
  }
  if (problems.length > 0) {
    console.error('Commit bloqueado: possíveis segredos encontrados.\n' + problems.join('\n'));
    process.exit(1);
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) main(process.argv.slice(2));
