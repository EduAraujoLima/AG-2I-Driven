import { errorText } from './errors';

describe('errorText', () => {
  it('tem frase para todo código que o servidor manda', () => {
    for (const code of ['rejected', 'aborted', 'internal-error', 'llm-not-configured', 'invalid-tool-args', 'auth', 'busy', 'unavailable', 'timeout']) {
      expect(errorText(code).startsWith('Erro:')).toBe(false);
    }
  });
});
