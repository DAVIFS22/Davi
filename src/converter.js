import { spawn } from 'node:child_process';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

// Limite do WhatsApp para figurinha animada.
export const MAX_STICKER_BYTES = 500 * 1024;
export const DEFAULT_MAX_SECONDS = 8;

function run(cmd, args) {
  return new Promise((resolve, reject) => {
    const proc = spawn(cmd, args, { stdio: ['ignore', 'pipe', 'pipe'] });
    let stdout = '';
    let stderr = '';
    proc.stdout.on('data', (d) => (stdout += d));
    proc.stderr.on('data', (d) => (stderr += d));
    proc.on('error', reject);
    proc.on('close', (code) => {
      if (code === 0) resolve({ stdout, stderr });
      else reject(new Error(`${cmd} saiu com código ${code}:\n${stderr.slice(-1500)}`));
    });
  });
}

/** Duração em segundos de um arquivo de mídia. */
export async function durationOf(file) {
  const { stdout } = await run('ffprobe', [
    '-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', file,
  ]);
  return Number(stdout.trim()) || 0;
}

/** Retorna true se o arquivo tiver ao menos uma faixa de áudio. */
export async function hasAudio(file) {
  const { stdout } = await run('ffprobe', [
    '-v', 'error',
    '-select_streams', 'a',
    '-show_entries', 'stream=index',
    '-of', 'csv=p=0',
    file,
  ]);
  return stdout.trim().length > 0;
}

/**
 * Converte o vídeo em WebP animado 512x512 (com bordas transparentes).
 * Vai reduzindo qualidade/fps/duração até caber no limite de tamanho.
 */
async function toAnimatedWebp(input, output, { maxSeconds, crop }) {
  const attempts = [
    { fps: 15, quality: 60, seconds: maxSeconds },
    { fps: 12, quality: 45, seconds: maxSeconds },
    { fps: 10, quality: 35, seconds: Math.min(maxSeconds, 6) },
    { fps: 8, quality: 25, seconds: Math.min(maxSeconds, 5) },
    { fps: 8, quality: 15, seconds: Math.min(maxSeconds, 3) },
  ];

  const scale = crop
    ? // recorta o centro para ficar quadrado
      "crop='min(iw,ih)':'min(iw,ih)',scale=512:512"
    : // mantém proporção e completa com transparência
      'scale=512:512:force_original_aspect_ratio=decrease,format=rgba,' +
      'pad=512:512:(ow-iw)/2:(oh-ih)/2:color=0x00000000';

  let buffer;
  for (const a of attempts) {
    await run('ffmpeg', [
      '-y', '-hide_banner', '-loglevel', 'error',
      '-t', String(a.seconds),
      '-i', input,
      '-vf', `fps=${a.fps},${scale}`,
      '-an',
      '-c:v', 'libwebp',
      '-lossless', '0',
      '-quality', String(a.quality),
      '-compression_level', '6',
      '-loop', '0',
      '-preset', 'default',
      '-vsync', '0',
      output,
    ]);
    buffer = await readFile(output);
    if (buffer.length <= MAX_STICKER_BYTES) return buffer;
  }
  throw new Error(
    `Não consegui deixar a figurinha abaixo de ${MAX_STICKER_BYTES / 1024} KB. Tente um vídeo mais curto.`,
  );
}

/** Extrai o áudio como Ogg/Opus mono 48 kHz, o formato que o WhatsApp usa. */
async function toOpus(input, output, { maxSeconds }) {
  await run('ffmpeg', [
    '-y', '-hide_banner', '-loglevel', 'error',
    '-t', String(maxSeconds),
    '-i', input,
    '-vn',
    '-ac', '1',
    '-ar', '48000',
    '-c:a', 'libopus',
    '-b:a', '64k',
    '-application', 'audio',
    '-f', 'ogg',
    output,
  ]);
  return { audio: await readFile(output), audioSeconds: await durationOf(output) };
}

/**
 * Converte um vídeo (Buffer) em { sticker, audio, audioSeconds }.
 * `audio` é null quando o vídeo não tem som.
 */
export async function videoToStickerWithAudio(
  videoBuffer,
  { maxSeconds = DEFAULT_MAX_SECONDS, crop = false } = {},
) {
  const dir = await mkdtemp(path.join(tmpdir(), 'fig-'));
  try {
    const input = path.join(dir, 'input');
    await writeFile(input, videoBuffer);

    const [sticker, sound] = await Promise.all([
      toAnimatedWebp(input, path.join(dir, 'out.webp'), { maxSeconds, crop }),
      hasAudio(input).then((yes) =>
        yes ? toOpus(input, path.join(dir, 'out.ogg'), { maxSeconds }) : null,
      ),
    ]);

    return { sticker, audio: sound?.audio ?? null, audioSeconds: sound?.audioSeconds ?? 0 };
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}
