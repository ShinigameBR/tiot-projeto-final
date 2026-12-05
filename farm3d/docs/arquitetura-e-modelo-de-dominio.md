# Fazenda Inteligente: arquitetura e modelo de domínio

## Objetivo e limites

O projeto é um gêmeo digital demonstrativo: apresenta estufa e canteiros, rebanho ilustrativo, lago, sistema solar, telemetria MQTT e comandos de atuadores. A cena 3D é uma projeção visual do estado recebido; ela não é a fonte oficial dos dados operacionais.

A implementação atual é uma aplicação web estática. Ela não possui API própria, identidade de usuário, persistência histórica ou cadastro transacional da fazenda. O catálogo em código e o estado em memória organizam o protótipo sem fingir que já existe um backend de domínio.

## Modelo conceitual

```mermaid
erDiagram
  FAZENDA ||--o{ SETOR : possui
  SETOR ||--o{ ATIVO : contem
  ATIVO ||--o{ MEDICAO : produz
  ATIVO ||--o{ COMANDO : recebe
  FAZENDA {
    string id
    string nome
    string fuso_horario
  }
  SETOR {
    string id
    string tipo
    string nome
  }
  ATIVO {
    string id
    string tipo
    string setor_id
  }
  MEDICAO {
    string sensor_id
    number valor
    string unidade
    datetime observada_em
    string qualidade
  }
  COMANDO {
    string id
    string ativo_id
    string estado_desejado
    string status
    datetime solicitado_em
  }
```

### Setores cobertos

| Setor | Exemplos de dados e ativos |
|---|---|
| Estufa e canteiros | temperatura, umidade do ar e solo, luminosidade, exaustor, irrigação e iluminação |
| Piquete e rebanho | bovinos, bezerros, nascimentos, vacinas pendentes |
| Lago e aquicultura | oxigênio dissolvido, pH, amônia, nível, peixes, aerador, bomba e alimentador |
| Energia | consumo, geração solar, bateria e inversor |

Cada setor e ativo deve ter identidade estável e não depender do texto exibido na interface. As leituras precisam carregar unidade, instante de observação, origem e qualidade; comandos precisam registrar solicitante, horário, estado desejado, expiração e confirmação do equipamento.

## Arquitetura aplicada

```mermaid
flowchart TB
  B[Broker MQTT] <--> A[Adaptador MQTT]
  A --> S[Estado validado da fazenda]
  S --> P[Interface e cena Three.js]
  P --> C[Serviço de comandos]
  C --> A
```

| Camada | Responsabilidade | Código |
|---|---|---|
| Domínio | Identidade da fazenda, setores, sensores, atuadores, unidades, tópicos compatíveis e planta espacial | `src/domain/farm-model.js`, `src/domain/farm-layout.js` |
| Aplicação | Estado imutável e validação de entradas; envio, confirmação e timeout de comandos | `src/application/farm-store.js`, `src/application/actuator-command-service.js` |
| Infraestrutura | Traduzir tópicos e payloads MQTT para dados reconhecidos pelo domínio | `src/mqtt.js` |
| Apresentação | Renderizar métricas, controles, voz e cena 3D | `src/main.js`, `src/cena.js`, `index.html` |

O catálogo de sensores e atuadores é a fonte única para metadados, chaves de estado, limites de ajuste e tópicos MQTT. O layout separa medidas e posições físicas do código que cria meshes. A cena conhece Three.js; o adaptador MQTT conhece o protocolo; as regras de domínio não dependem de nenhum dos dois.

## Planta espacial 3D

`src/domain/farm-layout.js` descreve a planta em metros, com eixo Y como altura e X/Z no terreno. Ela registra dimensões e posição da estufa, linhas de canteiros, piquete, lago, painéis solares, caminho e árvores. Os objetos da cena recebem `assetId` em `userData`, permitindo relacionar uma seleção visual a um ativo do domínio em uma evolução futura.

Os três bovinos desenhados hoje são representações ilustrativas. A telemetria `bovinos_total` é uma contagem agregada; ainda não há cadastro individual de animais nem sincronização de cada animal com a cena. O mesmo princípio deve ser respeitado para plantas, peixes e equipamentos simulados.

## Contrato MQTT

O adaptador conserva os tópicos escalares atuais usados pelo simulador e pelo Home Assistant. Ele descarta valores inválidos e normaliza números, booleanos, cenários e ajustes antes de atualizar o estado. Os comandos são publicados com QoS 1 e `retain: false`; o serviço mantém uma solicitação pendente até chegar o estado correspondente ou ocorrer timeout.

Para integrar equipamentos reais, evolua para um envelope versionado. Um exemplo de leitura:

```json
{
  "schemaVersion": 1,
  "farmId": "fazenda-demo-01",
  "assetId": "sensor-temperatura",
  "observedAt": "2026-12-05T12:00:00Z",
  "value": 24.5,
  "unit": "Cel",
  "quality": "good"
}
```

Para comandos físicos, inclua `commandId`, `correlationId`, `requestedBy`, `expiresAt` e uma resposta explícita do dispositivo com o resultado. O estado de um atuador não substitui um ACK correlacionado: uma mudança externa para o mesmo valor não deve confirmar indevidamente um comando pendente. A migração deve ser compatível com os consumidores atuais, com versão de contrato e período de transição.

## Decisões de arquitetura

1. **Monólito modular no navegador para o protótipo.** As responsabilidades são separadas por domínio, aplicação, infraestrutura e apresentação. Não há benefício em introduzir microserviços antes de existir API, persistência e operação distribuída.
2. **Compatibilidade MQTT preservada.** Os tópicos escalares existentes permanecem; o adaptador é a fronteira de tradução para possibilitar uma evolução versionada sem espalhar detalhes MQTT.
3. **Estado atual não é histórico.** O store guarda apenas o último estado conhecido durante a sessão. Séries temporais e auditoria devem ir para um serviço persistente quando forem requisitos.
4. **Geometria não é regra de negócio.** O layout contém dimensões, posições e IDs. Three.js constrói a representação, anima elementos e consome o estado do store.
5. **Comando real exige autorização fora do browser.** A confirmação visual melhora a operação, mas não constitui uma regra de segurança confiável.

## Requisitos para produção

- Não distribuir credenciais MQTT permanentes em variáveis `VITE_*`: variáveis usadas pelo Vite podem ser lidas no JavaScript entregue ao navegador. Use um gateway/API no servidor ou credenciais curtas e limitadas por ACL, com TLS e rotação.
- Validar autorização, limites agronômicos, intertravamentos e parada segura no backend ou no controlador do equipamento; nunca depender apenas de `window.confirm`.
- Persistir leituras e comandos com timestamps UTC, identidade de origem, unidade e trilha de auditoria.
- Usar `farmId`, `zoneId` e `assetId` em todas as mensagens para suportar mais de uma fazenda sem misturar telemetria.
- Definir qualidade e validade de leitura; mostrar valor desatualizado como desatualizado, não como dado ao vivo.
- Manter contratos de sensores e atuadores versionados e documentados junto aos produtores e consumidores MQTT.

## Próximas etapas recomendadas

1. Validar com o responsável da fazenda os setores reais, dimensões, posições, culturas, animais, sensores e atuadores; o layout atual é uma planta demonstrativa.
2. Formalizar os schemas MQTT atuais e os limites agronômicos com os projetos do simulador, Home Assistant e agente.
3. Criar API e persistência apenas quando houver requisitos de autenticação, histórico, auditoria, configuração multi-fazenda ou controle operacional.
4. Substituir confirmações visuais por políticas de segurança e ACK correlacionado para qualquer equipamento real.
5. Incrementar a cena com carregamento de ativos por `assetId`, níveis de detalhe e representação agregada para grandes quantidades de animais e plantas.
