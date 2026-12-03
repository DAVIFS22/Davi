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

const PACK_NAME = process.env.STICKER_PACK || 'Figurinhas com Áudio';
const AUTHOR = process.env.STICKER_AUTHOR || 'Bot';
const MAX_SECONDS = Number(process.env.MAX_SECONDS || 8);
const MAX_VIDEO_MB = Number(process.env.MAX_VIDEO_MB || 30);
const PREFIX = process.env.PREFIX || '!';
// nativo: figurinha com som do WhatsApp (padrão)
// separado: figurinha muda + áudio como mensagem de voz (jeito antigo)
// ambos: figurinha com som + mensagem de voz, para quem ainda não tem o recurso
const AUDIO_MODE = (process.env.AUDIO_MODE || 'nativo').toLowerCase();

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

async function start() {
  installSoundStickerEncoder();
  const { state, saveCreds } = await useMultiFileAuthState('auth');
  const { version } = await fetchLatestBaileysVersion();

  const sock = makeWASocket({
    version,
    auth: state,
    logger,
    browser: Browsers.ubuntu('Figurinhas'),
    markOnlineOnConnect: false,
  });

  sock.ev.on('creds.update', saveCreds);

  sock.ev.on('connection.update', ({ connection, lastDisconnect, qr }) => {
    if (qr) {
      console.log('\nEscaneie o QR code no WhatsApp (Aparelhos conectados > Conectar aparelho):\n');
      qrcode.generate(qr, { small: true });
    }
    if (connection === 'open') {
      console.log('✅ Bot conectado! Mande um vídeo para o número do bot.');
    }
    if (connection === 'close') {
      const code = lastDisconnect?.error?.output?.statusCode;
      if (code === DisconnectReason.loggedOut) {
        console.log('Sessão encerrada. Apague a pasta "auth" e rode de novo para gerar outro QR.');
        process.exit(1);
      }
      console.log(`Conexão caiu (código ${code}). Reconectando...`);
      setTimeout(start, 2000);
    }
  });

  sock.ev.on('messages.upsert', async ({ messages, type }) => {
    if (type !== 'notify') return;
    for (const msg of messages) {
      handleMessage(sock, msg).catch((err) => console.error('Erro inesperado:', err));
    }
  });
}

start();
