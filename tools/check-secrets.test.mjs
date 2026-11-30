import { test } from 'node:test';
import assert from 'node:assert/strict';
import { findSecrets, isForbiddenPath } from './check-secrets.mjs';

test('detecta chave da Anthropic', () => {
  const r = findSecrets('x=sk-ant-api03-' + 'a'.repeat(40));
  assert.equal(r.length, 1);
  assert.equal(r[0].rule, 'anthropic-key');
  assert.equal(r[0].line, 1);
});
test('nome de variável sem valor é permitido', () => {
  assert.equal(findSecrets('ANTHROPIC_API_KEY=').length, 0);
});
test('variável secreta com valor é recusada', () => {
  const r = findSecrets('ANTHROPIC_API_KEY' + '=abc123def456ghi789');
  assert.equal(r.length, 1);
  assert.equal(r[0].rule, 'assigned-secret');
});
test('chave privada é recusada', () => {
  assert.equal(findSecrets('-----BEGIN PRIVATE ' + 'KEY-----').length, 1);
});
test('caminhos .env são proibidos, exceto .env.example', () => {
  assert.equal(isForbiddenPath('.env'), true);
  assert.equal(isForbiddenPath('server/.env.local'), true);
  assert.equal(isForbiddenPath('.env.example'), false);
  assert.equal(isForbiddenPath('src/env.ts'), false);
});

import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

test('--staged pega arquivo renomeado para .env', () => {
  const dir = mkdtempSync(join(tmpdir(), 'cs-'));
  const git = (...a) => execFileSync('git', a, { cwd: dir, stdio: 'pipe' });
  git('init', '-q');
  git('config', 'user.email', 't@t');
  git('config', 'user.name', 't');
  writeFileSync(join(dir, 'notas.txt'), 'nada demais\n');
  git('add', '.');
  git('-c', 'core.hooksPath=/dev/null', 'commit', '-qm', 'a');
  git('mv', 'notas.txt', '.env');
  const r = spawnSync('node', [resolve('tools/check-secrets.mjs'), '--staged'], { cwd: dir, encoding: 'utf8' });
  assert.equal(r.status, 1);
  assert.match(r.stderr, /\.env: arquivo proibido/);
});
