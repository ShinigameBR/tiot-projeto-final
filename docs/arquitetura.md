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
| `listar_alertas` | — | memória | regras do usuário |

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
| **Confirmação** | ação sensível retorna `aguardando_confirmacao`; `SIM` executa, validade de 5 min | irrigação errada custa água e encharca o solo |
| **Limite de tempo** | agente agenda desligamento; simulador aplica teto de 15 min independentemente | o limite não depende do acerto do modelo nem do processo do agente |
| **Rate limit** | janela deslizante de 60 s por número | evita loop de custo na API e spam |
| **Log de auditoria** | JSONL com número, texto, tools e resposta | rastreabilidade exigida no enunciado |
| **Fallback** | comandos `/status`, `/regar`, `/ventilar`, `/luz`, `/desligar` | o sistema permanece operável sem LLM |
| **Segredos** | `.env` fora do git; sessão `.wwebjs_auth/` ignorada | evita vazamento de token/sessão |

**Escolha de projeto — lista vazia bloqueia tudo.** Se `WHATSAPP_ALLOWED_NUMBERS` não estiver
configurada, o agente recusa todas as mensagens. Preferimos indisponibilidade a exposição.

**Confirmação só no caminho do LLM.** Comandos diretos (`/regar 5`) não pedem confirmação,
porque são explícitos e têm duração limitada a 5 minutos. A confirmação existe para cobrir
o risco específico do modelo **interpretar errado** uma frase ambígua.

---

## 6. Tratamento de falhas

| Falha | Mecanismo | Efeito observável |
|---|---|---|
| Estação para de publicar | `expire_after: 45s` no `binary_sensor` | HA marca `unavailable`; automação avisa no WhatsApp |
| Agente LLM indisponível | `try/catch` no fluxo | resposta orientando usar comandos diretos |
| Broker reinicia | `retain` + reconexão automática | entidades recuperam último estado |
| Irrigação esquecida ligada | timer do agente **e** teto do simulador | desligamento automático em 15 min |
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
