/**
 * The project's public contact address, and the one place it is written.
 *
 * It appears on a public page, so it will be scraped. It is a dedicated address for that
 * reason — never a personal one. Changing it means changing this file and nothing else.
 */
export const CONTACT_EMAIL = 'contact.reeficp@gmail.com';

/**
 * A `mailto:` for someone whose report could not be read, inviting them to send it.
 *
 * The subject names the laboratory when the document identified itself, so replies sort
 * themselves. The body says what is useful to attach and what will happen to it — the
 * page promises nothing is stored, and an email that quietly asked for more would break
 * that promise.
 */
export function reportSubmissionMailto(lab: string | null): string {
  const subject = lab
    ? `ICP report to add support for — ${lab}`
    : 'ICP report from a laboratory that is not read yet';

  const body = [
    // No article before the laboratory name: "a Oceamo report" reads badly, and which
    // article is right depends on a name that is not known until runtime.
    lab
      ? `Attached is a report from ${lab} that the reader could not parse.`
      : 'Attached is a report from a laboratory the reader could not parse.',
    '',
    'Useful to know, if you have it to hand:',
    '- which laboratory, and roughly when the report was issued',
    '- the language the report is printed in',
    '',
    'The report is only used to write and test the parser for that laboratory.',
  ].join('\n');

  return `mailto:${CONTACT_EMAIL}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
}
