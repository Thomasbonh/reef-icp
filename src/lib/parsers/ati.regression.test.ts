/**
 * Regression snapshots — NOT correctness tests.
 *
 * These nine files record what the parser produces today for the nine ATI fixtures that
 * have no hand transcription. **They freeze the current behaviour without validating it.**
 * If one of them fails, the parser changed; whether it changed for the better is a
 * question they cannot answer.
 *
 * The two fixtures that ARE validated live in `fixtures/real/ati/*.expected.json` and are
 * checked in `ati.test.ts`. Only those two say what is correct.
 *
 * To re-record after a deliberate change:
 *
 *   UPDATE_REGRESSION=1 npx vitest run src/lib/parsers/ati.regression.test.ts
 *
 * and read the diff before committing it.
 */

import { describe, expect, it } from 'vitest';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { parse } from './ati';

const SNAPSHOT_DIR = 'fixtures/regression/ati';
const FIXTURE_DIR = 'fixtures/real/ati';

/** The nine without a hand transcription. The other two are validated, not snapshotted. */
const SNAPSHOTTED = [
  'ati-absolute-ocean-charge-2',
  'ati-absolute-ocean-charge-3',
  'ati-absolute-ocean-charge-4',
  'ati-nsw-charge-145',
  'ati-nsw-charge-146',
  'ati-nsw-charge-182',
  'ati-nsw-charge-190',
  'ati-nsw-charge-199',
  'ati-nsw-charge-204',
];

const updating = process.env.UPDATE_REGRESSION === '1';

describe.each(SNAPSHOTTED)('%s', (name) => {
  it('matches the recorded output', () => {
    const reports = parse(readFileSync(`${FIXTURE_DIR}/${name}.txt`, 'utf8'));
    const snapshotPath = `${SNAPSHOT_DIR}/${name}.snapshot.json`;
    const body = {
      _warning:
        'Generated from the parser output. This records behaviour, it does not validate it. ' +
        'See fixtures/real/ati/*.expected.json for the two transcriptions that do.',
      generatedFrom: `${FIXTURE_DIR}/${name}.txt`,
      reports,
    };
    const serialised = JSON.stringify(body, null, 2) + '\n';

    if (updating || !existsSync(snapshotPath)) {
      mkdirSync(SNAPSHOT_DIR, { recursive: true });
      writeFileSync(snapshotPath, serialised, 'utf8');
      return;
    }

    expect(JSON.parse(readFileSync(snapshotPath, 'utf8')).reports).toEqual(reports);
  });
});
