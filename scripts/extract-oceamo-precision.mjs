/**
 * Extract Oceamo's 2023 control-sample and CRM accuracy/precision dataset.
 *
 * One-off, and it needs the PDF passed on the command line:
 *
 *   node scripts/extract-oceamo-precision.mjs "path/to/PAC_2023.pdf"
 *
 * **The PDF is not in this repository and must not be added to it.** It is an attachment
 * to a Reef2Reef post; reef2reef.com returns HTTP 403 to script clients, so it cannot be
 * fetched here and is not redistributed. Only the extracted figures and the post URL live
 * in the repo. Re-running this needs the file supplied again.
 *
 * Output: src/lib/data/oceamo-precision-2023.json
 *
 * The layout is one parameter per page, and rigid:
 *
 *   Oceamo Seawater ICP-MS
 *   Control Sample and CRM accuracy/precision data 2023
 *   Calcium
 *   Method: Cation IC
 *   Mean accuracy @ 350 ppm: 99,13 (±0,43)% (9 Measurements split over 3 days)
 *
 * Decimal separator is a comma throughout. Nothing here tolerates a near-miss: a line that
 * does not match the shape is collected and reported, never skipped quietly.
 */

import { readFile, writeFile } from 'node:fs/promises';
import { extractText, getDocumentProxy } from 'unpdf';

const SOURCE_PDF = process.argv[2];
if (!SOURCE_PDF) {
  console.error('usage: node scripts/extract-oceamo-precision.mjs <path to PAC_2023.pdf>');
  process.exit(1);
}

/** Printed name to canonical symbol. Every name in the document must be here. */
const SYMBOLS = {
  Alkalinity: 'KH', Calcium: 'Ca', Boron: 'B', Bromide: 'Br', Potassium: 'K',
  Magnesium: 'Mg', Sodium: 'Na', Strontium: 'Sr', Sulfate: 'S', Barium: 'Ba',
  Chromium: 'Cr', Cobalt: 'Co', Iron: 'Fe', Fluoride: 'F', Iodine: 'I',
  Copper: 'Cu', Lithium: 'Li', Manganese: 'Mn', Molybdenum: 'Mo', Nickel: 'Ni',
  Rubidium: 'Rb', Selenium: 'Se', Vanadium: 'V', Zinc: 'Zn', Tin: 'Sn',
  Caesium: 'Cs', Aluminium: 'Al', Bismuth: 'Bi', Lead: 'Pb', Mercury: 'Hg',
  Antimony: 'Sb', Titanium: 'Ti', Cadmium: 'Cd', Uranium: 'U', Beryllium: 'Be',
  Arsenic: 'As', Lanthanum: 'La', Thallium: 'Tl', Gallium: 'Ga', Tellurium: 'Te',
  Thorium: 'Th', Cerium: 'Ce', Ruthenium: 'Ru', Neodymium: 'Nd', Tungsten: 'W',
  Phosphate: 'PO4', Nitrate: 'NO3', Nitrite: 'NO2', Silicon: 'Si',
};

/**
 * The document's method wording, mapped to this project's families. Sulphate and the
 * halides read "Anion IC"; nitrate and nitrite read "Anion-Chromatography" — the same
 * instrument under two spellings, and both must land on the same family.
 */
const FAMILIES = {
  'automated acid/base titration': 'titration',
  'Cation IC': 'ion-chromatography',
  'Anion IC': 'ion-chromatography',
  'Anion-Chromatography': 'ion-chromatography',
  'UV/VIS-Photometry': 'colorimetric-or-other',
  'ICP-MS': 'icp',
};

const num = (s) => Number(s.replace(',', '.'));

const buf = await readFile(SOURCE_PDF);
const pdf = await getDocumentProxy(new Uint8Array(buf));
const { text } = await extractText(pdf, { mergePages: false });

const parameters = [];
const problems = [];

for (const [index, page] of text.entries()) {
  const raw = page
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line && !/^Oceamo Seawater|^Control Sample and CRM/.test(line));
  if (raw.length === 0) continue;

  // The longest rows wrap — "(18 Measurements on 18 consecutive days, CRM" / "data)" on
  // lead and cadmium. Rejoin anything with unbalanced brackets rather than lose the row,
  // and rather than loosen the pattern to the point where it would accept a truncated one.
  const lines = [];
  for (const line of raw) {
    const previous = lines[lines.length - 1];
    const unbalanced = (s) => (s.match(/\(/g) ?? []).length > (s.match(/\)/g) ?? []).length;
    if (previous && unbalanced(previous)) lines[lines.length - 1] = `${previous} ${line}`;
    else lines.push(line);
  }

  const name = lines[0];
  const symbol = SYMBOLS[name];
  if (!symbol) {
    problems.push(`page ${index + 1}: unknown parameter name "${name}"`);
    continue;
  }

  const methodLine = lines.find((line) => line.startsWith('Method:'));
  if (!methodLine) {
    problems.push(`page ${index + 1} (${name}): no Method line`);
    continue;
  }
  const method = methodLine.replace(/^Method:\s*/, '').trim();
  const family = FAMILIES[method];
  if (!family) {
    problems.push(`page ${index + 1} (${name}): unmapped method "${method}"`);
    continue;
  }

  const levels = [];
  for (const line of lines.slice(1)) {
    if (line.startsWith('Method:') || line === name) continue;
    // "Mean accuracy @ 350 ppm: 99,13 (±0,43)% (9 Measurements split over 3 days)"
    const match = line.match(
      /Mean accuracy @\s*([\d,.]+)\s*(\S+?):\s*([\d,]+)\s*\(±\s*([\d,]+)\s*\)%\s*\((\d+)\s*Measurements?\s*([^)]*)\)/i
    );
    if (!match) {
      problems.push(`page ${index + 1} (${name}): unparsed line "${line}"`);
      continue;
    }
    const [, level, unit, accuracy, dispersion, count, span] = match;
    const context = span.trim();
    levels.push({
      levelValue: num(level),
      levelUnit: unit.replace(/:$/, ''),
      accuracyPercent: num(accuracy),
      dispersionPercent: num(dispersion),
      measurements: Number(count),
      timeSpan: context,
      // The document marks CRM rows in the parenthetical; everything else is a spiked
      // control sample. Not inferred from the level.
      materialType: /CRM/i.test(context) || /CRM/i.test(line) ? 'certified reference material' : 'control sample',
    });
  }

  if (levels.length === 0) {
    problems.push(`page ${index + 1} (${name}): no measurement lines`);
    continue;
  }
  parameters.push({ symbol, name, method, family, levels });
}

if (problems.length > 0) {
  console.error('Refusing to write: the document did not parse cleanly.');
  for (const problem of problems) console.error('  - ' + problem);
  process.exit(1);
}

const out = {
  _generated: 'scripts/extract-oceamo-precision.mjs — do not edit by hand',
  _title: 'Oceamo Seawater ICP-MS, Control Sample and CRM accuracy/precision data 2023',
  _source: {
    url: 'https://www.reef2reef.com/threads/what-three-icp-labs-publish-as-reference-ranges-and-what-none-of-them-publish.1166330/post-14471509',
    retrieved: '2026-08-05',
    readDirectly: true,
    obtainedVia:
      'PDF supplied by the user. reef2reef.com returns HTTP 403 to script clients, so the file could not ' +
      'be fetched here; it was parsed locally once and is NOT committed to this repository.',
    pdfInRepo: false,
    pages: pdf.numPages,
  },
  _dispersionType: 'unspecified',
  _dispersionTypeNote:
    'The document writes "mean (±X)%" without saying whether X is a standard deviation, a standard error ' +
    'or a range. No confidence interval may be derived from these figures.',
  _accuracyIsRecovery:
    'accuracyPercent is recovery against a known value. Distance from 100 is a systematic bias, a ' +
    'different quantity from dispersionPercent and never interchangeable with it.',
  parameters: parameters.sort((a, b) => a.symbol.localeCompare(b.symbol)),
};

await writeFile('src/lib/data/oceamo-precision-2023.json', JSON.stringify(out, null, 2) + '\n');

const levelCount = parameters.reduce((n, p) => n + p.levels.length, 0);
console.log(`oceamo-precision-2023.json: ${parameters.length} parameters, ${levelCount} levels, ${pdf.numPages} pages`);
const byFamily = {};
for (const p of parameters) (byFamily[p.family] ??= []).push(p.symbol);
for (const [family, symbols] of Object.entries(byFamily)) {
  console.log(`  ${family.padEnd(22)} ${String(symbols.length).padStart(2)}  ${symbols.join(' ')}`);
}
