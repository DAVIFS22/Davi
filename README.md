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

## Requisitos

- Node.js 20 ou mais novo
- ffmpeg instalado (`sudo apt install ffmpeg`, `brew install ffmpeg` ou `winget install ffmpeg`)
- Um número de WhatsApp para o bot (de preferência um chip separado)

## Como rodar

```bash
npm install
npm start
```

Um QR code vai aparecer no terminal. No celular do bot, abra
**WhatsApp → Aparelhos conectados → Conectar aparelho** e escaneie.
A sessão fica salva na pasta `auth/`, então você só escaneia uma vez.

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
| `AUDIO_MODE` | `nativo` | `nativo`: figurinha com som · `ambos`: figurinha com som + mensagem de voz · `separado`: figurinha muda + mensagem de voz |

Exemplo: `STICKER_AUTHOR="Davi" MAX_SECONDS=6 npm start`

## Testes

```bash
npm test
```

## Estrutura

- `src/index.js`: conexão com o WhatsApp (Baileys) e comandos
- `src/converter.js`: ffmpeg, vídeo → WebP animado + áudio Opus
- `src/exif.js`: grava o nome do pacote e o autor na figurinha
- `src/sound-sticker.js`: monta e envia a figurinha com som nativa

> O bot usa o Baileys, uma biblioteca não oficial. Use com moderação:
> o WhatsApp pode banir números que mandam muitas mensagens automáticas.
