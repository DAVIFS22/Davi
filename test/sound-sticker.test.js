import { test } from 'node:test';
import assert from 'node:assert/strict';
import { proto } from '@whiskeysockets/baileys';

import { installSoundStickerEncoder, registerAudioForSticker } from '../src/sound-sticker.js';

installSoundStickerEncoder();

/** Lê os campos de primeiro nível de um buffer protobuf: [{ field, wire, value }]. */
function fields(buf) {
  const out = [];
  let o = 0;
  const varint = () => {
    let n = 0, mul = 1, b;
    do { b = buf[o++]; n += (b & 0x7f) * mul; mul *= 128; } while (b & 0x80);
    return n;
  };
  while (o < buf.length) {
    const tag = varint();
    const field = Math.floor(tag / 8), wire = tag & 7;
    if (wire === 0) out.push({ field, wire, value: varint() });
    else if (wire === 2) { const len = varint(); out.push({ field, wire, value: buf.subarray(o, o + len) }); o += len; }
    else throw new Error('wire type inesperado ' + wire);
  }
  return out;
}
const one = (buf, field) => {
  const f = fields(buf).filter((x) => x.field === field);
  assert.equal(f.length, 1, `esperava 1 campo ${field}, achei ${f.length}`);
  return f[0].value;
};

const sticker = () => ({
  url: 'https://mmg.whatsapp.net/x', fileSha256: Buffer.alloc(32, 7), fileEncSha256: Buffer.alloc(32, 8),
  mediaKey: Buffer.alloc(32, 9), mimetype: 'image/webp', isAnimated: true, width: 512, height: 512,
  directPath: '/v/t62/x', fileLength: 1234,
});
const audio = {
  url: 'https://mmg.whatsapp.net/a', mimetype: 'audio/ogg; codecs=opus', ptt: false, seconds: 6,
  fileSha256: Buffer.alloc(32, 1), fileEncSha256: Buffer.alloc(32, 2), mediaKey: Buffer.alloc(32, 3),
  directPath: '/v/t62/a', fileLength: 999,
};

function checkSoundSticker(messageBytes) {
  const top = fields(messageBytes);
  assert.ok(!top.some((f) => f.field === 26), 'stickerMessage não deve ficar solto no nível de cima');
  const wrapper = one(messageBytes, 134);                 // audioStickerMessage
  const inner = one(wrapper, 1);                          // FutureProofMessage.message
  const stickerBytes = one(inner, 26);                    // Message.stickerMessage
  const audioBytes = one(stickerBytes, 26);               // StickerMessage.audioMessage
  const s = proto.Message.StickerMessage.decode(stickerBytes);
  const a = proto.Message.AudioMessage.decode(audioBytes);
  assert.equal(s.mimetype, 'image/webp');
  assert.equal(s.isAnimated, true);
  assert.equal(s.width, 512);
  assert.deepEqual(Buffer.from(s.fileSha256), Buffer.alloc(32, 7));
  assert.equal(a.mimetype, 'audio/ogg; codecs=opus');
  assert.equal(a.seconds, 6);
  assert.equal(a.ptt, false);
  assert.deepEqual(Buffer.from(a.mediaKey), Buffer.alloc(32, 3));
}

test('figurinha marcada vira audioStickerMessage (134 > 1 > 26 > 26)', () => {
  const msg = { stickerMessage: sticker(), messageContextInfo: { messageSecret: Buffer.alloc(32, 5) } };
  registerAudioForSticker(msg.stickerMessage, audio);
  const bytes = Buffer.from(proto.Message.encode(msg).finish());
  checkSoundSticker(bytes);
  assert.ok(fields(bytes).some((f) => f.field === 35), 'messageContextInfo continua no nível de cima');
});

test('cópia para os outros aparelhos (deviceSentMessage) também leva o som', () => {
  const msg = { stickerMessage: sticker() };
  registerAudioForSticker(msg.stickerMessage, audio);
  const bytes = Buffer.from(proto.Message.encode({
    deviceSentMessage: { destinationJid: '5511999999999@s.whatsapp.net', message: msg },
  }).finish());
  const dsm = one(bytes, 31);
  checkSoundSticker(one(dsm, 2));
});

test('figurinhas e mensagens comuns não mudam', () => {
  const plain = { stickerMessage: { ...sticker(), fileSha256: Buffer.alloc(32, 42) } };
  const bytes = Buffer.from(proto.Message.encode(plain).finish());
  assert.ok(!fields(bytes).some((f) => f.field === 134));
  assert.equal(proto.Message.decode(bytes).stickerMessage.mimetype, 'image/webp');
  const text = proto.Message.decode(proto.Message.encode({ conversation: 'oi' }).finish());
  assert.equal(text.conversation, 'oi');
});

test('sendSoundSticker: upload real + mensagem final no formato de figurinha com som', async () => {
  const { execFileSync } = await import('node:child_process');
  const { mkdtempSync, readFileSync } = await import('node:fs');
  const { tmpdir } = await import('node:os');
  const path = (await import('node:path')).default;
  const { videoToStickerWithAudio } = await import('../src/converter.js');
  const { sendSoundSticker } = await import('../src/sound-sticker.js');

  const dir = mkdtempSync(path.join(tmpdir(), 'snd-'));
  const vid = path.join(dir, 'v.mp4');
  execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-f', 'lavfi', '-i', 'testsrc2=size=640x360:rate=30:duration=4',
    '-f', 'lavfi', '-i', 'sine=frequency=440:duration=4', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-shortest', vid]);
  const conv = await videoToStickerWithAudio(readFileSync(vid));
  assert.ok(conv.audioSeconds > 3.5 && conv.audioSeconds < 4.5, `duração ${conv.audioSeconds}`);

  const uploads = [];
  let relayed;
  const sock = {
    user: { id: '5511000000000@s.whatsapp.net' },
    waUploadToServer: async (_stream, { mediaType }) => {
      uploads.push(mediaType);
      return { mediaUrl: `https://mmg.whatsapp.net/${mediaType}`, directPath: `/v/${mediaType}` };
    },
    relayMessage: async (jid, message, opts) => {
      relayed = { jid, bytes: Buffer.from(proto.Message.encode(message).finish()), message, opts };
    },
  };
  await sendSoundSticker(sock, '5511999999999@s.whatsapp.net', {
    sticker: conv.sticker, audio: conv.audio, seconds: conv.audioSeconds,
  });

  assert.deepEqual(uploads.sort(), ['audio', 'sticker']);
  assert.ok(relayed.message.stickerMessage, 'Baileys continua vendo uma figurinha (mediatype=sticker)');
  const stickerBytes = one(one(one(relayed.bytes, 134), 1), 26);
  const a = proto.Message.AudioMessage.decode(one(stickerBytes, 26));
  const s = proto.Message.StickerMessage.decode(stickerBytes);
  assert.equal(a.url, 'https://mmg.whatsapp.net/audio');
  assert.equal(a.seconds, 4);
  assert.equal(a.mediaKey.length, 32);
  assert.equal(s.url, 'https://mmg.whatsapp.net/sticker');
  assert.equal(s.isAnimated, true);
});
