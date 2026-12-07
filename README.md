# 🌱 Fazenda Inteligente — IoT + MQTT + Home Assistant + WhatsApp + Agente LLM

Projeto da **Unidade III — Sistema IoT Inteligente com Agente LLM**.

Versão customizada do Home Assistant voltada para **agricultura de pequeno e médio porte**:
estufa, rebanho, lago de peixes e energia monitorados por MQTT, com atuadores, automações,
um agente LLM que conversa por WhatsApp e um **gêmeo digital 3D** ligado aos mesmos dados.

> Não há hardware físico: a estação é **simulada**, mas publica em um **broker MQTT real** e
> aciona **entidades reais do Home Assistant**. O caminho é idêntico ao de um ESP32 —
> trocar o simulador por hardware é substituir o publicador dos tópicos.

---

## 1. Arquitetura

```
                    ┌──────────────────────────────────────────────┐
                    │              Mosquitto (broker)              │
                    │        1883 = MQTT     9001 = WebSocket      │
                    └──────────────────────────────────────────────┘
                        ▲        ▲          ▲          ▲        ▲
        publica         │        │          │          │        │  lê/age
                        │        │          │          │        │
             ┌──────────┴──┐  ┌──┴───────┐  │   ┌──────┴────┐   │
             │ sensor-sim  │  │  agente  │  │   │  farm3d   │   │
             │ (estações + │  │   LLM    │  │   │  (3D no   │   │
             │ atuadores)  │  │ + tools  │  │   │ navegador)│   │
             └─────────────┘  └────┬─────┘  │   └───────────┘   │
                                   │        │                   │
                          bot/entrada  bot/saida               │
                                   │        │                   │
                             ┌─────┴────────┴─────┐   ┌─────────┴─────────┐
                             │  whatsapp-bot      │   │ Home Assistant    │
                             │  (ponte, sem       │   │ dashboard +        │
                             │   lógica)          │   │ automações         │
                             └─────────┬──────────┘   └───────────────────┘
                                       │
                                  📱 WhatsApp
```

**Papéis (como o enunciado pede):**

| Componente | Pasta | Responsabilidade |
|---|---|---|
| Sensor + atuadores | `sensor-sim/` | Publica telemetria de estufa, rebanho, lago e energia; aplica cenários, ajustes visuais e limites locais |
| Broker | `mosquitto/` | MQTT + MQTT Discovery + WebSocket para o navegador |
| Dashboard e automações | `homeassistant/` | Dashboards YAML para os quatro domínios e automações determinísticas com notificações WhatsApp |
| Bot WhatsApp | `whatsapp-bot/` | **Apenas ponte** `WhatsApp ↔ MQTT` (sem lógica de decisão) |
| Agente LLM | `agent/` | Interpreta linguagem natural, chama tools, aplica segurança |
| Gêmeo digital | `farm3d/` | Cena Three.js, controles por voz do navegador e painel para ajustar sensores simulados |

As portas de demonstração são publicadas somente em `127.0.0.1`. Para conectar hardware na
rede local, configure exposição, firewall, TLS, usuários e ACLs MQTT explicitamente; não abra
o broker para a rede sem essas medidas.

---

## 2. Pré-requisitos

- **Docker Desktop** (com `docker compose`)
- **Node.js 20+** (testado no 24)
- Um **chip de WhatsApp secundário** (whatsapp-web.js não é oficial — risco de bloqueio)
- Uma chave de API compatível com OpenAI (padrão: [Groq](https://console.groq.com), gratuito)

---

## 3. Passo a passo

### 3.1 Preparar credenciais locais

No PowerShell:

```powershell
Copy-Item .env.example .env
Copy-Item farm3d/.env.example farm3d/.env
Copy-Item homeassistant/secrets.example.yaml homeassistant/secrets.yaml
```

Preencha `.env` com:

- `MQTT_PASS` — a mesma senha gravada em `mosquitto/config/passwd`;
- `LLM_API_KEY` — chave do provedor compatível com OpenAI. O exemplo usa
  `LLM_MODEL=openai/gpt-oss-20b`, compatível com chamadas das ferramentas do agente;
- `WHATSAPP_ALLOWED_NUMBERS` — números autorizados (DDI+DDD+número, só dígitos), separados por vírgula. No Brasil, a comparação reconhece o JID legado de celular sem o nono dígito;
- `WHATSAPP_ALERT_NUMBER` — destino dos alertas automáticos e dos avisos de limite de segurança do simulador;
- `HA_TOKEN` — token de longa duração do Home Assistant, necessário para `consultar_historico`.

As variáveis `WHATSAPP_AUDIO_*` controlam a transcrição de áudio e são opcionais. Em
`farm3d/.env`, use a mesma senha MQTT em `VITE_MQTT_PASS`, o usuário em `VITE_MQTT_USER` e o
endereço WebSocket em `VITE_MQTT_WS_URL`. Preencha `homeassistant/secrets.yaml` com o número
que receberá alertas. Esses arquivos são locais e ignorados pelo Git.

Gere o arquivo de autenticação do Mosquitto com a mesma senha do `.env`:

```powershell
./scripts/gerar-senha-mqtt.ps1
```

No Linux/macOS, use `bash scripts/gerar-senha-mqtt.sh`.

Para obter `HA_TOKEN`, no Home Assistant abra seu perfil → *Segurança* → *Tokens de acesso
de longa duração* → criar.

### 3.2 Iniciar os serviços

O script instala as dependências, inicia Mosquitto e Home Assistant via Docker Compose e
abre os quatro serviços Node. No Windows:

```powershell
powershell -ExecutionPolicy Bypass -File scripts/iniciar-fazenda.ps1
```

No Linux/macOS:

```bash
bash scripts/iniciar-fazenda.sh
```

Para parar, use `scripts/parar-fazenda.ps1` no Windows ou `bash scripts/parar-fazenda.sh`.
Também é possível iniciar cada processo manualmente com `npm start` nas pastas `sensor-sim`,
`agent` e `whatsapp-bot`, e `npm run dev` em `farm3d`. No Windows, use
`-PularInstalacao` para reiniciar sem repetir o `npm ci`. Os testes do agente rodam com
`npm test` dentro de `agent/`.

A interface interativa fica em `http://localhost:5173`. O painel lateral direito organiza em coluna
os blocos de **Ações e estado dos equipamentos**, **Ajustes do simulador** e **Logs** (eventos MQTT
recentes). Cada grupo pode ser expandido/recolhido e o painel pode ser ocultado. Use **Ligar** ou
**Desligar** e acompanhe o estado confirmado pelo MQTT. O exaustor aparece na face frontal da estufa
e gira apenas quando o estado recebido indica que está ligado.

O script de inicialização verifica a sessão do WhatsApp antes de subir os serviços: se não houver
sessão salva, ele abre o bot para login (QR Code) e só continua após a autenticação. Executar
`npm start` dentro de `whatsapp-bot` inicia somente a ponte WhatsApp; use o script da raiz para
iniciar também simulador, agente, Home Assistant e UI.

O bot publica o QR e o estado atual no MQTT para a fazendinha. Se a sessão for removida em
**Aparelhos conectados**, o bot limpa apenas o perfil local revogado, cria um novo cliente e publica
outro QR. Se o QR ou a conexão não avançarem, ele tenta novamente com espera crescente. As variáveis
`MQTT_*` do `.env` da raiz têm prioridade; se não estiverem definidas,
o bot também aceita `VITE_MQTT_*` do `.env` da raiz ou de `farm3d/.env`.

**Primeira execução do Home Assistant:** crie a conta em `http://localhost:8123` e adicione
a integração MQTT em *Configurações → Dispositivos e serviços → Adicionar integração*.
Use o broker `mosquitto`, porta `1883`, usuário `fazenda` e senha configurada no `.env`.
Ative MQTT Discovery; os sensores e atuadores serão registrados quando o simulador iniciar.

O painel 3D usa a Web Speech API do navegador. Permita o acesso ao microfone e revise a
transcrição antes de selecionar **Executar comando**. Mensagens de voz enviadas ao WhatsApp
também podem ser transcritas: somente após a allowlist, o áudio é enviado ao provedor configurado
em `LLM_BASE_URL` para reconhecimento, limitado a 20 MB e sem gravação local. A transcrição segue
para o agente com marcação de origem; comandos sensíveis continuam exigindo confirmação por texto.
Para habilitar no `.env`, use `WHATSAPP_AUDIO_TRANSCRIPTION_ENABLED=true` (já definido no
`.env.example`); em instalações existentes, acrescente essa variável. Use `false` para desativar.
Em navegadores sem reconhecimento de fala, os controles e ajustes MQTT continuam disponíveis.

| Serviço | URL |
|---|---|
| Home Assistant | http://localhost:8123 |
| Fazenda 3D | http://localhost:5173 |
| MQTT (TCP) | `localhost:1883` |
| MQTT (WebSocket) | `ws://localhost:9001` |


### 3.3 Monitoramento operacional

O dashboard do Home Assistant apresenta o estado do broker Mosquitto, a conexão do WhatsApp,
a disponibilidade do agent e os sinais periódicos de atividade dos processos. Também exibe a
última saída resumida do agent e registra falhas operacionais selecionadas na Atividade do
Home Assistant. O monitoramento aproveita o broker MQTT já utilizado pelo projeto e não requer
um serviço de visualização separado.

---

## 4. Mapa de tópicos MQTT

| Tópico | Direção | Descrição do payload |
|---|---|---|
| `fazenda/estufa/temperatura` | simulador → broker | Temperatura da estufa em °C |
| `fazenda/estufa/umidade` | simulador → broker | Umidade relativa do ar em % |
| `fazenda/canteiro1/umidade_solo` | simulador → broker | Umidade do solo em % |
| `fazenda/estufa/luminosidade` | simulador → broker | Luminosidade em lux |
| `fazenda/sistema/estacao_online` | simulador → broker | Estado da estação: ON ou OFF |
| `fazenda/sistema/cenario` | simulador → broker | Cenário atual: normal, onda_calor, seca ou falha_sensor |
| `fazenda/sistema/cenario/set` | Home Assistant/3D/agent → simulador | Solicitação de mudança do cenário |
| `fazenda/sistema/evento` | simulador → broker/Home Assistant | Evento textual quando um atuador é desligado pelo limite local (ex.: `irrigacao_desligado:limite_maximo`) |
| `fazenda/rebanho/<métrica>` | simulador → broker | Indicadores do rebanho: bovinos, bezerros, nascimentos, vacinas e vida útil |
| `fazenda/lago/<métrica>` | simulador → broker | Indicadores do lago: peixes, oxigênio, temperatura, pH, amônia, turbidez, algas, nível e ração |
| `fazenda/energia/<métrica>` | simulador → broker | Consumo, geração solar e carga da bateria |
| `fazenda/<atuador>/set` · `fazenda/<atuador>/state` | comandos · simulador | Comando e estado ON/OFF dos equipamentos. Caminhos reais: `fazenda/exaustor/...`, `fazenda/lago/aerador/...`, `fazenda/energia/inversor/...` |
| `fazenda/simulador/ajustes/set` | fazenda 3D → simulador | Ajustes numéricos temporários das leituras |
| `fazenda/simulador/ajustes/state` | simulador → fazenda 3D | Ajustes temporários atualmente ativos |
| `fazenda/sistema/voz` | fazenda 3D → Home Assistant | Comando reconhecido e resultado para notificação WhatsApp |
| `$SYS/broker/clients/connected` | Mosquitto → Home Assistant | Quantidade atual de clientes conectados ao broker |
| `fazenda/sistema/bot_status` | bot → Home Assistant | Estado da conexão WhatsApp: ONLINE quando pronto; OFFLINE quando indisponível |
| `fazenda/sistema/bot_status_detalhe` | bot → Home Assistant | Etapa da sessão: INICIANDO, AGUARDANDO_QR, AUTENTICADO, PRONTO, REINICIANDO, DESCONECTADO ou FALHA_AUTENTICACAO |
| `fazenda/sistema/bot_heartbeat` | bot → Home Assistant | Horário da última atividade periódica do bot |
| `fazenda/sistema/whatsapp_status` | bot → fazendinha 3D | JSON retido com estado, mensagem e QR Code em texto ANSI enquanto aguarda leitura |
| `fazenda/agente/status` | agent → Home Assistant | Disponibilidade do agent: ONLINE ou OFFLINE |
| `fazenda/agente/heartbeat` | agent → Home Assistant | Horário da última atividade periódica do agent |
| `fazenda/agente/ultima_saida` | agent → Home Assistant | JSON com o texto resumido da saída mais recente |
| `fazenda/monitor/evento` | agent → Home Assistant | Evento operacional com tipo, serviço, descrição e horário; inclui falhas selecionadas do LLM |
| `bot/entrada` | bot → agent | Mensagem recebida: remetente, número, conteúdo, nome e horário |
| `bot/saida` | agent/Home Assistant → bot | Resposta a enviar pelo WhatsApp: destinatário e conteúdo |
| `homeassistant/<tipo>/fazenda_<id>/config` | simulador → Home Assistant | Definição de entidade por MQTT Discovery |

Os estados de sensores, equipamentos e disponibilidade podem manter o valor mais recente para os
consumidores MQTT. Heartbeats representam atividade recente; eventos registram ocorrências
selecionadas e não constituem um histórico completo de logs.

---

## 5. Entidades criadas no Home Assistant

| Entidade | Origem |
|---|---|
| `sensor.fazenda_temperatura`, `sensor.fazenda_umidade`, `sensor.fazenda_umidade_solo`, `sensor.fazenda_luminosidade` | Discovery — estufa |
| `sensor.fazenda_cenario` | Discovery — cenário atual |
| `sensor.fazenda_bovinos_total`, `sensor.fazenda_bezerros`, `sensor.fazenda_nascimentos_ano` | Discovery — rebanho |
| `sensor.fazenda_vacinas_pendentes`, `sensor.fazenda_vida_util_media_anos` | Discovery — indicadores sintéticos do rebanho |
| `sensor.fazenda_peixes_estimados`, `sensor.fazenda_oxigenio_dissolvido`, `sensor.fazenda_temperatura_agua` | Discovery — lago |
| `sensor.fazenda_ph_agua`, `sensor.fazenda_amonia`, `sensor.fazenda_turbidez` | Discovery — lago |
| `sensor.fazenda_algas`, `sensor.fazenda_nivel_agua`, `sensor.fazenda_racao_disponivel` | Discovery — lago |
| `sensor.fazenda_consumo_potencia`, `sensor.fazenda_consumo_diario`, `sensor.fazenda_geracao_solar` | Discovery — energia |
| `sensor.fazenda_geracao_solar_diaria`, `sensor.fazenda_bateria_percentual` | Discovery — energia |
| `binary_sensor.fazenda_estacao_online` | Discovery (`expire_after: 45s`) |
| `switch.fazenda_exaustor`, `switch.fazenda_irrigacao`, `switch.fazenda_iluminacao` | Discovery — estufa |
| `switch.fazenda_aerador_lago`, `switch.fazenda_alimentador_peixes`, `switch.fazenda_bomba_lago` | Discovery — lago |
| `switch.fazenda_inversor_solar` | Discovery — energia |
| `select.fazenda_cenario` | Discovery |
| `sensor.fazenda_mosquitto_clientes_conectados`, `binary_sensor.fazenda_mosquitto_online` | MQTT — atividade e conectividade do Mosquitto |
| `binary_sensor.fazenda_bot_whatsapp`, `sensor.fazenda_bot_whatsapp_status` | MQTT — conexão e etapa da sessão WhatsApp |
| `sensor.fazenda_bot_heartbeat` | MQTT — atividade recente do processo do bot |
| `binary_sensor.fazenda_agent_online`, `sensor.fazenda_agent_heartbeat` | MQTT — disponibilidade e atividade recente do agent |
| `sensor.fazenda_agent_ultima_saida` | MQTT — saída resumida mais recente do agent |
| `sensor.fazenda_temperatura_media_24h`, `sensor.fazenda_temperatura_maxima_24h`, `sensor.fazenda_umidade_minima_24h` | Integração `statistics` |

**Automações determinísticas** (`homeassistant/automations.yaml`):

1. `[Fazenda] Alerta de temperatura alta` — **requisito mínimo**: ≥ 30 °C por 2 min → WhatsApp
2. `[Fazenda] Alerta de solo seco` — solo < 35% por 5 min → WhatsApp
3. `[Fazenda] Irrigação automática de emergência` — solo < 30% → irriga 8 min sozinho
4. `[Fazenda] Alerta de sensor offline` — estação muda → alerta de falha
5. `[Fazenda] Resumo diário inteligente` — 18h, relatório com métricas de 24h
6. Alertas demonstrativos de oxigênio/amônia no lago e bateria baixa
7. Comandos reconhecidos por voz publicados no WhatsApp por um tópico de evento próprio
8. Falhas selecionadas do agent registradas na Atividade do Home Assistant

---

## 6. Ferramentas do agente

| Tool | O que faz | Fonte dos dados |
|---|---|---|
| `ler_sensor` | Leitura atual de um sensor | cache MQTT |
| `consultar_historico` | Média, mín, máx e tendência em N horas | API REST do HA (`/api/history/period`) |
| `controlar_dispositivo` | Liga/desliga atuador, com duração opcional | MQTT (`/set`) |
| `criar_alerta` | Cria alerta persistente com limiar do usuário | `agent/data/alertas.json` |
| `listar_dispositivos` | Atuadores e estado atual | cache MQTT |
| `listar_alertas` | Alertas criados pelo usuário | `agent/data/alertas.json` |
| `criar_agendamento` | Regra `todas` (AND) ou `qualquer` (OR), com 1–8 condições | `agent/data/agendamentos.json` |
| `listar_agendamentos` | Lista regras e IDs do número autorizado | arquivo JSON |
| `excluir_agendamento` | Exclui pelo ID exato | arquivo JSON |

> 9 ferramentas implementadas. Os agendamentos disparam na transição de falso para verdadeiro
> e rearmam quando deixam de ser atendidos; o primeiro conjunto de leituras após reinício é
> apenas a linha de base. Alertas personalizados usam borda de subida com cooldown de 10 min.

---

## 7. Camada de segurança

| Medida | Onde | Como funciona |
|---|---|---|
| **Números autorizados** | `whatsapp-bot` + `agent` | `WHATSAPP_ALLOWED_NUMBERS`; lista vazia = ninguém autorizado |
| **Allowlist de ações** | `agent/src/catalogo.js` | O LLM escolhe nomes de um catálogo; **nunca** tópicos MQTT arbitrários |
| **Confirmação** | agente + fazenda 3D | Ações sensíveis exigem `SIM` no WhatsApp ou confirmação explícita no navegador; agendamentos previamente criados exigem duração e disparam automaticamente |
| **Limite de tempo** | agente + simulador | Irrigação até 15 min; aerador 30 min; alimentador 1 min; bomba do lago 10 min. O simulador aplica o teto localmente |
| **Rate limit** | `agent/src/seguranca.js` | `BOT_RATE_LIMIT_PER_MIN` mensagens por número |
| **Log de auditoria** | `agent/data/auditoria.jsonl` | JSONL com número, mensagem, tools chamadas e resposta |
| **Telemetria no HA** | MQTT + entidades de monitoramento | Exibe estados e atividade operacional resumida do broker, do bot e do agent |
| **Fallback** | `agent/src/index.js` | `/status`, `/regar`, `/ventilar`, `/luz`, `/atuador`, `/desligar`, `/cenario`, `/alertas`, `/agendamentos` e `/cancelar_*` funcionam sem LLM |
| **Segredos** | `.env` + `.gitignore` | Token, senha do broker e chave da API fora do repositório |
| **Agendamentos** | `agent/src/agendamentos.js` | Dono por número autorizado, catálogo fixo, duração limitada e disparo por transição |
| **Ajustes visuais** | `sensor-sim/src/entidades.js` | Chaves aceitas e faixas numéricas validadas antes de publicar telemetria |

Detalhes e justificativas em [`docs/arquitetura.md`](docs/arquitetura.md).

---

## 8. Cenários de demonstração

O seletor **Cenário de simulação** existe no dashboard e na fazenda 3D, e também pode ser acionado
pelo WhatsApp com `/cenario onda_calor`.

| Cenário | O que acontece | O que observar |
|---|---|---|
| `normal` | 24 °C, solo ~58% | Dashboard estável |
| `onda_calor` | 36 °C, umidade baixa | Automação fixa dispara WhatsApp em 2 min; a cena 3D reage ao calor |
| `seca` | solo cai a ~14% | Alerta de solo seco + irrigação automática; o solo escurece ao irrigar |
| `falha_sensor` | estação para de publicar | HA marca `unavailable`, alerta de falha; a cena 3D sinaliza offline |

No painel 3D, abra **Ajustar sensores do simulador** para alterar temporariamente leituras de
rebanho, lago, energia ou estufa. Os ajustes são validados no simulador e publicados nos
mesmos tópicos MQTT consumidos pelo HA e pelo agente.

Exemplos de comandos pelo WhatsApp/agente:

```
Tô quente aí? Liga o ventilador se passar de 28°.
Como foi a temperatura nas últimas 3 horas?
Me avisa quando a umidade cair abaixo de 40%.
Liga a irrigação por 8 minutos.        -> pede confirmação -> SIM
Desliga tudo.
/regar 5                               -> pede confirmação -> SIM
/atuador aerador_lago on 10
/alertas
/cancelar_alerta <id>
/agendamentos
/cancelar_agendamento <id>
/cenario seca
```

No simulador 3D, a transcrição de voz precisa ser revisada antes da execução. Mensagens de voz no
WhatsApp são aceitas somente após validação do número autorizado e usam o provedor configurado em
`LLM_BASE_URL`/`WHATSAPP_AUDIO_MODEL`. Comandos sensíveis continuam exigindo confirmação por texto.

**Exemplo de segurança (confirmação/recusa):**
peça `Liga a irrigação por 40 minutos` — o agente limita a 15 min e pede confirmação.
Depois envie uma mensagem de um número **não autorizado** — ela é ignorada e registrada na auditoria.

---

## 9. Checklist dos requisitos

| Requisito | Status | Onde |
|---|---|---|
| Sensor virtual temp + umidade em MQTT | ✅ | `sensor-sim/` |
| Cenários de simulação (calor, seca, falha) | ✅ | `sensor-sim/src/simulacao.js` |
| Dashboard do HA com gráficos e controles | ✅ | `homeassistant/dashboards/fazenda.yaml` + tema |
| Monitoramento de Mosquitto, bot e agent pelo MQTT | Descrição funcional | seções 3.3, 4 e 5 |
| Automação fixa ≥ 30 °C → WhatsApp | ✅ | `automations.yaml` #1 |
| Bot WhatsApp integrado via MQTT | ✅ | `whatsapp-bot/` |
| Agente LLM com ≥ 3 tools | ✅ (9) | `agent/src/ferramentas.js` |
| Regras com 1–8 sensores (AND/OR) e CRUD | ✅ | `agent/src/agendamentos.js` |
| Indicadores de rebanho, lago e energia | ✅ simulados | `sensor-sim/`, `farm3d/`, `homeassistant/` |
| Reconhecimento de fala e transcrição | ✅ no navegador compatível | `farm3d/src/presentation/voice-controller.js` |
| Ajuste visual e publicação MQTT de leituras | ✅ | `farm3d/` + `sensor-sim/` |
| Limites e allowlist de comandos | ✅ para demonstração local | seção 7 |
| Desafio criativo | ✅ (2) | resumo diário 18h + gêmeo digital 3D |
| Configuração do HA exportada | ✅ | `homeassistant/` |

---

## 10. Solução de problemas

| Sintoma | Causa provável | Solução |
|---|---|---|
| HA não conecta no broker | senha divergente | regenere `passwd` e confira `MQTT_PASS` |
| Entidades não aparecem | descoberta desativada | na integração MQTT, ative *descoberta*; reinicie o simulador |
| `binary_sensor` fica `unavailable` | simulador parado | reinicie `sensor-sim` (expira em 45 s) |
| Agente responde “dificuldade com o modelo” | chave, acesso ou ID do modelo | confira `LLM_API_KEY` e `LLM_MODEL`; teste `openai/gpt-oss-20b`, listado pelo Groq com tool use |
| `consultar_historico` falha | `HA_TOKEN` ausente | gere token de longa duração |
| 3D não conecta | broker sem WebSocket | verifique a porta `9001` em `docker compose ps` |
| QR Code não aparece na fazendinha | bot ou navegador não conectou ao mesmo broker MQTT | confirme que o indicador MQTT da fazendinha está online; confira `MQTT_URL`, `MQTT_USER` e `MQTT_PASS` no `.env` da raiz (ou `VITE_MQTT_*` em `farm3d/.env`) e veja se o log do bot informa conexão com o broker e geração do QR |
| WhatsApp fica em “iniciando” após remover o dispositivo | sessão local revogada ou inicialização sem QR | aguarde a nova tentativa automática; consulte o log do bot para ver o motivo e o estado recebido do WhatsApp |
| Script não inicia | `.env` ou `mosquitto/config/passwd` ausente | siga a seção 3; a senha de `passwd`, `.env` e `farm3d/.env` deve coincidir |
| Voz indisponível | navegador sem suporte/permissão de microfone | use navegador compatível, permita o microfone e acesse por localhost ou HTTPS |
| Áudio do WhatsApp não transcreve | transcrição desativada, `LLM_API_KEY` ausente ou provedor sem `/audio/transcriptions` | confira `WHATSAPP_AUDIO_TRANSCRIPTION_ENABLED`, `WHATSAPP_AUDIO_MODEL` e `LLM_BASE_URL`; envie texto como alternativa |
| 3D não envia comandos ou ajustes | credenciais/URL WebSocket divergentes em `farm3d/.env` | alinhe `VITE_MQTT_WS_URL`, `VITE_MQTT_USER` e `VITE_MQTT_PASS` com o broker e reinicie `npm run dev` |

---

## 11. Uso responsável de IA

> O código deste repositório foi estruturado com apoio de assistentes de código (LLM) para
> geração de scaffolding, revisão e documentação. As decisões de arquitetura, a modelagem dos
> tópicos MQTT, as regras de segurança e os cenários de demonstração foram definidos e validados
> pela dupla. A simulação usa dados sintéticos e a integração com hardware real exige validação
> de calibração, limites, segurança elétrica e critérios veterinários/aquícolas. A resposta do
> agente depende das leituras disponíveis no broker/Home Assistant, e as automações do HA não
> dependem do modelo. O texto final do documento é de responsabilidade dos autores.

---

## 12. Estrutura do repositório

```
.
├── docker-compose.yml         # Mosquitto + Home Assistant
├── .env.example               # variáveis de ambiente (copie para .env)
├── agent/                     # agente LLM, regras de alertas/agendamentos e auditoria
├── sensor-sim/                # estação virtual + atuadores (MQTT Discovery)
├── whatsapp-bot/              # ponte WhatsApp <-> MQTT
├── farm3d/                    # gêmeo digital Three.js
├── homeassistant/             # configuração exportada (tema, dashboard, automações)
├── mosquitto/config/          # broker
├── docs/arquitetura.md        # documento curto de arquitetura
└── scripts/                   # inicialização, encerramento e senha do broker
```
