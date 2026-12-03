import webpmux from 'node-webpmux';

const { Image } = webpmux;

/**
 * Grava nome do pacote e autor na figurinha (metadados EXIF que o WhatsApp lê).
 */
export async function addStickerMetadata(webpBuffer, { pack, author, emojis = ['🎬'] }) {
  const img = new Image();
  await img.load(webpBuffer);

  const json = {
    'sticker-pack-id': `fig-audio-${Date.now()}`,
    'sticker-pack-name': pack,
    'sticker-pack-publisher': author,
    emojis,
  };
  const exifAttr = Buffer.from([
    0x49, 0x49, 0x2a, 0x00, 0x08, 0x00, 0x00, 0x00, 0x01, 0x00, 0x41, 0x57,
    0x07, 0x00, 0x00, 0x00, 0x00, 0x00, 0x16, 0x00, 0x00, 0x00,
  ]);
  const jsonBuff = Buffer.from(JSON.stringify(json), 'utf-8');
  const exif = Buffer.concat([exifAttr, jsonBuff]);
  exif.writeUIntLE(jsonBuff.length, 14, 4);

  img.exif = exif;
  return img.save(null);
}
