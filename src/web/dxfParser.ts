/**
 * The web viewer's stand-in for dxf-parser (aliased in vite.config.ts in the web build only): the real
 * parser is a piece downloaded from portable.parts (src/web/pieces.ts). dxfSheet.ts calls
 * loadDxfParser() before parsing, so `new DxfParser()` here always has the real one to hand.
 */
import { importPiece } from './pieces';

type ParserClass = new () => { parseSync(text: string): unknown };
let Real: ParserClass | null = null;

export async function loadDxfParser(): Promise<void> {
  Real ??= (await importPiece<{ default: ParserClass }>('dxf')).default;
}

export default class DxfParser {
  constructor() {
    if (!Real) throw new Error('The DXF reader isn’t loaded yet.');
    return new Real() as unknown as DxfParser;
  }
}
