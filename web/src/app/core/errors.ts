const TEXTS: Record<string, string> = {
  'llm-not-configured': 'A chave do Claude ainda não foi cadastrada no servidor.',
  'llm-max_tokens': 'A resposta do Claude passou do limite de tamanho. Tente de novo com menos telas.',
  'llm-refusal': 'O Claude recusou o pedido.',
  'invalid-outline': 'O roteiro precisa ter de 1 a 6 telas, todas com título.',
  'invalid-request': 'Pedido inválido: confira o tema e o número de telas.',
  'rate-limited': 'Limite de execuções por hora atingido. Espere um pouco.',
  unauthorized: 'Senha incorreta.',
  auth: 'O servidor recusou a chave do Claude.',
  busy: 'O Claude está ocupado agora. Tente de novo em instantes.',
  unavailable: 'O Claude não respondeu. Tente de novo.',
  timeout: 'O Claude demorou demais para responder.',
  'invalid-tool-args': 'O Claude mandou uma resposta mal formada. Tente de novo.',
  'network-error': 'Falha de rede.',
  rejected: 'O Claude recusou o formato do pedido. Tente de novo; se repetir, recarregue a página.',
  aborted: 'A execução foi interrompida.',
  'internal-error': 'Erro interno no servidor.',
};

export function errorText(code: string): string {
  return TEXTS[code] ?? `Erro: ${code}`;
}
