import OpenAI from 'openai';
import { config } from './config.js';

let cliente = null;

function obterCliente() {
  if (!config.llm.apiKey) {
    throw new Error('LLM_API_KEY nao configurada no .env');
  }
  if (!cliente) {
    cliente = new OpenAI({
      apiKey: config.llm.apiKey,
      baseURL: config.llm.baseUrl,
      timeout: 30_000,
      maxRetries: 1,
    });
  }
  return cliente;
}

/**
 * Executa o ciclo de function calling:
 *   modelo -> tool -> modelo -> ... -> resposta final em texto
 */
export async function conversar({
  mensagens,
  promptSistema,
  ferramentas,
  executarFerramenta,
  log = console.log,
}) {
  const historico = [{ role: 'system', content: promptSistema }, ...mensagens];
  const chamadas = [];

  for (let rodada = 0; rodada < config.llm.maxRodadas; rodada += 1) {
    const resposta = await obterCliente().chat.completions.create({
      model: config.llm.modelo,
      messages: historico,
      tools: ferramentas,
      tool_choice: 'auto',
      temperature: 0.2,
      max_tokens: 700,
    });

    const mensagem = resposta.choices?.[0]?.message;
    if (!mensagem) throw new Error('Resposta vazia do modelo');

    const limpa = { role: 'assistant', content: mensagem.content ?? null };
    if (mensagem.tool_calls?.length) limpa.tool_calls = mensagem.tool_calls;
    historico.push(limpa);

    const toolCalls = mensagem.tool_calls || [];
    if (toolCalls.length === 0) {
      return {
        texto: (mensagem.content || '').trim(),
        chamadas,
        mensagens: historico,
      };
    }

    for (const chamada of toolCalls) {
      let argumentos = {};
      try {
        argumentos = JSON.parse(chamada.function.arguments || '{}');
      } catch {
        log(`argumentos invalidos em ${chamada.function.name}:`, chamada.function.arguments);
      }

      const resultado = await executarFerramenta(chamada.function.name, argumentos);
      chamadas.push({ ferramenta: chamada.function.name, argumentos });

      historico.push({
        role: 'tool',
        tool_call_id: chamada.id,
        content: JSON.stringify(resultado),
      });
    }
  }

  return {
    texto: 'Precisei de muitas etapas para resolver isso e acabei travando. Pode reformular o pedido?',
    chamadas,
    mensagens: historico,
  };
}
