import { MAX_THUMBNAIL_BYTES, MAX_THUMBNAIL_EDGE } from "../../src/cloud/thumbnailLimits.ts";

/** Check the JPEG frame dimensions without decoding the image in the Worker. */
export function validThumbnail(bytes: Uint8Array): boolean {
	if (bytes.length < 4 || bytes.length > MAX_THUMBNAIL_BYTES) return false;
	if (bytes[0] !== 0xff || bytes[1] !== 0xd8 || bytes.at(-2) !== 0xff || bytes.at(-1) !== 0xd9) return false;
	const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
	for (let offset = 2; offset + 4 <= bytes.length;) {
		if (bytes[offset++] !== 0xff) return false;
		while (bytes[offset] === 0xff) offset++;
		const marker = bytes[offset++];
		if (marker === 0xd9 || marker === 0xda || offset + 2 > bytes.length) return false;
		const length = view.getUint16(offset);
		if (length < 2 || offset + length > bytes.length) return false;
		if (marker === 0xc0 || marker === 0xc1 || marker === 0xc2) {
			if (length < 8) return false;
			const height = view.getUint16(offset + 3);
			const width = view.getUint16(offset + 5);
			return width > 0 && height > 0 && width <= MAX_THUMBNAIL_EDGE && height <= MAX_THUMBNAIL_EDGE;
		}
		offset += length;
	}
	return false;
}
