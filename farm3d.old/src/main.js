import { Fazenda3D } from './cena.js';
import { COMANDOS, conectarMQTT } from './mqtt.js';

const fazenda = new Fazenda3D(document.getElementById('app'));
fazenda.iniciar();

const estado = {
  temperatura: null, umidade: null, umidadeSolo: null, luminosidade: null,
  bovinos_total: null, bezerros: null, nascimentos_ano: null, vacinas_pendentes: null, vida_util_media_anos: null,
  peixes_estimados: null, oxigenioDissolvido: null, temperaturaAgua: null, ph_agua: null, amonia: null, turbidez: null, algas: null, nivelAgua: null, racao_disponivel: null,
  consumo_potencia: null, consumo_diario: null, geracaoSolar: null, geracao_solar_diaria: null, bateria_percentual: null,
  exaustor: null, irrigacao: null, iluminacao: null, aerador_lago: null, alimentador_peixes: null, bomba_lago: null, inversor_solar: null,
  online: false, cenario: null, ajustesAtivos: {},
};

const ESTUFA_FIELDS = [
  { key: 'temperatura', stateKey: 'temperatura', label: 'Temperatura', unit: '°C', min: -5, max: 60, step: 0.1, decimais: 1 },
  { key: 'umidade', stateKey: 'umidade', label: 'Umidade do ar', unit: '%', min: 0, max: 100, step: 0.1, decimais: 1 },
  { key: 'umidade_solo', stateKey: 'umidadeSolo', label: 'Umidade do solo', unit: '%', min: 0, max: 100, step: 0.1, decimais: 1 },
  { key: 'luminosidade', stateKey: 'luminosidade', label: 'Luminosidade', unit: 'lx', min: 0, max: 120000, step: 1000, decimais: 0 },
];

const DOMINIOS = [
  {
    nome: 'Rebanho', itens: [
      { key: 'bovinos_total', label: 'Bovinos', unit: 'animais', min: 0, max: 2000, step: 1, decimais: 0 },
      { key: 'bezerros', label: 'Bezerros', unit: 'animais', min: 0, max: 500, step: 1, decimais: 0 },
      { key: 'nascimentos_ano', label: 'Nascimentos no ano', unit: 'animais', min: 0, max: 1000, step: 1, decimais: 0 },
      { key: 'vacinas_pendentes', label: 'Vacinas pendentes', unit: 'doses', min: 0, max: 5000, step: 1, decimais: 0 },
      { key: 'vida_util_media_anos', label: 'Vida útil média estimada', unit: 'anos', min: 0, max: 30, step: 0.1, decimais: 1 },
    ],
  },
  {
    nome: 'Lago e peixes', itens: [
      { key: 'peixes_estimados', label: 'Peixes estimados', unit: 'peixes', min: 0, max: 50000, step: 10, decimais: 0 },
      { key: 'oxigenio_dissolvido', stateKey: 'oxigenioDissolvido', label: 'Oxigênio dissolvido', unit: 'mg/L', min: 0, max: 20, step: 0.1, decimais: 2 },
      { key: 'temperatura_agua', stateKey: 'temperaturaAgua', label: 'Temperatura da água', unit: '°C', min: 0, max: 45, step: 0.1, decimais: 1 },
      { key: 'ph_agua', label: 'pH', unit: 'pH', min: 0, max: 14, step: 0.1, decimais: 2 },
      { key: 'amonia', label: 'Amônia', unit: 'mg/L', min: 0, max: 20, step: 0.01, decimais: 2 },
      { key: 'turbidez', label: 'Turbidez', unit: 'NTU', min: 0, max: 1000, step: 1, decimais: 0 },
      { key: 'algas', label: 'Índice de algas', unit: '%', min: 0, max: 100, step: 1, decimais: 0 },
      { key: 'nivel_agua', stateKey: 'nivelAgua', label: 'Nível da água', unit: 'cm', min: 0, max: 500, step: 1, decimais: 0 },
      { key: 'racao_disponivel', label: 'Ração disponível', unit: 'kg', min: 0, max: 1000, step: 0.5, decimais: 1 },
    ],
  },
  {
    nome: 'Energia', itens: [
      { key: 'consumo_potencia', label: 'Consumo instantâneo', unit: 'W', min: 0, max: 100000, step: 100, decimais: 0 },
      { key: 'consumo_diario', label: 'Consumo diário', unit: 'kWh', min: 0, max: 10000, step: 0.1, decimais: 1 },
      { key: 'geracao_solar', stateKey: 'geracaoSolar', label: 'Geração solar', unit: 'W', min: 0, max: 100000, step: 100, decimais: 0 },
      { key: 'geracao_solar_diaria', label: 'Geração solar diária', unit: 'kWh', min: 0, max: 10000, step: 0.1, decimais: 1 },
      { key: 'bateria_percentual', label: 'Carga da bateria', unit: '%', min: 0, max: 100, step: 0.1, decimais: 1 },
    ],
  },
];

const CAMPOS_AJUSTE = [...ESTUFA_FIELDS, ...DOMINIOS.flatMap((grupo) => grupo.itens)];
const AJUSTES_INICIAIS = {
  temperatura: 24.5, umidade: 66, umidade_solo: 58, luminosidade: 14000,
  bovinos_total: 24, bezerros: 4, nascimentos_ano: 7, vacinas_pendentes: 2, vida_util_media_anos: 8.4,
  peixes_estimados: 180, oxigenio_dissolvido: 7.4, temperatura_agua: 23.5, ph_agua: 7.2, amonia: 0.12, turbidez: 18, algas: 16, nivel_agua: 142, racao_disponivel: 24,
  consumo_potencia: 1650, consumo_diario: 18.4, geracao_solar: 0, geracao_solar_diaria: 8.1, bateria_percentual: 74,
};

const ATUADORES = [
  { key: 'exaustor', nome: 'Exaustor', grupo: 'estufa', alias: ['exaustor', 'ventilador', 'ventilacao'], sensivel: false },
  { key: 'irrigacao', nome: 'Irrigação', grupo: 'estufa', alias: ['irrigacao', 'bomba de irrigacao', 'regar'], sensivel: true },
  { key: 'iluminacao', nome: 'Luz de cultivo', grupo: 'estufa', alias: ['iluminacao', 'luz de cultivo', 'lampada'], sensivel: false },
  { key: 'aerador_lago', nome: 'Aerador', grupo: 'lago', alias: ['aerador', 'aerador do lago', 'oxigenador'], sensivel: true },
  { key: 'alimentador_peixes', nome: 'Alimentador de peixes', grupo: 'lago', alias: ['alimentador', 'alimentador de peixes', 'comida dos peixes'], sensivel: true },
  { key: 'bomba_lago', nome: 'Bomba de recirculação', grupo: 'lago', alias: ['bomba do lago', 'bomba de recirculacao', 'recircular agua'], sensivel: true },
  { key: 'inversor_solar', nome: 'Inversor solar', grupo: 'energia', alias: ['inversor solar', 'inversor'], sensivel: false },
];

const pendenciasAtuadores = new Map();

const el = {
  temperatura: document.getElementById('temperatura'),
  umidade: document.getElementById('umidade'),
  umidadeSolo: document.getElementById('umidade-solo'),
  luminosidade: document.getElementById('luminosidade'),
  barraTemperatura: document.getElementById('barra-temperatura'),
  barraUmidade: document.getElementById('barra-umidade'),
  barraSolo: document.getElementById('barra-solo'),
  pontoBroker: document.getElementById('ponto-broker'),
  textoBroker: document.getElementById('texto-broker'),
  resumoAcoes: document.getElementById('resumo-acoes'),
  dominios: document.getElementById('telemetria-dominios'),
  ajustes: document.getElementById('ajustes-simulador'),
  ajusteStatus: document.getElementById('ajuste-status'),
  vozStatus: document.getElementById('voz-status'),
  textoVoz: document.getElementById('texto-voz'),
};

const formatar = (valor, casas = 1) => {
  if (valor === null || valor === undefined || Number.isNaN(Number(valor))) return '--';
  return new Intl.NumberFormat('pt-BR', { minimumFractionDigits: 0, maximumFractionDigits: casas }).format(Number(valor));
};
const clampPercentual = (valor, min, max) => valor === null || valor === undefined ? 0 : Math.min(100, Math.max(0, ((valor - min) / (max - min)) * 100));
const normalizar = (texto) => String(texto || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[.,!?]/g, ' ').replace(/\s+/g, ' ').trim();

function campoAtual(campo) {
  const chave = campo.stateKey || campo.key;
  if (Object.hasOwn(estado.ajustesAtivos || {}, campo.key)) return estado.ajustesAtivos[campo.key];
  return estado[chave] ?? null;
}

function valorInicialAjuste(campo) {
  return campoAtual(campo) ?? AJUSTES_INICIAIS[campo.key];
}

function construirMetricas() {
  for (const grupo of DOMINIOS) {
    const section = document.createElement('section');
    section.className = 'grupo-metricas';
    const titulo = document.createElement('h3');
    titulo.textContent = grupo.nome;
    section.appendChild(titulo);
    for (const campo of grupo.itens) {
      const row = document.createElement('div');
      row.className = 'leitura';
      row.dataset.leitura = campo.key;
      const label = document.createElement('span');
      label.textContent = campo.label;
      const valueWrap = document.createElement('span');
      const value = document.createElement('span');
      value.className = 'valor';
      value.id = `valor-${campo.key}`;
      value.textContent = '--';
      const unit = document.createElement('span');
      unit.className = 'unidade';
      unit.textContent = campo.unit;
      valueWrap.append(value, unit);
      row.append(label, valueWrap);
      section.appendChild(row);
    }
    el.dominios.appendChild(section);
  }
}

function construirAjustes() {
  for (const grupo of [{ nome: 'Estufa', itens: ESTUFA_FIELDS }, ...DOMINIOS]) {
    const titulo = document.createElement('p');
    titulo.className = 'titulo';
    titulo.style.marginTop = '12px';
    titulo.textContent = grupo.nome;
    el.ajustes.appendChild(titulo);
    for (const campo of grupo.itens) {
      const linha = document.createElement('label');
      linha.className = 'ajuste-item';
      const texto = document.createElement('span');
      texto.textContent = `${campo.label} (${campo.unit})`;
      const output = document.createElement('output');
      output.id = `ajuste-output-${campo.key}`;
      const input = document.createElement('input');
      input.type = 'range';
      input.min = String(campo.min);
      input.max = String(campo.max);
      input.step = String(campo.step);
      input.value = String(valorInicialAjuste(campo));
      input.dataset.ajuste = campo.key;
      input.setAttribute('aria-label', `Ajustar ${campo.label}`);
      input.addEventListener('input', () => {
        input.dataset.alterado = 'true';
        output.textContent = `${formatar(input.value, campo.decimais)} ${campo.unit}`;
      });
      linha.append(texto, output, input);
      el.ajustes.appendChild(linha);
    }
  }
}

function construirBotoesAtuadores() {
  for (const atuador of ATUADORES) {
    const container = document.getElementById(`atuadores-${atuador.grupo}`);
    const item = document.createElement('div');
    item.className = 'atuador-item';
    item.dataset.atuador = atuador.key;

    const nome = document.createElement('span');
    nome.className = 'atuador-nome';
    nome.textContent = atuador.nome;
    const status = document.createElement('span');
    status.className = 'atuador-status';
    status.dataset.status = atuador.key;
    status.dataset.state = 'unknown';
    status.textContent = 'Aguardando MQTT';

    const botoes = document.createElement('div');
    botoes.className = 'atuador-botoes';
    for (const [acao, rotulo] of [['on', 'Ligar'], ['off', 'Desligar']]) {
      const botao = document.createElement('button');
      botao.type = 'button';
      botao.dataset.acao = acao;
      botao.dataset.chave = atuador.key;
      botao.textContent = rotulo;
      botao.addEventListener('click', () => enviarAtuador(atuador, acao === 'on'));
      botoes.appendChild(botao);
    }
    item.append(nome, status, botoes);
    container.appendChild(item);
  }
}

function atualizarLeituras() {
  el.temperatura.textContent = formatar(estado.temperatura);
  el.temperatura.className = `valor ${estado.temperatura >= 32 ? 'critico' : estado.temperatura >= 28 ? 'alerta' : ''}`;
  el.umidade.textContent = formatar(estado.umidade);
  el.umidadeSolo.textContent = formatar(estado.umidadeSolo);
  el.umidadeSolo.className = `valor ${estado.umidadeSolo !== null && estado.umidadeSolo < 30 ? 'critico' : estado.umidadeSolo !== null && estado.umidadeSolo < 40 ? 'alerta' : ''}`;
  el.luminosidade.textContent = formatar(estado.luminosidade, 0);
  el.barraTemperatura.style.width = `${clampPercentual(estado.temperatura, 0, 50)}%`;
  el.barraUmidade.style.width = `${clampPercentual(estado.umidade, 0, 100)}%`;
  el.barraSolo.style.width = `${clampPercentual(estado.umidadeSolo, 0, 100)}%`;

  for (const campo of DOMINIOS.flatMap((grupo) => grupo.itens)) {
    const value = document.getElementById(`valor-${campo.key}`);
    const row = document.querySelector(`[data-leitura="${campo.key}"]`);
    if (!value) continue;
    value.textContent = formatar(campoAtual(campo), campo.decimais);
    row?.classList.toggle('ajustado', Object.hasOwn(estado.ajustesAtivos || {}, campo.key));
  }

  for (const campo of CAMPOS_AJUSTE) {
    const input = document.querySelector(`[data-ajuste="${campo.key}"]`);
    const output = document.getElementById(`ajuste-output-${campo.key}`);
    if (!input || !output) continue;
    if (!input.dataset.alterado && document.activeElement !== input) input.value = String(valorInicialAjuste(campo));
    output.textContent = `${formatar(input.value, campo.decimais)} ${campo.unit}`;
  }
}

function atualizarBotoes() {
  let ligados = 0;
  let desligados = 0;
  let conhecidos = 0;
  for (const atuador of ATUADORES) {
    const atual = estado[atuador.key];
    const pendente = pendenciasAtuadores.get(atuador.key);
    const linha = document.querySelector(`.atuador-item[data-atuador="${atuador.key}"]`);
    const etiqueta = document.querySelector(`[data-status="${atuador.key}"]`);
    if (atual !== null) {
      conhecidos += 1;
      if (atual) ligados += 1;
      else desligados += 1;
    }
    if (linha) linha.classList.toggle('pendente', Boolean(pendente));
    if (etiqueta) {
      etiqueta.dataset.state = pendente ? 'pending' : atual === null ? 'unknown' : atual ? 'on' : 'off';
      etiqueta.textContent = pendente ? 'Comando enviado' : atual === null ? 'Aguardando MQTT' : atual ? 'Ligado' : 'Desligado';
    }
    linha?.querySelectorAll('button[data-acao]').forEach((botao) => {
      const desejaLigar = botao.dataset.acao === 'on';
      botao.disabled = Boolean(pendente) || atual === desejaLigar;
      botao.setAttribute('aria-label', `${botao.textContent} ${atuador.nome}`);
    });
  }
  if (conhecidos === 0) el.resumoAcoes.textContent = 'Sem estados recebidos do simulador MQTT.';
  else el.resumoAcoes.textContent = `${ligados} ligado(s) · ${desligados} desligado(s)${conhecidos < ATUADORES.length ? ` · ${ATUADORES.length - conhecidos} sem estado` : ''}${pendenciasAtuadores.size ? ' · aguardando MQTT' : ''}`;
  document.querySelectorAll('[data-cenario]').forEach((botao) => {
    botao.classList.toggle('ativo', estado.cenario === botao.dataset.cenario);
  });
}

function atualizarConexao(situacao) {
  el.pontoBroker.className = 'ponto';
  if (situacao === 'online') {
    el.pontoBroker.classList.add('online');
    el.textoBroker.textContent = 'broker conectado · dados ao vivo';
    if (estado.exaustor === null) el.resumoAcoes.textContent = 'Broker conectado; aguardando o estado dos equipamentos…';
  } else if (situacao === 'reconectando') {
    el.pontoBroker.classList.add('instavel');
    el.textoBroker.textContent = 'reconectando ao broker…';
  } else {
    el.textoBroker.textContent = 'sem conexão com o broker';
    el.resumoAcoes.textContent = 'Broker offline. Os estados exibidos podem estar desatualizados.';
  }
}

function confirmarAcaoSensivel(atuador, ligar) {
  if (!ligar || !atuador.sensivel) return true;
  const duracao = atuador.key === 'alimentador_peixes' ? 'até 1 minuto' : 'até o limite de segurança configurado';
  return window.confirm(`Confirma ligar ${atuador.nome.toLowerCase()} ${duracao}?`);
}

function enviarAtuador(atuador, ligar) {
  if (estado[atuador.key] === ligar) {
    el.resumoAcoes.textContent = `${atuador.nome} já está ${ligar ? 'ligado' : 'desligado'}.`;
    return false;
  }
  if (!confirmarAcaoSensivel(atuador, ligar)) return false;
  const enviado = publicar(COMANDOS[atuador.key], ligar ? 'ON' : 'OFF');
  if (!enviado) {
    el.textoBroker.textContent = 'sem conexão — comando não enviado';
    return false;
  }
  const pendenteAnterior = pendenciasAtuadores.get(atuador.key);
  if (pendenteAnterior) clearTimeout(pendenteAnterior.timer);
  const pendencia = { ligar, timer: null };
  pendencia.timer = window.setTimeout(() => {
    if (pendenciasAtuadores.get(atuador.key) !== pendencia) return;
    pendenciasAtuadores.delete(atuador.key);
    atualizarBotoes();
    el.resumoAcoes.textContent = `Sem retorno MQTT para ${atuador.nome}. Confira o simulador e tente novamente.`;
  }, 6000);
  pendenciasAtuadores.set(atuador.key, pendencia);
  atualizarBotoes();
  return true;
}

const { publicar } = conectarMQTT({
  onConexao: atualizarConexao,
  onEstado: (parcial) => {
    Object.assign(estado, parcial);
    for (const atuador of ATUADORES) {
      const pendencia = pendenciasAtuadores.get(atuador.key);
      if (pendencia && Object.hasOwn(parcial, atuador.key) && parcial[atuador.key] === pendencia.ligar) {
        clearTimeout(pendencia.timer);
        pendenciasAtuadores.delete(atuador.key);
      }
    }
    if (Object.hasOwn(parcial, 'ajustesAtivos')) {
      document.querySelectorAll('[data-ajuste]').forEach((input) => { delete input.dataset.alterado; });
      el.ajusteStatus.textContent = Object.keys(estado.ajustesAtivos || {}).length
        ? 'Ajustes ativos no simulador.'
        : 'Simulação restaurada aos valores dinâmicos.';
    }
    fazenda.aplicarEstado(parcial);
    atualizarLeituras();
    atualizarBotoes();
  },
});

document.querySelectorAll('[data-cenario]').forEach((botao) => {
  botao.addEventListener('click', () => {
    if (!publicar(COMANDOS.cenario, botao.dataset.cenario)) el.textoBroker.textContent = 'sem conexão — cenário não enviado';
  });
});

document.getElementById('aplicar-ajustes').addEventListener('click', () => {
  const ajustes = {};
  document.querySelectorAll('[data-ajuste][data-alterado="true"]').forEach((input) => {
    ajustes[input.dataset.ajuste] = Number(input.value);
  });
  if (!Object.keys(ajustes).length) {
    el.ajusteStatus.textContent = 'Mova ao menos um controle antes de aplicar.';
    return;
  }
  if (publicar(COMANDOS.ajustes, JSON.stringify(ajustes))) {
    el.ajusteStatus.textContent = `${Object.keys(ajustes).length} ajuste(s) enviado(s) ao simulador MQTT.`;
  } else el.ajusteStatus.textContent = 'Sem conexão com o broker; ajustes não enviados.';
});

document.getElementById('limpar-ajustes').addEventListener('click', () => {
  if (!publicar(COMANDOS.ajustes, JSON.stringify({ limpar: true }))) {
    el.ajusteStatus.textContent = 'Sem conexão com o broker; solicitação não enviada.';
    return;
  }
  el.ajusteStatus.textContent = 'Solicitando restauração dos valores dinâmicos…';
});

function falar(texto) {
  if (!('speechSynthesis' in window)) return;
  window.speechSynthesis.cancel();
  const fala = new SpeechSynthesisUtterance(texto);
  fala.lang = 'pt-BR';
  window.speechSynthesis.speak(fala);
}

function publicarEventoVoz(texto, comando, resultado) {
  publicar(COMANDOS.voz, JSON.stringify({ origem: 'fazenda-3d', texto: texto.slice(0, 160), comando, resultado, timestamp: new Date().toISOString() }));
}

function executarVoz() {
  const transcricao = el.textoVoz.value.trim();
  const texto = normalizar(transcricao);
  if (!texto) {
    el.vozStatus.textContent = 'Nenhum comando reconhecido.';
    return;
  }

  if (/\b(desligar tudo|desliga tudo|desligue tudo|parar tudo)\b/.test(texto)) {
    if (!window.confirm('Confirma desligar todos os atuadores da fazenda?')) return;
    const enviado = ATUADORES.map((atuador) => estado[atuador.key] === false || enviarAtuador(atuador, false)).every(Boolean);
    const resposta = enviado ? 'Comandos de desligamento enviados. Aguardando confirmação dos estados pelo MQTT.' : 'Não foi possível enviar todos os comandos.';
    el.vozStatus.textContent = resposta;
    falar(resposta);
    publicarEventoVoz(transcricao, 'desligar_todos', resposta);
    return;
  }

  const cenario = [
    ['onda_calor', /onda de calor|calor extremo/],
    ['seca', /\bseca\b|falta de chuva/],
    ['falha_sensor', /falha de sensor|sensor offline/],
    ['normal', /\bnormal\b|cenario normal/],
  ].find(([, padrao]) => padrao.test(texto));
  if (cenario && /cenario|simul|ativar|iniciar|mudar|colocar/.test(texto)) {
    const enviado = publicar(COMANDOS.cenario, cenario[0]);
    const resposta = enviado ? `Cenário ${cenario[0].replace('_', ' ')} enviado ao simulador.` : 'Sem conexão com o broker.';
    el.vozStatus.textContent = resposta;
    falar(resposta);
    publicarEventoVoz(transcricao, `cenario:${cenario[0]}`, resposta);
    return;
  }

  const sensorPorAlias = [
    ...ESTUFA_FIELDS.map((c) => ({ campo: c, aliases: [c.label, c.key.replace('_', ' ')] })),
    ...DOMINIOS.flatMap((g) => g.itens.map((c) => ({ campo: c, aliases: [c.label, c.key.replaceAll('_', ' ')] }))),
  ].sort((a, b) => Math.max(...b.aliases.map((a1) => normalizar(a1).length)) - Math.max(...a.aliases.map((a1) => normalizar(a1).length)));
  const sensor = sensorPorAlias.find((item) => item.aliases.some((alias) => texto.includes(normalizar(alias))));
  if (sensor && /\b(qual|quanto|quanta|como|leia|ler|estado|valor|consulte|consultar)\b/.test(texto)) {
    const valor = campoAtual(sensor.campo);
    const resposta = valor === null
      ? `A leitura de ${sensor.campo.label.toLowerCase()} ainda está indisponível.`
      : `${sensor.campo.label}: ${formatar(valor, sensor.campo.decimais)} ${sensor.campo.unit}.`;
    el.vozStatus.textContent = resposta;
    falar(resposta);
    publicarEventoVoz(transcricao, `consulta:${sensor.campo.key}`, resposta);
    return;
  }

  const atuador = [...ATUADORES].sort((a, b) => Math.max(...b.alias.map((v) => normalizar(v).length)) - Math.max(...a.alias.map((v) => normalizar(v).length)))
    .find((item) => item.alias.some((alias) => texto.includes(normalizar(alias))));
  const desejaDesligar = /\b(desligar|desliga|desligue|parar|pare|desativar|desative)\b/.test(texto);
  const desejaLigar = /\b(ligar|liga|ligue|ativar|ative|acionar|acione)\b/.test(texto);
  if (atuador && (desejaLigar || desejaDesligar)) {
    const ligar = desejaLigar && !desejaDesligar;
    if (estado[atuador.key] === ligar) {
      const resposta = `${atuador.nome} já está ${ligar ? 'ligado' : 'desligado'}.`;
      el.vozStatus.textContent = resposta;
      falar(resposta);
      return;
    }
    if (!enviarAtuador(atuador, ligar)) return;
    const resposta = `Comando para ${ligar ? 'ligar' : 'desligar'} ${atuador.nome.toLowerCase()} enviado. Aguardando confirmação MQTT.`;
    el.vozStatus.textContent = resposta;
    falar(resposta);
    publicarEventoVoz(transcricao, `${ligar ? 'ligar' : 'desligar'}:${atuador.key}`, resposta);
    return;
  }

  el.vozStatus.textContent = 'Comando não reconhecido. Tente consultar um sensor, mudar o cenário ou ligar/desligar um atuador.';
  falar('Não reconheci o comando. Tente novamente.');
}

const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;
const botaoVoz = document.getElementById('iniciar-voz');
let reconhecimento;
if (!SpeechRecognition) {
  botaoVoz.disabled = true;
  el.vozStatus.textContent = 'Este navegador não oferece reconhecimento de fala. Use um navegador compatível e conexão segura.';
} else {
  reconhecimento = new SpeechRecognition();
  reconhecimento.lang = 'pt-BR';
  reconhecimento.continuous = false;
  reconhecimento.interimResults = false;
  reconhecimento.onstart = () => { el.vozStatus.textContent = 'Ouvindo…'; };
  reconhecimento.onerror = (evento) => { el.vozStatus.textContent = `Falha no reconhecimento: ${evento.error}.`; };
  reconhecimento.onresult = (evento) => {
    el.textoVoz.value = evento.results?.[0]?.[0]?.transcript || '';
    el.vozStatus.textContent = 'Transcrição pronta. Revise e selecione “Executar comando”.';
  };
  reconhecimento.onend = () => {
    if (el.vozStatus.textContent === 'Ouvindo…') el.vozStatus.textContent = 'Nenhuma fala reconhecida.';
  };
  botaoVoz.addEventListener('click', () => reconhecimento.start());
}
document.getElementById('executar-voz').addEventListener('click', executarVoz);

document.querySelectorAll('[data-alternar-painel]').forEach((botao) => {
  const painel = botao.closest('.painel-lateral');
  const nome = botao.dataset.alternarPainel;
  const titulo = nome === 'leituras' ? 'Estufa e canteiro' : nome === 'dominios' ? 'Outros domínios' : 'Ações e estado dos equipamentos';
  botao.addEventListener('click', () => {
    const ocultar = !painel.classList.contains('oculto');
    painel.classList.toggle('oculto', ocultar);
    botao.textContent = ocultar ? 'Exibir' : 'Ocultar';
    botao.setAttribute('aria-expanded', String(!ocultar));
    botao.setAttribute('aria-label', `${ocultar ? 'Exibir' : 'Ocultar'} ${titulo}`);
  });
});

construirMetricas();
construirAjustes();
construirBotoesAtuadores();
atualizarLeituras();
atualizarBotoes();
atualizarConexao('offline');
