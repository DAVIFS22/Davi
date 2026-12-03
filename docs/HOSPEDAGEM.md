# Hospedando o bot em um servidor

Este guia mostra como deixar o bot ligado 24 horas por dia em um servidor,
sem precisar do seu computador aberto. Ele usa o **Docker**, que empacota o bot
junto com o Node.js e o ffmpeg, então você não precisa instalar nada disso à mão.

Você vai precisar de:

- Um servidor Linux (uma **VPS**) com Ubuntu ou Debian e acesso por SSH.
  Para este bot, 1 GB de RAM costuma bastar.
- O celular com o número de WhatsApp que vai ser o bot.

> **Por que código em vez de QR code?** No servidor não dá para escanear um QR
> pela tela com facilidade. Com a variável `PAIRING_NUMBER`, o bot mostra um
> **código de 8 letras/números** no log, e você digita esse código no celular.

---

## Parte 1: deploy em uma VPS com Docker

### 1. Entre no servidor

No seu computador, abra o terminal e conecte por SSH (troque pelo IP do seu servidor):

```bash
ssh root@IP_DO_SERVIDOR
```

### 2. Instale o Docker e o Git

O jeito mais simples é o script oficial do Docker:

```bash
curl -fsSL https://get.docker.com | sh
apt-get install -y git
```

Confira se funcionou:

```bash
docker --version
```

### 3. Baixe o código do bot

```bash
git clone https://github.com/SEU_USUARIO/SEU_REPOSITORIO.git bot-figurinhas
cd bot-figurinhas
```

(Troque pelo endereço do seu repositório. Se ele for privado, o GitHub vai
pedir usuário e um *token* de acesso no lugar da senha.)

### 4. Monte a imagem do bot

```bash
docker build -t bot-figurinhas .
```

Demora alguns minutos na primeira vez (baixa o Node.js e o ffmpeg).

### 5. Ligue o bot

Troque `5511999999999` pelo número do bot: **DDI + DDD + número**, só dígitos.

```bash
docker run -d \
  --name bot-figurinhas \
  --restart unless-stopped \
  -v bot-figurinhas-sessao:/data/auth \
  -e PAIRING_NUMBER=5511999999999 \
  -e STICKER_AUTHOR="Seu Nome" \
  bot-figurinhas
```

O que cada parte faz:

| Parte | Para que serve |
|-------|----------------|
| `-d` | Roda em segundo plano |
| `--restart unless-stopped` | Religa o bot sozinho se ele cair ou se o servidor reiniciar |
| `-v bot-figurinhas-sessao:/data/auth` | Guarda a sessão do WhatsApp num *volume*, para não precisar parear de novo quando você atualizar o bot |
| `-e PAIRING_NUMBER=...` | Ativa o login por código |
| `-e STICKER_AUTHOR=...` | Qualquer outra configuração (veja `.env.example`) |

> Prefere um arquivo de configuração? Copie `cp .env.example .env`, edite o
> `.env` e troque as linhas `-e ...` por `--env-file .env`.

### 6. Pegue o código de pareamento nos logs

```bash
docker logs -f bot-figurinhas
```

Vai aparecer algo assim:

```
====================================================
  CÓDIGO DE PAREAMENTO:   ABCD-1234
====================================================
```

No celular do bot:

1. Abra o **WhatsApp → Aparelhos conectados → Conectar aparelho**
2. Toque em **"Conectar com número de telefone"**
3. Digite o código

Quando aparecer `✅ Bot conectado!` no log, está pronto. Aperte `Ctrl + C`
para sair dos logs (o bot continua rodando).

Se o código expirar antes de você digitar, reinicie o bot para gerar outro:
`docker restart bot-figurinhas`.

### Comandos úteis

```bash
docker logs -f bot-figurinhas      # ver o que o bot está fazendo
docker restart bot-figurinhas      # reiniciar
docker stop bot-figurinhas         # desligar
docker start bot-figurinhas        # ligar de novo
```

### Atualizar o bot para uma versão nova

```bash
cd bot-figurinhas
git pull
docker build -t bot-figurinhas .
docker rm -f bot-figurinhas
# rode de novo o mesmo "docker run" do passo 5
```

Como a sessão está no volume `bot-figurinhas-sessao`, não precisa parear de novo.

### Desconectar / trocar de número

Para começar do zero (por exemplo, se aparecer "Sessão encerrada" no log):

```bash
docker rm -f bot-figurinhas
docker volume rm bot-figurinhas-sessao
# rode de novo o "docker run" do passo 5 (com o número novo, se for o caso)
```

---

## Parte 2: plataformas como Railway ou Fly.io

Essas plataformas montam o bot a partir do `Dockerfile` do repositório. Os
nomes dos menus mudam de uma para outra, mas os pontos são sempre os mesmos:

1. **Crie o projeto a partir do repositório do GitHub.** A plataforma deve
   detectar o `Dockerfile` sozinha.
2. **Adicione um disco persistente (volume)** e monte em `/data/auth`.
   Sem isso a sessão some a cada deploy e você precisa parear de novo.
   Se a plataforma só deixar montar em outro caminho, monte onde ela permitir
   e defina a variável `AUTH_DIR` com esse caminho.
3. **Configure as variáveis de ambiente** no painel: no mínimo
   `PAIRING_NUMBER`, e as outras que quiser (lista completa em `.env.example`).
4. **Abra os logs** do serviço no painel (ou pela ferramenta de linha de
   comando da plataforma) para ver o código de pareamento e digitá-lo no
   celular, como no passo 6 acima.
5. **Rode só uma cópia (uma instância) do bot.** Duas cópias usando a mesma
   sessão do WhatsApp ficam derrubando uma à outra.

O bot não abre nenhuma porta nem site, então não é preciso configurar
domínio, porta ou "health check" HTTP. Se a plataforma perguntar o tipo de
serviço, escolha *worker* (segundo plano), não "web".

Consulte o site de cada plataforma para ver planos e preços atuais.

---

## Problemas comuns

- **`PAIRING_NUMBER inválido`**: use DDI + DDD + número, de 10 a 15 dígitos,
  ex.: `5511999999999`. Não comece com `0`.
- **"Conexão caiu ... Reconectando em Xs"**: normal de vez em quando. O bot tenta
  de novo esperando 2s, 4s, 8s... até 60s entre as tentativas.
- **"Sessão encerrada"**: o aparelho foi desconectado pelo celular. Apague o
  volume da sessão (veja "Desconectar / trocar de número") e pareie de novo.
- **O código não aparece**: confira se a sessão já não está pareada (se estiver,
  o bot conecta direto, sem código). Para ver mais detalhes, rode com
  `-e LOG_LEVEL=info`.
