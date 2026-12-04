docker --version
> Docker version 29.9.3, build 5457199
docker compose version
> Docker Compose version v5.7.0
instalação do node + npm
> winget install --id OpenJS.NodeJS.24 --exact

4. Configure as senhas e variáveis

Copy-Item .\.env.example .\.env
Copy-Item .\farm3d\.env.example .\farm3d\.env
notepad .env

5. Gere a senha do broker MQTT

.\scripts\gerar-senha-mqtt.ps1
> 12345

Inicie o Mosquitto e o Home Assistant:
> docker compose up -d

Caso não execute o conteiner no mosquito.

docker compose down
docker run --rm --user 0:0 `
  -v "C:/Nicacio/IoT/tiot-projeto-final/mosquitto/config:/mosquitto/config" `
  eclipse-mosquitto:2 chmod 644 /mosquitto/config/passwd

  docker compose run --rm --no-deps --entrypoint sh mosquitto -c "ls -l /mosquitto/config/passwd"
  Ela deve aparecer como -rw-r--r--. Em seguida, recrie o broker:

docker compose up -d --force-recreate mosquitto
docker compose logs --tail 30 mosquitto
docker compose up -d --force-recreate mosquitto
docker compose ps mosquitto
docker compose logs --tail 30 mosquitto

docker compose up -d --force-recreate homeassistant

Usuário do Home Assistant
Usuário: tecnologias
Senha: 12345

----------

Abra http://localhost:8123, crie a conta e adicione a integração MQTT:
1. Acesse Configurações → Dispositivos e serviços → Adicionar integração.
2. Selecione MQTT e ative a descoberta.
3. Informe o broker mosquitto, a porta 1883, o usuário fazenda e a senha criada no passo anterior.
Na configuração da integração, use mosquitto como endereço porque o Home Assistant está dentro da rede Docker.

7. Instale as dependências do projeto
Em um terminal aberto na pasta raiz do projeto, execute:
npm --prefix .\sensor-sim ci
npm --prefix .\agent ci
npm --prefix .\whatsapp-bot ci
npm --prefix .\farm3d ci