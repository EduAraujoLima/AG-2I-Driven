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
