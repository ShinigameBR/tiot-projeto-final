# 🌱 Fazenda Inteligente — IoT + MQTT + Home Assistant + WhatsApp + Agente LLM

Projeto da **Unidade III — Sistema IoT Inteligente com Agente LLM**.

Versão customizada do Home Assistant voltada para **agricultura de pequeno e médio porte**:
uma estufa monitorada por sensores, com irrigação, exaustão e iluminação automatizadas,
um agente LLM que conversa por WhatsApp e um **gêmeo digital 3D** que reage em tempo real
aos mesmos dados.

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
| Sensor + atuadores | `sensor-sim/` | Publica telemetria, simula cenários, obedece comandos, aplica limites de segurança |
| Broker | `mosquitto/` | MQTT + MQTT Discovery + WebSocket para o navegador |
| Dashboard e automações | `homeassistant/` | Tema, dashboard em YAML, 5 automações determinísticas |
| Bot WhatsApp | `whatsapp-bot/` | **Apenas ponte** `WhatsApp ↔ MQTT` (sem lógica de decisão) |
| Agente LLM | `agent/` | Interpreta linguagem natural, chama tools, aplica segurança |
| Gêmeo digital | `farm3d/` | Cena Three.js que lê o mesmo broker |

---

## 2. Pré-requisitos

- **Docker Desktop** (com `docker compose`)
- **Node.js 20+** (testado no 24)
- Um **chip de WhatsApp secundário** (whatsapp-web.js não é oficial — risco de bloqueio)
- Uma chave de API compatível com OpenAI (padrão: [Groq](https://console.groq.com), gratuito)

---

## 3. Passo a passo

### 3.1 Broker + Home Assistant

```powershell
# 1) Gere a senha do broker (cria mosquitto/config/passwd, fora do git)
./scripts/gerar-senha-mqtt.ps1

# 2) Suba os containers
docker compose up -d

# 3) Acompanhe o HA em http://localhost:8123
docker compose logs -f homeassistant
```

> No Linux/macOS use `bash scripts/gerar-senha-mqtt.sh`.

**Primeira execução do HA:** crie a conta em `http://localhost:8123` e depois adicione a
integração MQTT:

1. *Configurações → Dispositivos e serviços → Adicionar integração*
2. Escolha **MQTT**
3. Broker: `mosquitto` · Porta: `1883` · Usuário: `fazenda` · Senha: a mesma do passo 1
4. Marque **“Ativar descoberta”** e conclua

As entidades aparecem sozinhas quando o simulador começar (MQTT Discovery).

### 3.2 Configuração local

```powershell
Copy-Item .env.example .env
# edite .env: MQTT_PASS, LLM_API_KEY, HA_TOKEN, WHATSAPP_ALLOWED_NUMBERS
```

Para gerar o `HA_TOKEN`: no HA, clique no seu perfil (canto inferior esquerdo) →
*Segurança* → *Tokens de acesso de longa duração* → criar.

### 3.3 Dependências e serviços

Cada serviço tem seu próprio `package.json` (instale em cada pasta):

```powershell
cd sensor-sim;    npm install; cd ..
cd agent;         npm install; cd ..
cd whatsapp-bot;  npm install; cd ..
cd farm3d;        npm install; Copy-Item .env.example .env; cd ..
```

Rode em **4 terminais separados**:

```powershell
# 1) Estação + atuadores (comece por aqui)
cd sensor-sim; npm start

# 2) Agente LLM
cd agent; npm start

# 3) Bot do WhatsApp (escaneie o QR Code com o chip secundário)
cd whatsapp-bot; npm start

# 4) Gêmeo digital 3D
cd farm3d; npm run dev
```

| Serviço | URL |
|---|---|
| Home Assistant | http://localhost:8123 |
| Fazenda 3D | http://localhost:5173 |
| MQTT (TCP) | `localhost:1883` |
| MQTT (WebSocket) | `ws://localhost:9001` |

---

## 4. Mapa de tópicos MQTT

| Tópico | Direção | Payload |
|---|---|---|
| `fazenda/estufa/temperatura` | sim → broker | `24.7` (°C) |
| `fazenda/estufa/umidade` | sim → broker | `66.2` (%) |
| `fazenda/canteiro1/umidade_solo` | sim → broker | `54.1` (%) |
| `fazenda/estufa/luminosidade` | sim → broker | `14200` (lx) |
| `fazenda/sistema/estacao_online` | sim → broker | `ON` / `OFF` |
| `fazenda/sistema/cenario` | sim → broker | `normal` \| `onda_calor` \| `seca` \| `falha_sensor` |
| `fazenda/sistema/cenario/set` | qualquer → sim | mesmo domínio acima |
| `fazenda/exaustor/set` · `.../state` | comando · estado | `ON` / `OFF` |
| `fazenda/irrigacao/set` · `.../state` | comando · estado | `ON` / `OFF` |
| `fazenda/iluminacao/set` · `.../state` | comando · estado | `ON` / `OFF` |
| `fazenda/agente/status` | agente (LWT) | `ONLINE` / `OFFLINE` |
| `bot/entrada` | bot → agente | `{"from","number","body","name","timestamp"}` |
| `bot/saida` | agente/HA → bot | `{"to","body"}` |
| `homeassistant/<tipo>/fazenda_<id>/config` | sim → HA | JSON de MQTT Discovery |

Todos os tópicos de estado são **retained**: quem entra depois já vê o último valor.

---

## 5. Entidades criadas no Home Assistant

| Entidade | Origem |
|---|---|
| `sensor.fazenda_temperatura` | Discovery |
| `sensor.fazenda_umidade` | Discovery |
| `sensor.fazenda_umidade_solo` | Discovery |
| `sensor.fazenda_luminosidade` | Discovery |
| `sensor.fazenda_cenario` | Discovery |
| `binary_sensor.fazenda_estacao_online` | Discovery (`expire_after: 45s`) |
| `switch.fazenda_exaustor` | Discovery |
| `switch.fazenda_irrigacao` | Discovery |
| `switch.fazenda_iluminacao` | Discovery |
| `select.fazenda_cenario` | Discovery |
| `sensor.fazenda_temperatura_media_24h` etc. | Integração `statistics` |

**Automações determinísticas** (`homeassistant/automations.yaml`):

1. `[Fazenda] Alerta de temperatura alta` — **requisito mínimo**: ≥ 30 °C por 2 min → WhatsApp
2. `[Fazenda] Alerta de solo seco` — solo < 35% por 5 min → WhatsApp
3. `[Fazenda] Irrigação automática de emergência` — solo < 30% → irriga 8 min sozinho
4. `[Fazenda] Alerta de sensor offline` — estação muda → alerta de falha
5. `[Fazenda] Resumo diário inteligente` — 18h, relatório com métricas de 24h

---

## 6. Ferramentas do agente

| Tool | O que faz | Fonte dos dados |
|---|---|---|
| `ler_sensor` | Leitura atual de um sensor | cache MQTT |
| `consultar_historico` | Média, mín, máx e tendência em N horas | API REST do HA (`/api/history`) |
| `controlar_dispositivo` | Liga/desliga atuador, com duração opcional | MQTT (`/set`) |
| `criar_alerta` | Cria alerta persistente com limiar do usuário | `agent/data/alertas.json` |
| `listar_dispositivos` | Atuadores e estado atual | cache MQTT |
| `listar_alertas` | Alertas criados pelo usuário | memória do agente |

> 6 ferramentas implementadas (o mínimo exigido é 3).

---

## 7. Camada de segurança

| Medida | Onde | Como funciona |
|---|---|---|
| **Números autorizados** | `whatsapp-bot` + `agent` | `WHATSAPP_ALLOWED_NUMBERS`; lista vazia = ninguém autorizado |
| **Allowlist de ações** | `agent/src/catalogo.js` | O LLM escolhe nomes de um catálogo; **nunca** tópicos MQTT arbitrários |
| **Confirmação** | `agent/src/seguranca.js` | Irrigação exige `SIM` (vale 5 min) antes de qualquer publicação |
| **Limite de tempo** | agente + simulador | Irrigação ≤ `IRRIGACAO_MAX_MIN` (15 min); o simulador desliga sozinho mesmo se o agente falhar |
| **Rate limit** | `agent/src/seguranca.js` | `BOT_RATE_LIMIT_PER_MIN` mensagens por número |
| **Log de auditoria** | `agent/data/auditoria.jsonl` | JSONL com número, mensagem, tools chamadas e resposta |
| **Fallback** | `agent/src/index.js` | `/status`, `/regar`, `/ventilar`, `/luz`, `/desligar` funcionam sem LLM |
| **Segredos** | `.env` + `.gitignore` | Token, senha do broker e chave da API fora do repositório |

Detalhes e justificativas em [`docs/arquitetura.md`](docs/arquitetura.md).

---

## 8. Cenários de demonstração (roteiro do vídeo)

O seletor **Cenário de simulação** existe no dashboard e na fazenda 3D — ou pelo WhatsApp:
`/cenario onda_calor`.

| Cenário | O que acontece | O que mostrar |
|---|---|---|
| `normal` | 24 °C, solo ~58% | dashboard estável |
| `onda_calor` | 36 °C, umidade baixa | automação fixa dispara WhatsApp em 2 min; céu esquenta no 3D |
| `seca` | solo cai a ~14% | alerta de solo seco + irrigação automática; terra escurece ao irrigar |
| `falha_sensor` | estação para de publicar | HA marca `unavailable`, alerta de falha; 3D escurece |

**Comandos para o vídeo:**

```
Tá quente aí? Liga o ventilador se passar de 28°.
Como foi a temperatura nas últimas 3 horas?
Me avisa quando a umidade cair abaixo de 40%.
Liga a irrigação por 8 minutos.        -> pede confirmação -> SIM
Desliga tudo.
```

**Caso de recusa/pedido de confirmação (1 min do roteiro):**
peça `Liga a irrigação por 40 minutos` → o agente limita a 15 min e pede confirmação.
Depois envie uma mensagem de um número **não autorizado** → é ignorada e registrada na auditoria.

---

## 9. Checklist dos requisitos

| Requisito | Status | Onde |
|---|---|---|
| Sensor virtual temp + umidade em MQTT | ✅ | `sensor-sim/` |
| Cenários de simulação (calor, seca, falha) | ✅ | `sensor-sim/src/simulacao.js` |
| Dashboard do HA com gráficos e controles | ✅ | `homeassistant/dashboards/fazenda.yaml` + tema |
| Automação fixa ≥ 30 °C → WhatsApp | ✅ | `automations.yaml` #1 |
| Bot WhatsApp integrado via MQTT | ✅ | `whatsapp-bot/` |
| Agente LLM com ≥ 3 tools | ✅ (6) | `agent/src/ferramentas.js` |
| Camada de segurança completa | ✅ | seção 7 |
| Desafio criativo | ✅ (2) | resumo diário 18h + gêmeo digital 3D |
| Configuração do HA exportada | ✅ | `homeassistant/` |

---

## 10. Solução de problemas

| Sintoma | Causa provável | Solução |
|---|---|---|
| HA não conecta no broker | senha divergente | regenere `passwd` e confira `MQTT_PASS` |
| Entidades não aparecem | descoberta desativada | na integração MQTT, ative *descoberta*; reinicie o simulador |
| `binary_sensor` fica `unavailable` | simulador parado | reinicie `sensor-sim` (expira em 45 s) |
| Agente responde “dificuldade com o modelo” | chave/limite da API | confira `LLM_API_KEY`; comandos diretos continuam |
| `consultar_historico` falha | `HA_TOKEN` ausente | gere token de longa duração |
| 3D não conecta | broker sem WebSocket | verifique a porta `9001` em `docker compose ps` |
| QR Code não aparece | Chromium do puppeteer | `npm install` completo em `whatsapp-bot` |

---

## 11. Uso responsável de IA

> O código deste repositório foi estruturado com apoio de assistentes de código (LLM) para
> geração de scaffolding, revisão e documentação. As decisões de arquitetura, a modelagem dos
> tópicos MQTT, as regras de segurança e os cenários de demonstração foram definidos e validados
> pela dupla, que testou cada fluxo (sensor → broker → dashboard → WhatsApp → agente → atuador).
> Nenhuma resposta do agente é gerada sem consulta a dados reais do broker/Home Assistant, e as
> automações críticas não dependem do modelo. O texto final do documento e do vídeo foi revisado
> e é de responsabilidade dos autores.

---

## 12. Estrutura do repositório

```
.
├── docker-compose.yml         # Mosquitto + Home Assistant
├── .env.example               # variáveis de ambiente (copie para .env)
├── agent/                     # agente LLM (tools, segurança, auditoria, regras)
├── sensor-sim/                # estação virtual + atuadores (MQTT Discovery)
├── whatsapp-bot/              # ponte WhatsApp <-> MQTT
├── farm3d/                    # gêmeo digital Three.js
├── homeassistant/             # configuração exportada (tema, dashboard, automações)
├── mosquitto/config/          # broker
├── docs/arquitetura.md        # documento curto de arquitetura
└── scripts/                   # geração da senha do broker
```
