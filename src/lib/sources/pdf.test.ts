import { describe, expect, it } from 'vitest';
import { existsSync, readFileSync } from 'node:fs';
import { readPdf } from './pdf';
import { describeSourceFailure } from './types';
import { detect } from '@/lib/parsers/ati';

const bytesOf = (path: string) => new Uint8Array(readFileSync(path));

describe('readPdf', () => {
  it('extracts text a lab parser can read', async () => {
    const result = await readPdf(bytesOf('fixtures/real/ati/ati-nsw-charge-208.pdf'));
    expect(result.ok).toBe(true);
    if (!result.ok) return;

    expect(result.document.origin).toBe('pdf');
    expect(result.document.pageCount).toBe(5);
    expect(detect(result.document.text)).toBe(true);
    expect(result.document.text).toContain('Karbonathärte');
  });

  it('produces the same text as the committed extraction', async () => {
    // The .txt fixtures were extracted with the same library. If this drifts, either the
    // library changed behaviour or the fixture is stale, and both need looking at.
    // ati-absolute-ocean-charge-5.pdf carries the account holder's name in the clear, so
    // it is not redistributed in this repository. Keep it locally and the check runs over
    // both report generations; without it, only the generation it still has.
    const names = ['ati-nsw-charge-208', 'ati-absolute-ocean-charge-5'].filter((name) =>
      existsSync(`fixtures/real/ati/${name}.pdf`),
    );
    expect(names.length).toBeGreaterThan(0);

    for (const name of names) {
      const result = await readPdf(bytesOf(`fixtures/real/ati/${name}.pdf`));
      expect(result.ok, name).toBe(true);
      if (!result.ok) continue;
      const committed = readFileSync(`fixtures/real/ati/${name}.txt`, 'utf8');
      // The committed .txt has the account holder's name redacted; the PDF still carries
      // it. Normalise that one field on both sides, compare everything else.
      const normalise = (text: string) =>
        text
          .replace(/Benutzer:\s*.+?\s+Aquarium ID:/g, 'Benutzer: [redacted] Aquarium ID:')
          .replace(/\s+/g, ' ')
          .trim();
      expect(normalise(result.document.text), name).toBe(normalise(committed));
    }
  });

  it('rejects something that is not a PDF', async () => {
    const result = await readPdf(new TextEncoder().encode('this is a text file, not a PDF at all'));
    expect(result).toMatchObject({ ok: false, reason: 'not-a-pdf' });
  });

  it('rejects an empty upload', async () => {
    expect(await readPdf(new Uint8Array())).toMatchObject({ ok: false, reason: 'empty-document' });
  });

  it('rejects a scan, which has no text to read', async () => {
    // Fauna Marin publishes its salt certificates as scans: two characters over two
    // pages. A file like that must be refused with a reason, not parsed into nothing.
    const scanLike = new Uint8Array(1000);
    scanLike.set([0x25, 0x50, 0x44, 0x46]);
    const result = await readPdf(scanLike);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(['no-text-layer', 'unreadable']).toContain(result.reason);
  });

  it('explains every failure in words', () => {
    for (const reason of ['not-a-pdf', 'empty-document', 'no-text-layer', 'unreadable'] as const) {
      expect(describeSourceFailure(reason)).toMatch(/\S/);
      expect(describeSourceFailure(reason)).not.toMatch(/undefined/);
    }
  });
});
