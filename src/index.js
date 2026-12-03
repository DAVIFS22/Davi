import { rmSync } from 'node:fs';
import makeWASocket, {
  Browsers,
  DisconnectReason,
  downloadMediaMessage,
  fetchLatestBaileysVersion,
  useMultiFileAuthState,
} from '@whiskeysockets/baileys';
import pino from 'pino';
import qrcode from 'qrcode-terminal';

import { videoToStickerWithAudio } from './converter.js';
import { addStickerMetadata } from './exif.js';
import { installSoundStickerEncoder, sendSoundSticker } from './sound-sticker.js';
import { formatPairingCode, normalizePhoneNumber, reconnectDelay } from './pairing.js';

// Lê o arquivo .env (se existir). Variáveis já definidas no ambiente têm prioridade.
try {
  process.loadEnvFile();
} catch (err) {
  if (err.code !== 'ENOENT') console.error('Não consegui ler o arquivo .env:', err.message);
}

const PACK_NAME = process.env.STICKER_PACK || 'Figurinhas com Áudio';
const AUTHOR = process.env.STICKER_AUTHOR || 'Bot';
const MAX_SECONDS = Number(process.env.MAX_SECONDS || 8);
const MAX_VIDEO_MB = Number(process.env.MAX_VIDEO_MB || 30);
const PREFIX = process.env.PREFIX || '!';
// nativo: figurinha com som do WhatsApp (padrão)
// separado: figurinha muda + áudio como mensagem de voz (jeito antigo)
// ambos: figurinha com som + mensagem de voz, para quem ainda não tem o recurso
const AUDIO_MODE = (process.env.AUDIO_MODE || 'nativo').toLowerCase();
// Pasta onde a sessão do WhatsApp fica salva (num servidor, aponte para o disco persistente).
const AUTH_DIR = process.env.AUTH_DIR || 'auth';

// Número do bot para login por código de pareamento (sem QR). Vazio = usa QR code.
let PAIRING_NUMBER = null;
if (process.env.PAIRING_NUMBER?.trim()) {
  try {
    PAIRING_NUMBER = normalizePhoneNumber(process.env.PAIRING_NUMBER);
  } catch (err) {
    console.error(`❌ ${err.message}`);
    process.exit(1);
  }
}

const logger = pino({ level: process.env.LOG_LEVEL || 'warn' });

const HELP = [
  '🎬 *Bot de Figurinhas com Áudio*',
  '',
  'Me mande um *vídeo* ou *GIF* que eu devolvo uma *figurinha animada com som* 🔊',
  '(toque no alto-falante da figurinha para ouvir)',
  '',
  'Em grupos: mande o vídeo com a legenda *!fig* ou responda a um vídeo com *!fig*.',
  'Use *!fig crop* para recortar o centro em vez de deixar bordas transparentes.',
  `Duração máxima: ${MAX_SECONDS}s (o resto é cortado).`,
].join('\n');

/** Desembrulha mensagens efêmeras / view-once. */
function unwrap(message) {
  let m = message;
  for (let i = 0; i < 5 && m; i++) {
    const inner =
      m.ephemeralMessage?.message ||
      m.viewOnceMessage?.message ||
      m.viewOnceMessageV2?.message ||
      m.documentWithCaptionMessage?.message;
    if (!inner) break;
    m = inner;
  }
  return m;
}

function textOf(m) {
  return (
    m?.conversation ||
    m?.extendedTextMessage?.text ||
    m?.videoMessage?.caption ||
    m?.imageMessage?.caption ||
    ''
  ).trim();
}

/** Encontra o vídeo alvo: na própria mensagem ou na mensagem citada. */
function findVideo(msg, m) {
  if (m?.videoMessage) return { message: msg, video: m.videoMessage };

  const ctx = m?.extendedTextMessage?.contextInfo;
  const quoted = unwrap(ctx?.quotedMessage);
  if (quoted?.videoMessage) {
    return {
      message: {
        key: { remoteJid: msg.key.remoteJid, id: ctx.stanzaId, participant: ctx.participant },
        message: quoted,
      },
      video: quoted.videoMessage,
    };
  }
  return null;
}

async function handleMessage(sock, msg) {
  if (!msg.message || msg.key.fromMe) return;
  const jid = msg.key.remoteJid;
  if (jid === 'status@broadcast') return;

  const isGroup = jid.endsWith('@g.us');
  const m = unwrap(msg.message);
  const text = textOf(m).toLowerCase();
  const [cmd, ...args] = text.split(/\s+/);

  if (cmd === `${PREFIX}ajuda` || cmd === `${PREFIX}help` || cmd === `${PREFIX}menu`) {
    await sock.sendMessage(jid, { text: HELP }, { quoted: msg });
    return;
  }

  const isFigCommand = cmd === `${PREFIX}fig` || cmd === `${PREFIX}s` || cmd === `${PREFIX}sticker`;
  const target = findVideo(msg, m);

  // Em conversas privadas, qualquer vídeo vira figurinha.
  // Em grupos, só quando alguém pede com !fig (para não poluir o grupo).
  if (!target) {
    if (isFigCommand) {
      await sock.sendMessage(jid, { text: 'Mande ou responda a um *vídeo* com !fig 🙂' }, { quoted: msg });
    } else if (!isGroup && m?.imageMessage === undefined && text && !text.startsWith(PREFIX)) {
      // primeira mensagem de texto no privado: mostra a ajuda
      await sock.sendMessage(jid, { text: HELP }, { quoted: msg });
    }
    return;
  }
  if (isGroup && !isFigCommand) return;

  const sizeMb = Number(target.video.fileLength || 0) / (1024 * 1024);
  if (sizeMb > MAX_VIDEO_MB) {
    await sock.sendMessage(
      jid,
      { text: `Vídeo muito grande (${sizeMb.toFixed(1)} MB). Limite: ${MAX_VIDEO_MB} MB.` },
      { quoted: msg },
    );
    return;
  }

  await sock.sendMessage(jid, { react: { text: '⏳', key: msg.key } });

  try {
    const buffer = await downloadMediaMessage(
      target.message,
      'buffer',
      {},
      { logger, reuploadRequest: sock.updateMediaMessage },
    );

    const { sticker, audio, audioSeconds } = await videoToStickerWithAudio(buffer, {
      maxSeconds: MAX_SECONDS,
      crop: args.includes('crop'),
    });
    const stickerWithMeta = await addStickerMetadata(sticker, { pack: PACK_NAME, author: AUTHOR });
    await sendResult(sock, jid, msg, { sticker: stickerWithMeta, audio, audioSeconds });

    await sock.sendMessage(jid, { react: { text: '✅', key: msg.key } });
  } catch (err) {
    logger.error({ err }, 'falha ao converter');
    console.error('Erro ao converter:', err.message);
    await sock.sendMessage(jid, { react: { text: '❌', key: msg.key } });
    await sock.sendMessage(
      jid,
      { text: `Não consegui criar a figurinha 😕\n${err.message.split('\n')[0]}` },
      { quoted: msg },
    );
  }
}

async function sendVoiceNote(sock, jid, audio, quoted) {
  await sock.sendMessage(jid, { audio, mimetype: 'audio/ogg; codecs=opus', ptt: true }, { quoted });
}

/** Envia a figurinha (com som, quando houver) conforme AUDIO_MODE. */
async function sendResult(sock, jid, msg, { sticker, audio, audioSeconds }) {
  if (!audio) {
    await sock.sendMessage(jid, { sticker }, { quoted: msg });
    return;
  }

  if (AUDIO_MODE !== 'separado') {
    try {
      const sent = await sendSoundSticker(sock, jid, {
        sticker, audio, seconds: audioSeconds, quoted: msg,
      });
      if (AUDIO_MODE === 'ambos') await sendVoiceNote(sock, jid, audio, sent);
      return;
    } catch (err) {
      // Se o formato novo falhar, cai para o jeito antigo em vez de não mandar nada.
      console.error('Figurinha com som falhou, enviando figurinha + áudio separados:', err.message);
    }
  }

  const sent = await sock.sendMessage(jid, { sticker }, { quoted: msg });
  await sendVoiceNote(sock, jid, audio, sent);
}

function printPairingCode(code) {
  const line = '='.repeat(52);
  console.log(`
${line}
  CÓDIGO DE PAREAMENTO:   ${formatPairingCode(code)}
${line}
  No celular do bot (número +${PAIRING_NUMBER}):
  1. Abra o WhatsApp → Aparelhos conectados → Conectar aparelho
  2. Toque em "Conectar com número de telefone"
  3. Digite o código acima
  (o código vale por poucos minutos; se expirar, reinicie o bot)
${line}
`);
}

let reconnectAttempts = 0;
let reconnectTimer = null;
let currentSock = null;

/** Agenda uma nova conexão com espera crescente (2s, 4s, 8s... até 60s). */
function scheduleReconnect(delayMs) {
  if (reconnectTimer) return;
  reconnectAttempts += 1;
  const delay = delayMs ?? reconnectDelay(reconnectAttempts);
  console.log(`Reconectando em ${Math.round(delay / 1000)}s (tentativa ${reconnectAttempts})...`);
  reconnectTimer = setTimeout(() => {
    reconnectTimer = null;
    start().catch((err) => {
      console.error('Erro ao iniciar a conexão:', err.message);
      scheduleReconnect();
    });
  }, delay);
}

async function start() {
  installSoundStickerEncoder();
  const { state, saveCreds } = await useMultiFileAuthState(AUTH_DIR);
  const { version } = await fetchLatestBaileysVersion();

  const sock = makeWASocket({
    version,
    auth: state,
    logger,
    browser: Browsers.ubuntu('Figurinhas'),
    markOnlineOnConnect: false,
  });
  currentSock = sock;

  const usePairingCode = Boolean(PAIRING_NUMBER) && !state.creds.registered;
  let pairingRequested = false; // um pedido de código por conexão

  const onConnectionUpdate = ({ connection, lastDisconnect, qr }) => {
    if (qr) {
      if (usePairingCode) {
        // O evento "qr" indica que o socket já pode pedir o código de pareamento.
        if (!pairingRequested) {
          pairingRequested = true;
          sock
            .requestPairingCode(PAIRING_NUMBER)
            .then(printPairingCode)
            .catch((err) => {
              pairingRequested = false; // tenta de novo no próximo "qr"
              console.error('Não consegui pedir o código de pareamento:', err.message);
            });
        }
      } else {
        console.log('\nEscaneie o QR code no WhatsApp (Aparelhos conectados > Conectar aparelho):\n');
        qrcode.generate(qr, { small: true });
      }
    }
    if (connection === 'open') {
      reconnectAttempts = 0;
      console.log('✅ Bot conectado! Mande um vídeo para o número do bot.');
    }
    if (connection === 'close') {
      // Solta os listeners deste socket para que ele não reaja mais a nada.
      sock.ev.off('creds.update', saveCreds);
      sock.ev.off('connection.update', onConnectionUpdate);
      sock.ev.off('messages.upsert', onMessages);
      if (sock !== currentSock) return;

      const code = lastDisconnect?.error?.output?.statusCode;
      if (code === DisconnectReason.loggedOut) {
        // A sessão foi desconectada pelo celular (ou expirou): apaga a sessão velha
        // para que a próxima inicialização gere um código/QR novo sozinha.
        console.log('Sessão encerrada pelo WhatsApp. Apagando a sessão antiga...');
        rmSync(AUTH_DIR, { recursive: true, force: true });
        console.log('Rode o bot de novo para conectar outra vez.');
        process.exit(1);
      }
      if (code === DisconnectReason.restartRequired) {
        // Normal logo depois de parear: o WhatsApp pede para reconectar na hora.
        console.log('Pareamento aceito, reiniciando a conexão...');
        scheduleReconnect(500);
        return;
      }
      console.log(`Conexão caiu (código ${code ?? 'desconhecido'}).`);
      scheduleReconnect();
    }
  };

  const onMessages = async ({ messages, type }) => {
    if (type !== 'notify') return;
    for (const msg of messages) {
      handleMessage(sock, msg).catch((err) => console.error('Erro inesperado:', err));
    }
  };

  sock.ev.on('creds.update', saveCreds);
  sock.ev.on('connection.update', onConnectionUpdate);
  sock.ev.on('messages.upsert', onMessages);
}

if (PAIRING_NUMBER) {
  console.log(`Login por código de pareamento ativado para o número +${PAIRING_NUMBER}.`);
}
start().catch((err) => {
  console.error('Erro ao iniciar a conexão:', err.message);
  scheduleReconnect();
});
