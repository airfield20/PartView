/**
 * Package header: 2 bytes in front of the (compressed, maybe encrypted) payload.
 *
 *   byte 0   format version (1)
 *   byte 1   low 4 bits: codec id (0 deflate-raw, 1 Brotli); high 4 bits: flags
 *            0x10 encrypted (M6: salt, IV and iteration count follow the header)
 *            0x20 has images (prints that are already compressed; for the size meter)
 *
 * A decoder rejects a version it doesn't know with a readable message, and keeps every old
 * version's decoder, so old links never break.
 */
export const FORMAT_VERSION = 1;

export const CODEC = { deflate: 0, brotli: 1 } as const;
export type CodecId = (typeof CODEC)[keyof typeof CODEC];
export const CODEC_NAME: Record<number, string> = { 0: 'deflate-raw', 1: 'Brotli' };

export const FLAG = { encrypted: 0x10, hasImages: 0x20 } as const;

export interface Header {
  version: number;
  codec: CodecId;
  encrypted: boolean;
  hasImages: boolean;
}

export const HEADER_BYTES = 2;

export function writeHeader(h: Omit<Header, 'version'>): Uint8Array {
  return new Uint8Array([FORMAT_VERSION, (h.codec & 0x0f) | (h.encrypted ? FLAG.encrypted : 0) | (h.hasImages ? FLAG.hasImages : 0)]);
}

export class PackageError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'PackageError';
  }
}

export function readHeader(bytes: Uint8Array): Header {
  if (bytes.length < HEADER_BYTES) throw new PackageError('The link is empty or cut off.');
  const version = bytes[0];
  if (version === 0 || version > FORMAT_VERSION) {
    throw new PackageError(`This package was made by a newer version of the app (format ${version}). Open it with the latest viewer.`);
  }
  const codec = bytes[1] & 0x0f;
  if (!(codec in CODEC_NAME)) throw new PackageError(`This package uses a compression this viewer doesn't know (codec ${codec}).`);
  return { version, codec: codec as CodecId, encrypted: !!(bytes[1] & FLAG.encrypted), hasImages: !!(bytes[1] & FLAG.hasImages) };
}
