// Regenerates the two ATI data files under src/lib/data/ from the captured catalogue.
//
//   node scripts/build-ati-data.mjs
//
// Source: fixtures/real/ati-web/_element-catalogue.json, itself extracted from ATI's own
// public analysis pages (see fixtures/PROVENANCE.md). Nothing here is invented — if a
// label or a detection limit is not in the capture, it does not end up in the output.

import { readFile, writeFile } from 'node:fs/promises';

const SRC = 'fixtures/real/ati-web/_element-catalogue.json';
const LABELS_OUT = 'src/lib/data/ati-labels.json';
const LIMITS_OUT = 'src/lib/data/ati-detection-limits.json';

const catalogue = JSON.parse(await readFile(SRC, 'utf8'));
const LANGS = ['de', 'en', 'fr', 'es', 'it', 'cn'];

const labels = {
  _source: {
    lab: 'ati',
    from: SRC,
    origin: 'https://lab.atiaquaristik.com/publicAnalysis/<id> — element catalogue embedded in ATI\'s own public analysis pages',
    retrieved: '2026-07-31',
    note: 'For most parameters ATI ships es/it/cn as verbatim copies of the English string; only de, en and fr are consistently translated. A few cn entries are genuinely Chinese. Copies are kept, in both this file and the registry: they are what ATI actually serves for those languages.',
  },
  bySymbol: {},
};

const limits = {
  _source: {
    lab: 'ati',
    from: SRC,
    origin: 'ATI element catalogue, fields lower_detection_limit_s (aquarium sample) and lower_detection_limit_o (RO/DI sample)',
    retrieved: '2026-07-31',
    unit: 'the element\'s own reporting unit, i.e. the unit field below',
    note: 'lower_detection_limit_o is null for every element in the capture — ATI does not publish a separate RO/DI limit.',
  },
  bySymbol: {},
};

for (const entry of catalogue) {
  const perLang = {};
  for (const lang of LANGS) {
    const label = entry.labels?.[lang];
    if (typeof label === 'string' && label.trim() !== '') perLang[lang] = label;
  }
  labels.bySymbol[entry.symbol] = { unit: entry.unit, group: entry.group, labels: perLang };

  if (entry.detectionLimitSample != null || entry.detectionLimitOsmosis != null) {
    limits.bySymbol[entry.symbol] = {
      unit: entry.unit,
      sample: entry.detectionLimitSample ?? null,
      rodi: entry.detectionLimitOsmosis ?? null,
    };
  }
}

await writeFile(LABELS_OUT, JSON.stringify(labels, null, 2) + '\n', 'utf8');
await writeFile(LIMITS_OUT, JSON.stringify(limits, null, 2) + '\n', 'utf8');

console.log(`${LABELS_OUT}: ${Object.keys(labels.bySymbol).length} symbols`);
console.log(`${LIMITS_OUT}: ${Object.keys(limits.bySymbol).length} symbols with a limit`);
