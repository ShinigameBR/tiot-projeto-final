# Fazenda Inteligente — Documento de Arquitetura

**Projeto:** Unidade III — Sistema IoT Inteligente com Agente LLM
**Domínio:** agricultura de pequeno/médio porte (estufa)
**Entrega:** 09/12/2026

---

## 1. Contexto e objetivo

Sistemas de automação residencial como o Home Assistant são genéricos: tratam a casa como
um conjunto de entidades sem contexto agronômico. Este projeto adapta a mesma base técnica
(MQTT + Home Assistant + agente LLM) para uma **estufa de pequeno porte**, onde as variáveis
relevantes não são apenas temperatura de conforto, mas **umidade do solo**, **evaporação** e
**janelas de irrigação** — grandezas com consequência direta sobre a produção.

O objetivo é demonstrar, com componentes reais, a cadeia completa:
**sensor → broker → dashboard → notificação → linguagem natural → atuação**.

Como não há hardware disponível, a estação é simulada. A simulação **não substitui** nenhuma
etapa do fluxo: ela publica nos mesmos tópicos e aciona as mesmas entidades que um ESP32
acionaria. O ponto de troca é isolado em um único componente (`sensor-sim/`).

---

## 2. Arquitetura

```
 ┌──────────────────────────── Mosquitto ────────────────────────────┐
 │  listener 1883  (MQTT)          listener 9001  (WebSocket)        │
 └───────┬─────────────┬──────────────┬──────────────┬───────────────┘
         │ pub         │ sub/pub      │ pub          │ sub/pub
 ┌───────┴──────┐ ┌────┴─────────┐ ┌──┴───────────┐ ┌┴───────────────┐
 │ sensor-sim   │ │ home-        │ │ agent        │ │ farm3d         │
 │ (estação +   │ │ assistant    │ │ (LLM+tools+  │ │ (gêmeo digital │
 │  atuadores)  │ │ dashboard +  │ │  segurança)  │ │  Three.js)     │
 │              │ │ automações   │ │              │ │                │
 └──────────────┘ └────┬─────────┘ └──┬───────────┘ └────────────────┘
                       │ mqtt.publish  │ bot/entrada · bot/saida
                       └───────┬───────┴──────┐
                        ┌──────┴───────────┐  │
                        │ whatsapp-bot     │◄─┘
                        │ (ponte sem regra)│──── 📱 WhatsApp
                        └──────────────────┘
```

### 2.1 Por que o bot não decide nada

O enunciado exige separação de responsabilidades. O `whatsapp-bot` apenas converte
mensagem em JSON (`bot/entrada`) e JSON em mensagem (`bot/saida`). Toda a interpretação
fica no agente. Benefício prático: **se o agente cair, o bot continua entregando os alertas
das automações do Home Assistant**, porque eles publicam direto em `bot/saida`.

### 2.2 Por que o 3D lê o broker diretamente

O navegador não fala MQTT puro (TCP), mas o Mosquitto expõe um listener **WebSocket** na
porta 9001. A cena usa `mqtt.js` no browser e assina os mesmos tópicos do Home Assistant.
Consequência: não existe “dado do dashboard” e “dado da simulação” — existe **uma única
fonte de verdade**. O 3D é um consumidor, exatamente como o HA.

---

## 3. Modelo de tópicos

Hierarquia `fazenda/<área>/<grandeza>` com separação entre **estado** (publicado pelo
dispositivo) e **comando** (publicado por quem controla), convenção herdada do Homie/HA:

| Tipo | Exemplo | Retained |
|---|---|---|
| Telemetria | `fazenda/estufa/temperatura` | sim |
| Estado de atuador | `fazenda/irrigacao/state` | sim |
| Comando de atuador | `fazenda/irrigacao/set` | não |
| Sistema | `fazenda/sistema/estacao_online` | sim |
| Ponte do bot | `bot/entrada`, `bot/saida` | não |

**Descoberta automática.** O simulador publica mensagens de *MQTT Discovery*
(`homeassistant/sensor/fazenda_temperatura/config` etc.) com `device`, `unique_id`,
`state_topic` e `command_topic`. Assim, entidades e cartões aparecem no HA sem configuração
manual — e a configuração fica **versionada no repositório**, atendendo ao entregável
“configuração do Home Assistant exportada”.

---

## 4. Agente LLM

Ciclo de *function calling* (até 5 rodadas): o modelo recebe o catálogo de ferramentas,
escolhe uma, o código executa, o resultado volta como `role: "tool"` e o modelo formula a
resposta final.

| Tool | Entrada | Fonte | Saída |
|---|---|---|---|
| `ler_sensor` | `nome` | cache MQTT | valor + idade da leitura |
| `consultar_historico` | `sensor`, `horas` | REST `/api/history/period` | média, mín, máx, tendência |
| `controlar_dispositivo` | `dispositivo`, `acao`, `duracao_min` | MQTT `/set` | executado ou confirmação pendente |
| `criar_alerta` | `sensor`, `condicao`, `valor` | arquivo JSON | id da regra |
| `listar_dispositivos` | — | cache MQTT | atuadores + estado |
| `listar_alertas` | — | arquivo JSON | regras do usuário |
| `criar_agendamento` | `condicoes`, `operador`, `dispositivo`, `acao`, `duracao_min` | arquivo JSON | id da regra |
| `listar_agendamentos` | — | arquivo JSON | regras e IDs do usuário |
| `excluir_agendamento` | `id` | arquivo JSON | remoção pelo ID exato |

**Por que o histórico vem do HA e o presente vem do MQTT:** o broker é ótimo para “agora”
(retained, latência baixa), mas não guarda série temporal. O `recorder` do HA já persiste
todo estado; usar a API REST evita duplicar banco de dados no agente.

**Por que o modelo não escolhe tópicos MQTT:** a ferramenta recebe um *nome de catálogo*
(`irrigacao`), não uma string de tópico. O mapeamento nome → tópico é código fixo. Isso
elimina por construção a classe de falha “LLM publica em tópico arbitrário”.

---

## 5. Decisões de segurança

| Medida | Implementação | Justificativa |
|---|---|---|
| **Números autorizados** | `WHATSAPP_ALLOWED_NUMBERS`, validado no bot **e** no agente | defesa em profundidade: um número desconhecido não chega ao modelo |
| **Allowlist de ações** | catálogo fixo em `agent/src/catalogo.js` | impede injeção de tópico e limita o raio de ação do modelo |
| **Confirmação** | ligações sensíveis pelo agente ou comandos `/regar` e `/atuador` pedem `SIM` por texto; validade de 5 min | reduz acionamentos acidentais e ambiguidade de transcrição |
| **Limite de tempo** | agente agenda desligamento; simulador aplica teto por atuador (irrigação: `IRRIGACAO_MAX_MIN`, padrão 15; aerador: 30 min; alimentador: 1 min; bomba do lago: 10 min) | o limite não depende do acerto do modelo nem do processo do agente |
| **Rate limit** | janela deslizante de 60 s por número | evita loop de custo na API e spam |
| **Log de auditoria** | JSONL com número, texto, tools e resposta | rastreabilidade exigida no enunciado |
| **Agendamentos** | dono por número autorizado, catálogo fixo, 1–8 condições e duração limitada | impede criar regras fora do catálogo ou sem responsável |
| **Fallback** | comandos `/status`, `/regar`, `/ventilar`, `/luz`, `/atuador`, `/desligar`, `/cenario`, `/alertas`, `/agendamentos` e `/cancelar_*` | o sistema permanece operável sem LLM |
| **Segredos** | `.env` fora do git; sessão `.wwebjs_auth/` ignorada | evita vazamento de token/sessão |

**Escolha de projeto — lista vazia bloqueia tudo.** Se `WHATSAPP_ALLOWED_NUMBERS` não estiver
configurada, o agente recusa todas as mensagens. Preferimos indisponibilidade a exposição.

Ligações de irrigação, aerador, alimentador e bomba do lago sempre exigem confirmação textual
em pedidos interativos ao agente. Os comandos diretos `/regar` e `/atuador` também pedem `SIM`
por texto. A entrada de voz do WhatsApp nunca pode confirmar uma ação sensível. Agendamentos
criados previamente pelo usuário são a exceção deliberada: exigem duração e disparam
automaticamente na transição da condição. O simulador mantém um limite de duração próprio
(irrigação: 15 min por padrão, ajustável entre 1 e 60) e repetir `ON` não reinicia esse temporizador.

---

## 6. Tratamento de falhas

| Falha | Mecanismo | Efeito observável |
|---|---|---|
| Estação para de publicar | `expire_after: 45s` no `binary_sensor` | HA marca `unavailable`; automação avisa no WhatsApp |
| Agente LLM indisponível | `try/catch` no fluxo | resposta orientando usar comandos diretos |
| Broker reinicia | `retain` + reconexão automática | entidades recuperam último estado |
| Irrigação esquecida ligada | timer do agente **e** teto do simulador | desligamento automático no limite do atuador (15 min para irrigação) |
| Transcrição de áudio falha | erro tratado no bot | usuário recebe aviso para enviar texto; nada é publicado no agente |
| Navegador perde conexão | reconexão `mqtt.js` + indicador no HUD | 3D mostra “sem conexão com o broker” |

O cenário `falha_sensor` existe justamente para **demonstrar** esse caminho no vídeo.

---

## 7. Desafios de criatividade

**1. Gêmeo digital 3D (integração extra).** A cena não é decoração: umidade do solo controla
a cor da terra e a murcha das plantas; temperatura altera céu e sol; irrigação liga os
aspersores; exaustor gira; iluminação acende. O mesmo broker alimenta HA e navegador.

**2. Resumo diário inteligente.** Às 18h o HA publica um relatório com médias e extremos de
24h, calculados pela integração `statistics`, direto no WhatsApp.

Ambos reaproveitam a infraestrutura existente — nenhum serviço extra foi necessário.

---

## 8. Limitações e próximos passos

- **Sensor simulado.** Trocar por ESP32 + DHT22/BME280 + sensor capacitivo de solo exige
  apenas substituir `sensor-sim/`; tópicos e entidades permanecem idênticos.
- **Um único canteiro.** O modelo de tópicos já prevê `fazenda/canteiro<N>/...`, então
  escalar é adicionar índices, não redesenhar.
- **Histórico em SQLite local.** Para produção, migrar para InfluxDB + Grafana.
- **whatsapp-web.js não é oficial.** Para produção, usar a API oficial do WhatsApp Business.
- **Assistente sem visão.** Fotos de pragas/folhas não são interpretadas; seria o próximo
  passo natural do “agrônomo digital”.

---

## 9. Domínios de telemetria

O simulador mantém o contrato MQTT antigo da estufa e acrescenta três famílias de tópicos:

| Domínio | Exemplos | Natureza do dado |
|---|---|---|
| Rebanho | `fazenda/rebanho/bovinos_total`, `bezerros`, `vacinas_pendentes`, `vida_util_media_anos` | Agregados sintéticos para a demonstração |
| Lago | `fazenda/lago/oxigenio_dissolvido`, `ph`, `amonia`, `turbidez`, `nivel_agua` | Medidas sintéticas de sondas multiparâmetros |
| Energia | `fazenda/energia/consumo_potencia`, `geracao_solar`, `bateria_percentual` | Medidas sintéticas de medidor/inversor |

Todos os sensores são anunciados por MQTT Discovery e usam unidades explícitas. O catálogo
`sensor-sim/src/entidades.js` centraliza chaves, tópicos, unidades e limites dos controles.
O catálogo do agente mantém os mesmos tópicos em `agent/src/catalogo.js`, onde nomes de
atuadores e sensores são convertidos para tópicos permitidos.

O rebanho publica totais e estimativas. O projeto ainda não guarda registros individuais de
animais, histórico clínico, lote de vacina ou genealogia. Esses dados exigem um serviço de
cadastro e persistência, com controle de acesso e retenção definidos.

---

## 10. Ajustes do simulador e visualização

O painel 3D mostra rebanho, lago e painéis solares. A seção **Ajustar sensores do simulador**
publica um objeto JSON em `fazenda/simulador/ajustes/set`. O simulador aceita apenas chaves
presentes em `FAIXAS_AJUSTE`, limita cada valor à faixa definida e confirma os valores ativos
em `fazenda/simulador/ajustes/state`. O comando `{"limpar":true}` retira as substituições e
retoma os valores calculados pelo motor.

O Home Assistant, o agente e o painel recebem as leituras pelos tópicos MQTT normais. Assim,
os ajustes ativam os mesmos alertas e agendamentos acionados pela simulação contínua. O
processo do simulador mantém os limites máximos de duração dos atuadores mesmo quando o
comando vem do HA, do agente ou do navegador.

---

## 11. Agendamentos por condição

`agent/src/agendamentos.js` persiste regras em `agent/data/agendamentos.json`. Cada regra
tem um dono (número autorizado), entre uma e oito condições, um operador de grupo (`todas`
ou `qualquer`), um atuador permitido, a ação e, para ações sensíveis, uma duração limitada.

O ciclo é por transição: ao cruzar de falso para verdadeiro, executa uma vez e notifica o
responsável em `bot/saida`; quando a condição volta a falso, a regra rearma. Leituras ausentes
ou com mais de 90 segundos não acionam regras. No primeiro conjunto completo após a partida
do agente, o estado atual só forma a linha de base, evitando execução inesperada após reinício.

Comandos disponíveis no WhatsApp:

- “Quando o oxigênio cair abaixo de 5 e a amônia passar de 0,5, ligue o aerador por 10 minutos.”
- `/agendamentos`
- `/cancelar_agendamento <id>`

Para ações sensíveis, a duração é obrigatória e o simulador impõe um teto independente: irrigação
usa `IRRIGACAO_MAX_MIN`, aerador até 30 minutos, alimentador até 1 minuto e bomba do lago até
10 minutos. Os números de demonstração devem ser revisados para a espécie e o equipamento reais.

---

## 12. Reconhecimento de voz

O painel 3D usa `SpeechRecognition` ou `webkitSpeechRecognition` quando disponíveis no
navegador. A transcrição aparece antes da execução. O parser local aceita somente consultas
do catálogo, cenários conhecidos e comandos de atuadores permitidos. Ações sensíveis pedem
confirmação no navegador. O resultado é publicado em `fazenda/sistema/voz`; o Home Assistant
envia uma notificação ao número fixo de alertas.

O fluxo não encaminha a transcrição como se fosse uma mensagem autenticada do WhatsApp. O
reconhecimento depende do suporte do navegador e de acesso ao microfone; o sistema continua
operável por botões e comandos WhatsApp quando a API de fala não está disponível.

Mensagens de voz individuais do WhatsApp podem usar o endpoint `/audio/transcriptions` do
provedor configurado, com `WHATSAPP_AUDIO_MODEL`. O bot valida a allowlist antes de baixar e
encaminhar o áudio, limita o tamanho local a 20 MB e não grava o arquivo. A transcrição é marcada
como entrada de voz, e comandos sensíveis exigem `SIM` ou `NAO` enviado por texto. Desative com
`WHATSAPP_AUDIO_TRANSCRIPTION_ENABLED=false` quando o provedor não oferecer transcrição ou o
envio externo não for desejado.

---

## 13. Preparação e operação

`scripts/iniciar-fazenda.ps1` e `scripts/iniciar-fazenda.sh` preparam dependências, sobem
Mosquitto/Home Assistant e iniciam os serviços Node. Os scripts de parada encerram os processos
e os containers. Segredos e arquivos locais do Home Assistant, sessão WhatsApp e dados do
agente ficam fora do pacote do projeto.

Para uma implantação externa, planeje usuários MQTT distintos por componente, ACLs de tópico,
TLS, autenticação do painel 3D e persistência transacional para agendamentos e cadastros. A
configuração atual atende uma demonstração local com broker autenticado; ela não define ainda
identidades MQTT segregadas nem infraestrutura de produção.

No Compose, as portas de MQTT, WebSocket e Home Assistant ficam ligadas a `127.0.0.1`. Ao
integrar hardware na rede, altere o binding de forma deliberada e configure firewall, TLS e ACLs
antes de expor o broker.
