# 🎬 Bot de Figurinhas com Áudio para WhatsApp

Mande um vídeo para o bot e ele devolve uma **figurinha animada com som** 🔊,
no formato novo do WhatsApp (lançado em novembro de 2026). Quem recebe toca no
alto-falante da figurinha para ouvir.

> ⚠️ **O recurso ainda está sendo liberado aos poucos.** Quem ainda não tem a
> versão nova do WhatsApp vê só a figurinha animada, sem som. Para garantir,
> use `AUDIO_MODE=ambos`, que manda também o áudio como mensagem de voz.
>
> O Baileys ainda não suporta esse formato oficialmente. O bot monta a mensagem
> por conta própria (`src/sound-sticker.js`), com base em engenharia reversa da
> comunidade. Se o WhatsApp mudar o formato, essa parte pode parar de funcionar.
> Nesse caso o bot cai automaticamente para figurinha + mensagem de voz.

## Jeito mais fácil: Windows com dois cliques

1. Baixe o ZIP do projeto e extraia numa pasta (ex.: `Documentos\bot-figurinhas`).
2. Dois cliques em **`INSTALAR.bat`**: instala Node.js, ffmpeg e as bibliotecas.
   Se o Windows perguntar se pode instalar, clique em **Sim**.
3. Dois cliques em **`INICIAR.bat`**: digite o número do WhatsApp do bot
   (com 55 e DDD, ex.: `5511999999999`).
4. Vai aparecer um código como `ABCD-1234`. No celular do bot, abra
   **WhatsApp → Aparelhos conectados → Conectar aparelho → Conectar com número de telefone**
   e digite o código.
5. Pronto! Deixe a janela aberta enquanto quiser o bot ligado. Da próxima vez,
   é só dar dois cliques em `INICIAR.bat`.

> Se o Windows mostrar "O Windows protegeu o computador", clique em
> **Mais informações → Executar assim mesmo**.

## Outros sistemas (Mac / Linux)

Requisitos: Node.js 20+ e ffmpeg (`brew install ffmpeg` ou `sudo apt install ffmpeg`).

```bash
npm install
cp .env.example .env      # edite e coloque seu número em PAIRING_NUMBER
npm start
```

Sem `PAIRING_NUMBER`, o bot mostra um QR code no terminal para escanear.
A sessão fica salva na pasta `auth/` (ou em `AUTH_DIR`), então você só conecta uma vez.
Se o WhatsApp desconectar o bot, ele apaga a sessão antiga sozinho e, ao iniciar
de novo, gera um código novo.

## Servidor 24h

Veja [`docs/HOSPEDAGEM.md`](docs/HOSPEDAGEM.md) (Docker em VPS, Railway, Fly.io).

## Como usar

| Onde | O que fazer |
|------|-------------|
| Privado | Só mandar o vídeo ou GIF |
| Grupo | Vídeo com legenda `!fig`, ou responder a um vídeo com `!fig` |
| Qualquer lugar | `!fig crop` recorta o centro (sem bordas transparentes) |
| Qualquer lugar | `!ajuda` mostra o menu |

## Configuração (variáveis de ambiente, opcionais)

| Variável | Padrão | O que faz |
|----------|--------|-----------|
| `STICKER_PACK` | `Figurinhas com Áudio` | Nome do pacote na figurinha |
| `STICKER_AUTHOR` | `Bot` | Autor da figurinha |
| `MAX_SECONDS` | `8` | Duração máxima usada do vídeo |
| `MAX_VIDEO_MB` | `30` | Tamanho máximo do vídeo recebido |
| `PREFIX` | `!` | Prefixo dos comandos |
| `PAIRING_NUMBER` | vazio | Número do bot (55 + DDD + número). Vazio = login por QR code |
| `AUTH_DIR` | `auth` | Pasta onde a sessão do WhatsApp fica salva |
| `LOG_LEVEL` | `warn` | Detalhe dos logs (`debug` para investigar problemas) |
| `AUDIO_MODE` | `nativo` | `nativo`: figurinha com som · `ambos`: figurinha com som + mensagem de voz · `separado`: figurinha muda + mensagem de voz |

As variáveis podem ficar num arquivo `.env` (veja `.env.example`). Variáveis definidas no sistema têm prioridade sobre o `.env`.

## Testes

```bash
npm test
```

## Estrutura

- `src/index.js`: conexão com o WhatsApp (Baileys) e comandos
- `src/converter.js`: ffmpeg, vídeo → WebP animado + áudio Opus
- `src/exif.js`: grava o nome do pacote e o autor na figurinha
- `src/sound-sticker.js`: monta e envia a figurinha com som nativa
- `src/pairing.js`: validação do número e espera entre reconexões
- `INSTALAR.bat` / `INICIAR.bat`: instalação e início no Windows
- `web/figurinha-sonora.html`: versão app web (sem bot)

> O bot usa o Baileys, uma biblioteca não oficial. Use com moderação:
> o WhatsApp pode banir números que mandam muitas mensagens automáticas.
