import { valorAtualDoCampo } from '../domain/farm-model.js';

const normalizarTexto = (texto) => String(texto || '')
  .toLowerCase()
  .normalize('NFD')
  .replace(/[\u0300-\u036f]/g, '')
  .replace(/[.,!?]/g, ' ')
  .replace(/\s+/g, ' ')
  .trim();

const formatar = (valor, casas = 1) => {
  if (valor === null || valor === undefined || Number.isNaN(Number(valor))) return '--';
  return new Intl.NumberFormat('pt-BR', { minimumFractionDigits: 0, maximumFractionDigits: casas }).format(Number(valor));
};

/** Interface de voz da apresentação; não contém lógica de transporte ou estado. */
export function criarControladorDeVoz({ obterEstado, campos, cenarios, atuadores, comandos, publicar, solicitarAtuador }) {
  const status = document.getElementById('voz-status');
  const textoReconhecido = document.getElementById('texto-voz');
  const botaoReconhecer = document.getElementById('iniciar-voz');
  const botaoExecutar = document.getElementById('executar-voz');
  let reconhecimento;

  function falar(texto) {
    if (!('speechSynthesis' in window)) return;
    window.speechSynthesis.cancel();
    const fala = new SpeechSynthesisUtterance(texto);
    fala.lang = 'pt-BR';
    window.speechSynthesis.speak(fala);
  }

  function registrarEvento(texto, comando, resultado) {
    publicar(comandos.voz, JSON.stringify({
      origem: 'fazenda-3d',
      texto: texto.slice(0, 160),
      comando,
      resultado,
      timestamp: new Date().toISOString(),
    }));
  }

  function executar() {
    const transcricao = textoReconhecido.value.trim();
    const texto = normalizarTexto(transcricao);
    if (!texto) {
      status.textContent = 'Nenhum comando reconhecido.';
      return;
    }

    if (/\b(desligar tudo|desliga tudo|desligue tudo|parar tudo)\b/.test(texto)) {
      if (!window.confirm('Confirma desligar todos os atuadores da fazenda?')) return;
      const estado = obterEstado();
      const enviado = atuadores
        .map((atuador) => estado[atuador.key] === false || solicitarAtuador(atuador, false))
        .every(Boolean);
      const resposta = enviado
        ? 'Comandos de desligamento enviados. Aguardando confirmação dos estados pelo MQTT.'
        : 'Não foi possível enviar todos os comandos.';
      status.textContent = resposta;
      falar(resposta);
      registrarEvento(transcricao, 'desligar_todos', resposta);
      return;
    }

    const cenario = cenarios.find((item) => item.aliases.some((alias) => texto.includes(normalizarTexto(alias))));
    if (cenario && /cenario|simul|ativar|iniciar|mudar|colocar/.test(texto)) {
      const enviado = publicar(comandos.cenario, cenario.key);
      const resposta = enviado ? `Cenário ${cenario.label.toLowerCase()} enviado ao simulador.` : 'Sem conexão com o broker.';
      status.textContent = resposta;
      falar(resposta);
      registrarEvento(transcricao, `cenario:${cenario.key}`, resposta);
      return;
    }

    const sensor = [...campos]
      .map((campo) => ({ campo, aliases: [campo.label, campo.key.replaceAll('_', ' ')] }))
      .sort((a, b) => Math.max(...b.aliases.map((alias) => normalizarTexto(alias).length))
        - Math.max(...a.aliases.map((alias) => normalizarTexto(alias).length)))
      .find((item) => item.aliases.some((alias) => texto.includes(normalizarTexto(alias))));

    if (sensor && /\b(qual|quanto|quanta|como|leia|ler|estado|valor|consulte|consultar)\b/.test(texto)) {
      const valor = valorAtualDoCampo(obterEstado(), sensor.campo);
      const resposta = valor === null
        ? `A leitura de ${sensor.campo.label.toLowerCase()} ainda está indisponível.`
        : `${sensor.campo.label}: ${formatar(valor, sensor.campo.decimais)} ${sensor.campo.unit}.`;
      status.textContent = resposta;
      falar(resposta);
      registrarEvento(transcricao, `consulta:${sensor.campo.key}`, resposta);
      return;
    }

    const atuador = [...atuadores]
      .sort((a, b) => Math.max(...b.alias.map((alias) => normalizarTexto(alias).length))
        - Math.max(...a.alias.map((alias) => normalizarTexto(alias).length)))
      .find((item) => item.alias.some((alias) => texto.includes(normalizarTexto(alias))));
    const desejaDesligar = /\b(desligar|desliga|desligue|parar|pare|desativar|desative)\b/.test(texto);
    const desejaLigar = /\b(ligar|liga|ligue|ativar|ative|acionar|acione)\b/.test(texto);
    if (atuador && (desejaLigar || desejaDesligar)) {
      const ligar = desejaLigar && !desejaDesligar;
      const estado = obterEstado();
      if (estado[atuador.key] === ligar) {
        const resposta = `${atuador.nome} já está ${ligar ? 'ligado' : 'desligado'}.`;
        status.textContent = resposta;
        falar(resposta);
        return;
      }
      if (!solicitarAtuador(atuador, ligar)) return;
      const resposta = `Comando para ${ligar ? 'ligar' : 'desligar'} ${atuador.nome.toLowerCase()} enviado. Aguardando confirmação MQTT.`;
      status.textContent = resposta;
      falar(resposta);
      registrarEvento(transcricao, `${ligar ? 'ligar' : 'desligar'}:${atuador.key}`, resposta);
      return;
    }

    status.textContent = 'Comando não reconhecido. Tente consultar um sensor, mudar o cenário ou ligar/desligar um atuador.';
    falar('Não reconheci o comando. Tente novamente.');
  }

  const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;
  if (!SpeechRecognition) {
    botaoReconhecer.disabled = true;
    status.textContent = 'Este navegador não oferece reconhecimento de fala. Use um navegador compatível e conexão segura.';
  } else {
    reconhecimento = new SpeechRecognition();
    reconhecimento.lang = 'pt-BR';
    reconhecimento.continuous = false;
    reconhecimento.interimResults = false;
    reconhecimento.onstart = () => { status.textContent = 'Ouvindo…'; };
    reconhecimento.onerror = (evento) => { status.textContent = `Falha no reconhecimento: ${evento.error}.`; };
    reconhecimento.onresult = (evento) => {
      textoReconhecido.value = evento.results?.[0]?.[0]?.transcript || '';
      status.textContent = 'Transcrição pronta. Revise e selecione “Executar comando”.';
    };
    reconhecimento.onend = () => {
      if (status.textContent === 'Ouvindo…') status.textContent = 'Nenhuma fala reconhecida.';
    };
    botaoReconhecer.addEventListener('click', () => reconhecimento.start());
  }
  botaoExecutar.addEventListener('click', executar);

  return Object.freeze({
    destruir() {
      reconhecimento?.stop();
      if ('speechSynthesis' in window) window.speechSynthesis.cancel();
    },
  });
}
