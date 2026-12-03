import { describe, expect, it } from 'vitest';
import { CONTACT_EMAIL, reportSubmissionMailto } from './contact';

describe('contact address', () => {
  it('is the dedicated project address, never a personal one', () => {
    expect(CONTACT_EMAIL).toBe('contact.reeficp@gmail.com');
  });

  it('appears in exactly one place in the source', async () => {
    // Guards against someone hard-coding it back into a component.
    const { readdirSync, readFileSync, statSync } = await import('node:fs');
    const { join } = await import('node:path');
    const hits: string[] = [];
    const walk = (dir: string) => {
      for (const entry of readdirSync(dir)) {
        const path = join(dir, entry);
        if (statSync(path).isDirectory()) walk(path);
        else if (/\.(ts|tsx)$/.test(entry) && !path.endsWith('contact.ts')) {
          if (readFileSync(path, 'utf8').includes('@gmail.com')) hits.push(path);
        }
      }
    };
    walk('src');
    expect(hits.filter((h) => !h.endsWith('contact.test.ts'))).toEqual([]);
  });
});

describe('report submission mailto', () => {
  it('names the laboratory in the subject when it is known', () => {
    const href = reportSubmissionMailto('Oceamo');
    expect(href.startsWith(`mailto:${CONTACT_EMAIL}?`)).toBe(true);
    const url = new URL(href);
    expect(url.searchParams.get('subject')).toContain('Oceamo');
    expect(url.searchParams.get('body')).toContain('report from Oceamo');
  });

  it('never puts an article before the laboratory name', () => {
    // "a Oceamo report" / "a ATI report" — the right article depends on a name only known
    // at runtime, so the sentence is built to avoid needing one.
    for (const lab of ['Oceamo', 'ATI', 'Fauna Marin', 'ICP Analysis']) {
      const body = new URL(reportSubmissionMailto(lab)).searchParams.get('body')!;
      expect(body, lab).not.toMatch(new RegExp(`\\ba ${lab}\\b`));
      expect(body, lab).not.toMatch(new RegExp(`\\ban ${lab}\\b`));
    }
  });

  it('still works when the document did not identify itself', () => {
    const url = new URL(reportSubmissionMailto(null));
    expect(url.searchParams.get('subject')).toMatch(/not read yet/);
    expect(url.searchParams.get('body')).toMatch(/could not parse/);
    expect(url.searchParams.get('body')).not.toContain('null');
  });

  it('asks only for what is needed to write a parser', () => {
    const body = new URL(reportSubmissionMailto('ATI')).searchParams.get('body')!;
    expect(body).toContain('which laboratory');
    expect(body).toContain('language');
    // The page promises nothing is stored; the email must not contradict it.
    expect(body).toMatch(/only used to write and test the parser/);
    expect(body).not.toMatch(/tank|aquarium size|name|address|phone/i);
  });

  it('percent-encodes so the newlines survive a mail client', () => {
    const href = reportSubmissionMailto('Fauna Marin');
    expect(href).not.toMatch(/\n/);
    expect(href).toContain('%0A');
  });
});
