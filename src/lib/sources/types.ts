/**
 * Input adapters.
 *
 * A source turns whatever the user gave us into text a lab parser can read. PDF is one
 * adapter, not the model: half the labs in this market never issue a PDF at all, and a
 * result-link adapter has to be able to feed the same parsers without changing them.
 */

export interface SourceDocument {
  /** What the parser receives. */
  text: string;
  origin: 'pdf' | 'web';
  pageCount?: number;
}

export type SourceFailure =
  | 'not-a-pdf'
  | 'empty-document'
  | 'no-text-layer'
  | 'unreadable';

export type SourceResult =
  | { ok: true; document: SourceDocument }
  | { ok: false; reason: SourceFailure; detail?: string };

/** What each failure means, in words a person can act on. */
export function describeSourceFailure(reason: SourceFailure): string {
  switch (reason) {
    case 'not-a-pdf':
      return 'That file is not a PDF.';
    case 'empty-document':
      return 'That PDF has no pages.';
    case 'no-text-layer':
      return 'That PDF is a scan. There is no text in it to read, only an image.';
    case 'unreadable':
      return 'That PDF could not be opened.';
  }
}
