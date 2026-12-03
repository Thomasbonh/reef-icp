/**
 * The PDF adapter. **The only file in the project that knows what a PDF is.**
 *
 * Nothing under `src/lib/parsers/` may import this, or anything it imports. A parser
 * takes a string.
 *
 * Bytes are read in memory and never written anywhere.
 */

import { extractText, getDocumentProxy } from 'unpdf';
import type { SourceResult } from './types';

/**
 * Below this many characters a PDF has no usable text layer. Scans extract a handful of
 * stray characters rather than zero — Fauna Marin's batch certificates yield two
 * characters from two pages — so a plain emptiness check is not enough.
 */
const MINIMUM_TEXT_LENGTH = 200;

const PDF_MAGIC = [0x25, 0x50, 0x44, 0x46]; // %PDF

function looksLikePdf(bytes: Uint8Array): boolean {
  return PDF_MAGIC.every((byte, index) => bytes[index] === byte);
}

/** Extract the text of a PDF held in memory. */
export async function readPdf(bytes: Uint8Array): Promise<SourceResult> {
  if (bytes.length === 0) return { ok: false, reason: 'empty-document' };
  if (!looksLikePdf(bytes)) return { ok: false, reason: 'not-a-pdf' };

  let pageCount: number;
  let text: string;
  try {
    const pdf = await getDocumentProxy(bytes);
    const extracted = await extractText(pdf, { mergePages: true });
    pageCount = extracted.totalPages;
    text = extracted.text;
  } catch (error) {
    return { ok: false, reason: 'unreadable', detail: error instanceof Error ? error.message : String(error) };
  }

  if (pageCount === 0) return { ok: false, reason: 'empty-document' };
  if (text.trim().length < MINIMUM_TEXT_LENGTH) {
    return { ok: false, reason: 'no-text-layer', detail: `${text.trim().length} characters over ${pageCount} pages` };
  }

  return { ok: true, document: { text, origin: 'pdf', pageCount } };
}
