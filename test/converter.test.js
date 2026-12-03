import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { videoToStickerWithAudio, MAX_STICKER_BYTES } from '../src/converter.js';
import { addStickerMetadata } from '../src/exif.js';

const dir = mkdtempSync(path.join(tmpdir(), 'fig-test-'));

function makeVideo(name, { withAudio, size = '1280x720', seconds = 12 }) {
  const out = path.join(dir, name);
  const args = ['-y', '-loglevel', 'error', '-f', 'lavfi', '-i', `testsrc2=size=${size}:rate=30:duration=${seconds}`];
  if (withAudio) args.push('-f', 'lavfi', '-i', `sine=frequency=440:duration=${seconds}`, '-c:a', 'aac');
  args.push('-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-shortest', out);
  execFileSync('ffmpeg', args);
  return readFileSync(out);
}

const isAnimatedWebp = (buf) =>
  buf.subarray(0, 4).toString() === 'RIFF' &&
  buf.subarray(8, 12).toString() === 'WEBP' &&
  buf.includes(Buffer.from('ANIM'));

test('vídeo com áudio vira figurinha animada + nota de voz', async () => {
  const { sticker, audio } = await videoToStickerWithAudio(makeVideo('a.mp4', { withAudio: true }));
  assert.ok(isAnimatedWebp(sticker), 'figurinha deve ser WebP animado');
  assert.ok(sticker.length <= MAX_STICKER_BYTES, `figurinha com ${sticker.length} bytes`);
  assert.equal(audio.subarray(0, 4).toString(), 'OggS');
  assert.ok(audio.includes(Buffer.from('OpusHead')));
});

test('vídeo sem áudio devolve audio null', async () => {
  const { sticker, audio } = await videoToStickerWithAudio(
    makeVideo('b.mp4', { withAudio: false, size: '480x854' }), { crop: true });
  assert.ok(isAnimatedWebp(sticker));
  assert.equal(audio, null);
});

test('metadados do pacote são gravados', async () => {
  const { sticker } = await videoToStickerWithAudio(makeVideo('c.mp4', { withAudio: false, seconds: 2 }));
  const withMeta = await addStickerMetadata(sticker, { pack: 'Meu Pack', author: 'Davi' });
  assert.ok(withMeta.includes(Buffer.from('"sticker-pack-name":"Meu Pack"')));
  assert.ok(isAnimatedWebp(withMeta));
});
