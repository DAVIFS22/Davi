/**
 * Figurinha com som nativa do WhatsApp (lançada em nov/2026).
 *
 * Na rede, uma figurinha com som é:
 *
 *   Message
 *    └─ 134 audioStickerMessage (FutureProofMessage)
 *        └─ 1 message (Message)
 *            └─ 26 stickerMessage (StickerMessage: WebP animado)
 *                └─ 26 audioMessage (AudioMessage: Ogg/Opus)
 *
 * O Baileys 7.0.0 ainda não conhece os campos 134 (Message) e 26 (StickerMessage),
 * então este módulo intercepta o encoder de `proto.Message` e acrescenta esses
 * bytes à mão. Formato baseado em engenharia reversa da comunidade
 * (github.com/Jalalkhan96/sound-sticker-whatsapp e
 * github.com/coelhobugado/whatsapp-figurinhas-com-som, ambos MIT): pode mudar
 * quando o WhatsApp ou o Baileys forem atualizados.
 */
import {
  generateWAMessageFromContent,
  prepareWAMessageMedia,
  proto,
} from '@whiskeysockets/baileys';

const FIELD_AUDIO_STICKER_MESSAGE = 134; // Message.audioStickerMessage
const FIELD_FUTURE_PROOF_MESSAGE = 1; // FutureProofMessage.message
const FIELD_STICKER_MESSAGE = 26; // Message.stickerMessage
const FIELD_STICKER_AUDIO = 26; // StickerMessage.audioMessage

// Áudios esperando para ser anexados, indexados pelo hash da figurinha.
// Ficam guardados alguns minutos porque o Baileys pode recodificar a mensagem
// (ex.: reenvio quando o destinatário pede retry).
const pendingAudio = new Map();
const KEEP_MS = 10 * 60 * 1000;

function varint(n) {
  const out = [];
  while (n > 0x7f) {
    out.push((n & 0x7f) | 0x80);
    n = Math.floor(n / 128);
  }
  out.push(n);
  return Buffer.from(out);
}

function lengthDelimited(field, bytes) {
  return Buffer.concat([varint(field * 8 + 2), varint(bytes.length), bytes]);
}

const hashKey = (sticker) =>
  sticker?.fileSha256 ? Buffer.from(sticker.fileSha256).toString('hex') : null;

/** Bytes do valor do campo 134 (o FutureProofMessage com a figurinha + áudio dentro). */
export function buildAudioStickerPayload(stickerMessage, audioMessage) {
  const stickerWithAudio = Buffer.concat([
    Buffer.from(proto.Message.StickerMessage.encode(stickerMessage).finish()),
    lengthDelimited(FIELD_STICKER_AUDIO, Buffer.from(proto.Message.AudioMessage.encode(audioMessage).finish())),
  ]);
  const innerMessage = lengthDelimited(FIELD_STICKER_MESSAGE, stickerWithAudio);
  return lengthDelimited(FIELD_FUTURE_PROOF_MESSAGE, innerMessage);
}

let installed = false;

/** Troca o encoder de proto.Message para incluir o áudio nas figurinhas marcadas. */
export function installSoundStickerEncoder() {
  if (installed) return;
  installed = true;
  const originalEncode = proto.Message.encode;

  proto.Message.encode = function encodeWithSoundSticker(message, writer) {
    const audioMessage = pendingAudio.get(hashKey(message?.stickerMessage))?.audioMessage;
    if (!audioMessage) return originalEncode.call(this, message, writer);

    // A figurinha vai dentro do campo 134; o resto da mensagem segue normal.
    const { stickerMessage, ...rest } = message;
    const w = originalEncode.call(this, rest, writer);
    w.uint32(FIELD_AUDIO_STICKER_MESSAGE * 8 + 2).bytes(
      buildAudioStickerPayload(stickerMessage, audioMessage),
    );
    return w;
  };
}

/** Marca uma figurinha (pelo hash) para receber o áudio quando for codificada. */
export function registerAudioForSticker(stickerMessage, audioMessage) {
  const key = hashKey(stickerMessage);
  if (!key) throw new Error('Figurinha sem fileSha256');
  const prev = pendingAudio.get(key);
  if (prev) clearTimeout(prev.timer);
  const timer = setTimeout(() => pendingAudio.delete(key), KEEP_MS);
  timer.unref?.();
  pendingAudio.set(key, { audioMessage, timer });
}

/**
 * Envia uma figurinha animada com som.
 * @param sock     socket do Baileys
 * @param jid      conversa de destino
 * @param sticker  Buffer do WebP animado 512x512
 * @param audio    Buffer Ogg/Opus mono
 * @param seconds  duração do áudio
 * @param quoted   mensagem a responder (opcional)
 */
export async function sendSoundSticker(sock, jid, { sticker, audio, seconds, quoted }) {
  installSoundStickerEncoder();
  const uploadOptions = { upload: sock.waUploadToServer, mediaUploadTimeoutMs: 60_000 };

  const [visual, sound] = await Promise.all([
    prepareWAMessageMedia({ sticker }, uploadOptions),
    prepareWAMessageMedia(
      { audio, mimetype: 'audio/ogg; codecs=opus', ptt: false, seconds },
      uploadOptions,
    ),
  ]);

  const stickerMessage = visual.stickerMessage;
  stickerMessage.isAnimated = true;
  stickerMessage.width = 512;
  stickerMessage.height = 512;
  const audioMessage = sound.audioMessage;
  audioMessage.seconds = Math.max(1, Math.round(seconds));

  // Mantém stickerMessage no objeto: o Baileys usa isso para marcar o envio como figurinha.
  const msg = generateWAMessageFromContent(
    jid,
    { stickerMessage },
    { userJid: sock.user?.id, ...(quoted ? { quoted } : {}) },
  );

  registerAudioForSticker(msg.message.stickerMessage, audioMessage);
  await sock.relayMessage(jid, msg.message, { messageId: msg.key.id });
  return msg;
}
