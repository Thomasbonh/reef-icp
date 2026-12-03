// Generates the cross-laboratory comparison tables from the data files.
//
//   node scripts/build-comparison-table.mjs > comparison.md
//
// The article draft is assembled from the data files. Numerical tables are generated so
// figures cannot drift from those files; the surrounding prose still requires review.

import { readFile } from 'node:fs/promises';

const nsw = JSON.parse(await readFile('src/lib/data/nsw-reference.json', 'utf8'));
const ranges = JSON.parse(await readFile('src/lib/data/lab-ranges.json', 'utf8'));
const families = JSON.parse(await readFile('src/lib/data/measurement-families.json', 'utf8'));

/**
 * Which instrument produces a parameter. `unknown` unless a laboratory documents it.
 *
 * Everything below that compares widths or applies a threshold has to go through this. A
 * commercial "ICP test" is a composite — alkalinity is titrated, salinity is a probe,
 * phosphate is photometric, the anions are on a chromatograph — and a dispersion figure
 * belongs to a method, not to a parameter.
 */
const familyOf = (symbol) => families.bySymbol[symbol]?.family ?? 'unknown';
const FAMILY_LABELS = {
  icp: 'ICP (OES or MS)',
  titration: 'Titration',
  physical: 'Physical probe',
  'ion-chromatography': 'Ion chromatography',
  'colorimetric-or-other': 'Photometric / other',
  unknown: 'Method not documented',
};
const EXCLUSION_REASON = {
  titration: 'titrated, not dosed on a plasma',
  physical: 'a physical measurement, not an elemental one',
  'ion-chromatography': 'a different instrument, with a different dispersion',
  'colorimetric-or-other': 'photometric or other wet chemistry, not ICP',
  unknown: 'no laboratory documents which method produces it',
};

const ALL_LABS = ['ati', 'triton', 'faunamarin', 'oceamo', 'icpanalysis', 'reeflabs'];

/** Elements that follow salinity — the ten Reference Composition solutes. */
const CONSERVATIVE_SYMBOLS = ['Cl', 'Na', 'Mg', 'S', 'Ca', 'K', 'Br', 'Sr', 'B', 'F'];
const NOT_PUBLISHED = 'not published';

/** Display names for every laboratory, including the ones with nothing recorded. */
const LAB_NAMES = {
  ati: 'ATI Aquaristik',
  triton: 'TRITON',
  faunamarin: 'Fauna Marin',
  oceamo: 'Oceamo',
  icpanalysis: 'ICP Analysis',
  reeflabs: 'Reef Labs',
};
const labName = (id) => ranges.labs[id]?.name ?? LAB_NAMES[id] ?? id;

/** Angle-bracket autolinks break on URLs containing < or >. */
const link = (url) => (/[<>]/.test(url) ? `\`${url}\`` : `<${url}>`);

function formatClaim(claim) {
  const number = (n) => (Number.isInteger(n) ? String(n) : String(n));
  const approx = claim.approximate ? '~' : '';
  const body =
    claim.value != null && claim.min != null && claim.max != null
      ? `${approx}${number(claim.value)} (${number(claim.min)}–${number(claim.max)})`
      : claim.value != null
        ? `${approx}${number(claim.value)}`
        : `${approx}${number(claim.min)}–${number(claim.max)}`;

  const prefix = claim.kind === 'ceiling' ? '< ' : claim.kind === 'floor' ? '> ' : '';
  const flag = claim.speciesInferred ? ' ¹' : '';
  return `${prefix}${body} ${claim.unit}${flag}`;
}

// ---------------------------------------------------------------- verdicts
//
// What a laboratory would say about a measured value, using only what that laboratory
// publishes. The rules below never invent a band: a figure with no band produces no
// verdict, and says so.

/**
 * A statement of what natural seawater contains is NOT a target. Triton publishing
 * "natural seawater is approximately 62 mg/L" says nothing about what it would call a
 * reading of 62. Those claims are excluded from every verdict and every target ratio.
 */
const TARGET_KINDS = new Set(['setpoint', 'setpoint-with-bands', 'range', 'recommended-range', 'ceiling', 'floor']);

/** The single number a laboratory is aiming at, or the limit it sets. */
function centralTarget(claim) {
  if (claim.kind === 'ceiling' || claim.kind === 'floor') return claim.value;
  if (typeof claim.value === 'number') return claim.value;
  if (typeof claim.min === 'number' && typeof claim.max === 'number') return (claim.min + claim.max) / 2;
  return null;
}

/**
 * Cross-laboratory range comparisons have no common measurement dispersion. Oceamo's
 * control-sample figures belong to Oceamo; the example readings in this article come
 * from ATI. The borrowed regulatory ICP-OES floor describes neither laboratory.
 * Numerical margins remain visible, but every resolution verdict is withheld.
 */
function noiseThresholdFor(symbol) {
  const family = familyOf(symbol);
  return {
    percent: null,
    borrowed: false,
    lab: null,
    method: null,
    family,
    excluded:
      'no same-laboratory precision applies to this ATI reading in a cross-lab comparison' +
      (EXCLUSION_REASON[family] ? `; ${EXCLUSION_REASON[family]}` : ''),
  };
}

/** The published edge this reading fell outside, or `null` when it fell outside none. */
function edgeCrossed(claim, value) {
  const v = verdict(claim, value);
  if (v === 'low' || v === 'below limit') return claim.min ?? claim.value ?? null;
  if (v === 'high' || v === 'above limit') return claim.max ?? claim.value ?? null;
  return null;
}

/** How far past the edge a value sits, as a percentage of that edge. */
function marginPercent(claim, value) {
  const edge = edgeCrossed(claim, value);
  return edge ? (Math.abs(value - edge) / edge) * 100 : null;
}

/** Verdict on `value`, or `null` when this claim cannot produce one. */
function verdict(claim, value) {
  switch (claim.kind) {
    case 'setpoint-with-bands':
    case 'range':
    case 'recommended-range': {
      const low = claim.min;
      const high = claim.max;
      if (typeof low !== 'number' && typeof high !== 'number') return null;
      if (typeof low === 'number' && value < low) return 'low';
      if (typeof high === 'number' && value > high) return 'high';
      return 'normal';
    }
    case 'ceiling':
      return value > claim.value ? 'above limit' : 'within limit';
    case 'floor':
      return value < claim.value ? 'below limit' : 'within limit';
    // A bare setpoint with no band cannot classify anything.
    case 'setpoint':
    default:
      return null;
  }
}

/** Claims that can produce a verdict, one per laboratory, for one element. */
function targetClaims(symbol) {
  return (ranges.claims.byElement[symbol] ?? []).filter((c) => TARGET_KINDS.has(c.kind));
}

/** Probe points derived from the published edges themselves — no invented numbers. */
function probeValues(claims) {
  const edges = [];
  for (const claim of claims) {
    for (const n of [claim.value, claim.min, claim.max]) if (typeof n === 'number') edges.push(n);
  }
  const sorted = [...new Set(edges)].sort((a, b) => a - b);
  const probes = [];
  for (let i = 0; i < sorted.length - 1; i++) probes.push((sorted[i] + sorted[i + 1]) / 2);
  return probes;
}

/** Short tag so a reader can see what kind of statement each figure is. */
const KIND_TAG = {
  setpoint: 'set',
  'setpoint-with-bands': 'set',
  range: 'range',
  'recommended-range': 'rec',
  'stated-natural-seawater': 'nsw',
  ceiling: 'max',
  floor: 'min',
};

const symbols = Object.keys(ranges.claims.byElement).sort();
const labsPresent = ALL_LABS.filter((lab) =>
  symbols.some((s) => ranges.claims.byElement[s].some((c) => c.lab === lab))
);

const lines = [];
lines.push('# Published reference values, laboratory by laboratory');
lines.push('');
lines.push('Generated by `scripts/build-comparison-table.mjs` from the current project data. Do not edit by hand.');
lines.push('');
lines.push(
  'Every figure was read directly from the laboratory\'s own page, with its URL and retrieval date ' +
    'recorded in `src/lib/data/lab-ranges.json`. Where a laboratory publishes more than one figure for ' +
    'an element they are all shown: a recommended range for a tank and a stated natural-seawater ' +
    'concentration are different claims, not a contradiction.'
);
lines.push('');
lines.push('Tags: `set` ideal value · `rec` recommended range · `nsw` the lab\'s stated natural seawater · `max` upper limit only.');
lines.push('');

// ------------------------------------------------- caveats, kept at the front
lines.push('## Read this before quoting any figure below');
lines.push('');
lines.push(
  'These apply to every table in this file. They are not footnotes to be dropped when the numbers ' +
    'are lifted into prose.'
);
lines.push('');
{
  // Counted from the data rather than typed: an earlier version said "these four" over a
  // list of five.
  const icp = symbols.filter((s) => familyOf(s) === 'icp').length;
  const unknown = symbols.filter((s) => familyOf(s) === 'unknown').length;
  lines.push(
    `- **An "ICP test" is not one measurement** — It is a composite. Of the ${symbols.length} parameters ` +
      `here, ${icp} are documented as ICP, ${symbols.length - icp - unknown} are documented as something ` +
      `else — a titration, a conductivity probe, a photometer, an ion chromatograph — and ${unknown} have ` +
      `no documented method at all. **A dispersion figure belongs to a method, not to a parameter.** Never ` +
      'carry a precision or noise figure from one family to another, and never assume the undocumented ' +
      'ones are ICP. Only one of the six laboratories publishes a per-parameter method breakdown.'
  );
}
for (const caveat of ranges.publicationCaveats) {
  lines.push(`- **${caveat.subject}** — ${caveat.caveat}`);
}
lines.push('');

// ---------------------------------------------------------------- main table
lines.push('## Element by element');
lines.push('');
const header = ['Element', 'Natural seawater ²', ...labsPresent.map(labName)];
lines.push('| ' + header.join(' | ') + ' |');
lines.push('| ' + header.map(() => '---').join(' | ') + ' |');

for (const symbol of symbols) {
  const claims = ranges.claims.byElement[symbol];
  const reference = nsw.byElement[symbol];
  const cells = [
    `**${symbol}**`,
    reference ? `${Number(reference.valueMgPerLitre.toPrecision(5))} mg/L` : NOT_PUBLISHED,
  ];
  for (const lab of labsPresent) {
    const forLab = claims.filter((c) => c.lab === lab);
    cells.push(
      forLab.length === 0
        ? NOT_PUBLISHED
        : forLab.map((c) => `${formatClaim(c)} \`${KIND_TAG[c.kind] ?? c.kind}\``).join('<br>')
    );
  }
  lines.push('| ' + cells.join(' | ') + ' |');
}

lines.push('');
lines.push(
  '¹ species mapping inferred rather than stated by the laboratory — see the notes table below.'
);
lines.push(
  `² Reference Composition of Standard Seawater at 35 PSU, per litre using a density of ` +
    `${nsw.density.kgPerLitre} kg/L computed from the TEOS-10 equation of state at ` +
    `${nsw.density.referenceTemperatureC} °C. Only major elements have a sourced value.`
);
lines.push('');

// ------------------------------------------------------- contradictions table
lines.push('## Contradictions and ambiguities');
lines.push('');

const rows = [];
for (const conflict of ranges.internalConflicts) {
  rows.push([
    labName(conflict.lab),
    conflict.symbol,
    'two different figures of the same kind',
    conflict.claims.map((c) => `${formatClaim(c)} (${c.source.url})`).join(' vs '),
  ]);
}
for (const symbol of symbols) {
  for (const claim of ranges.claims.byElement[symbol]) {
    if (claim.speciesInferred) {
      rows.push([labName(claim.lab), symbol, `labelled "${claim.labelledAs}"`, claim.speciesNote]);
    } else if (claim.note) {
      rows.push([labName(claim.lab), symbol, claim.kind, claim.note]);
    }
  }
}

if (rows.length === 0) {
  lines.push('None found.');
} else {
  lines.push('| Laboratory | Element | What | Detail |');
  lines.push('| --- | --- | --- | --- |');
  for (const row of rows) lines.push('| ' + row.join(' | ') + ' |');
}
lines.push('');

// ----------------------------------------------------- how far apart they are
lines.push('## How far apart the laboratories are');
lines.push('');
lines.push(
  'Only elements two or more laboratories publish a **target** for. Statements about what natural ' +
    'seawater contains are excluded: "natural seawater is approximately 62 mg/L" is not a statement about ' +
    'what the laboratory would call a reading of 62. Sorted by spread.'
);
lines.push('');
lines.push(
  '"Central target" is the published value, or the midpoint of a published range. A ceiling is shown as ' +
    'the limit itself and marked, because it is not a target.'
);
lines.push('');

const spreadRows = [];
for (const symbol of symbols) {
  const claims = targetClaims(symbol);
  const labsHere = [...new Set(claims.map((c) => c.lab))];
  if (labsHere.length < 2) continue;

  const centres = claims
    .map((c) => ({ lab: c.lab, kind: c.kind, centre: centralTarget(c) }))
    .filter((c) => typeof c.centre === 'number' && c.centre > 0);
  if (centres.length < 2) continue;

  const lowest = centres.reduce((a, b) => (b.centre < a.centre ? b : a));
  const highest = centres.reduce((a, b) => (b.centre > a.centre ? b : a));
  const ratio = highest.centre / lowest.centre;

  // Where the laboratories disagree, and how sharply. Ranked by how far apart the
  // verdicts are — a value one lab calls low and another calls high is a worse
  // disagreement than one where they merely draw a different line.
  const SEVERITY = { low: -1, 'below limit': -1, normal: 0, 'within limit': 0, high: 1, 'above limit': 1 };
  let best = null;
  for (const probe of probeValues(claims)) {
    const verdicts = claims.map((c) => ({ lab: c.lab, v: verdict(c, probe) })).filter((x) => x.v !== null);
    if (new Set(verdicts.map((x) => x.v)).size < 2) continue;
    const severities = verdicts.map((x) => SEVERITY[x.v] ?? 0);
    const span = Math.max(...severities) - Math.min(...severities);
    const distinct = new Set(verdicts.map((x) => x.v)).size;
    // Tie-break on distance from the lowest target, so the reported example is the most
    // striking one rather than whichever came first.
    const extremity = Math.abs(Math.log10(probe / lowest.centre));
    const score = [span, distinct, extremity];
    if (best === null || score > best.score) best = { probe, verdicts, score };
  }

  // A laboratory that publishes a bare value with no band cannot classify anything, so
  // "no disagreement" and "only one laboratory can judge" are different facts.
  const canJudge = new Set(claims.filter((c) => verdict(c, centralTarget(c) ?? 1) !== null).map((c) => c.lab));

  spreadRows.push({ symbol, ratio, lowest, highest, best, canJudge, unit: claims[0].unit, claims });
}
spreadRows.sort((a, b) => b.ratio - a.ratio);

lines.push(
  'The last column is the one that matters most: **a small spread between targets does not mean the ' +
    'laboratories agree.** Boron is the counter-example — all three centre on 4.5 mg/L, a ratio of 1.00, ' +
    'and still disagree about a reading of 3.75 because their bands differ. Sorting by target ratio alone ' +
    'would rank it last.'
);
lines.push('');
// This table compares what the laboratories *say*, not what their instruments can
// resolve, so mixing families here is legitimate in a way it is not in the width table.
// The family is still shown, because a reader carrying a row into a sentence about
// precision needs to see which instrument it came off.
lines.push(
  '| Element | Measured by | Highest central target | Lowest central target | Spread | A value they disagree on | Verdicts | Targets vs bands |'
);
lines.push('| --- | --- | --- | --- | --- | --- | --- | --- |');
for (const row of spreadRows) {
  const tag = (c) => (c.kind === 'ceiling' ? ' *(ceiling, not a target)*' : '');
  const tied = row.ratio === 1;
  const highest = tied
    ? `${Number(row.highest.centre.toPrecision(4))} ${row.unit} — *all agree*`
    : `${Number(row.highest.centre.toPrecision(4))} ${row.unit} — ${labName(row.highest.lab)}${tag(row.highest)}`;
  const lowest = tied ? '*same*' : `${Number(row.lowest.centre.toPrecision(4))} ${row.unit} — ${labName(row.lowest.lab)}${tag(row.lowest)}`;

  const disagreement = row.best
    ? `${Number(row.best.probe.toPrecision(4))} ${row.unit}`
    : row.canJudge.size < 2
      ? '*only one laboratory publishes a band*'
      : 'none — the published bands agree everywhere';
  const verdicts = row.best ? row.best.verdicts.map((v) => `${labName(v.lab)}: **${v.v}**`).join('<br>') : '—';

  // Targets can sit almost on top of each other while the bands around them do not.
  const CLOSE = 1.05;
  let bandNote;
  if (row.canJudge.size < 2) bandNote = 'one band only — nothing to compare';
  else if (row.ratio < CLOSE && row.best) bandNote = '**targets close, bands disagree**';
  else if (row.ratio < CLOSE) bandNote = 'targets close, bands agree';
  else if (row.best) bandNote = 'targets apart, bands disagree';
  else bandNote = 'targets apart, bands still agree';

  lines.push(
    `| **${row.symbol}** | ${FAMILY_LABELS[familyOf(row.symbol)]} | ${highest} | ${lowest} | ` +
      `**${row.ratio.toFixed(2)}×** | ${disagreement} | ${verdicts} | ${bandNote} |`
  );
}
lines.push('');

const hidden = spreadRows.filter((r) => r.ratio < 1.05 && r.best);
if (hidden.length > 0) {
  lines.push(
    `Elements whose targets agree to within 5% but whose verdicts still diverge: ` +
      hidden.map((r) => `**${r.symbol}**`).join(', ') +
      `. Ranking by target ratio alone would bury ${hidden.length === 1 ? 'this one' : 'these'}.`
  );
  lines.push('');
}

// The iron case, worked out in full, because it is the sharpest disagreement in the file.
const ironClaims = targetClaims('Fe');
if (ironClaims.length >= 2) {
  const PROBE = 5; // µg/L — inside ATI's band, above Triton's ceiling, far above Fauna Marin's
  const fm = ironClaims.find((c) => c.lab === 'faunamarin');
  lines.push('### Iron, worked out');
  lines.push('');
  lines.push(
    `A reading of **${PROBE} µg/L** — an ordinary number on a reef ICP report — is judged three different ` +
      'ways at once:'
  );
  lines.push('');
  for (const claim of ironClaims) {
    const published =
      claim.value != null && claim.min != null
        ? `${claim.value} (band ${claim.min}–${claim.max})`
        : claim.value != null
          ? (claim.kind === 'ceiling' ? `below ${claim.value}` : String(claim.value))
          : `${claim.min}–${claim.max}`;
    lines.push(`- **${labName(claim.lab)}** publishes ${published} ${claim.unit} → **${verdict(claim, PROBE)}**`);
  }
  if (fm) {
    lines.push(
      `- against Fauna Marin that is **${(PROBE / fm.max).toFixed(0)}× its upper bound** ` +
        `(${(PROBE / ((fm.min + fm.max) / 2)).toFixed(0)}× the midpoint of its range)`
    );
  }
  lines.push('');
  lines.push(
    'Nothing about the water changed. The same number is within specification, over a hard limit, and an ' +
      'order of magnitude out, depending on which laboratory the sample was posted to.'
  );
  lines.push('');
}

// ------------------------------------------------------- how tight the bands are
lines.push('## How tight each reference band is');
lines.push('');
lines.push(
  'Band width as a percentage of the laboratory\'s own central target. Narrowest first.'
);
lines.push('');
lines.push(
  '**Read this column correctly.** Every band below is a *husbandry target range* — the concentration ' +
    'the laboratory advises keeping an aquarium at. **None of them is a measurement resolution claim.** ' +
    'No laboratory anywhere in this file states that it can resolve a difference of the size of its own ' +
    'band, and none should be read as claiming so. Triton advising 1320–1370 mg/L of magnesium is advice ' +
    'about husbandry, not an assertion that it measures magnesium to ±1.9%.'
);
lines.push('');
lines.push(
  'These widths describe husbandry guidance and interface classifications only. Without a numerical ' +
    'precision series from the laboratory that produced a reading, at the measured concentration, this ' +
    'project does not decide whether crossing a band edge is analytically resolvable.'
);
lines.push('');

const bandRows = [];
for (const symbol of symbols) {
  for (const claim of targetClaims(symbol)) {
    if (typeof claim.min !== 'number' || typeof claim.max !== 'number') continue;
    const centre = centralTarget(claim);
    if (!centre) continue;
    // Most of these bands are not symmetric around the target, so a single "±x%" would
    // misdescribe them: ATI's iron band runs from 60% below its setpoint to 5900% above.
    // The two headroom figures are reported separately, and the sort uses the tighter one,
    // because that is the side a reading fails on first.
    bandRows.push({
      symbol,
      lab: claim.lab,
      kind: claim.kind,
      below: ((centre - claim.min) / centre) * 100,
      above: ((claim.max - centre) / centre) * 100,
      tighter: Math.min(((centre - claim.min) / centre) * 100, ((claim.max - centre) / centre) * 100),
      band: `${claim.min}–${claim.max} ${claim.unit}`,
      centre,
    });
  }
}
bandRows.sort((a, b) => a.tighter - b.tighter);

// Split by method family before anything is compared. A titrated alkalinity band and an
// ICP calcium band are not two entries on one scale; putting them in one sorted table is
// what produced the "Fauna Marin's KH band is the tightest" claim, which compared a
// titration against a plasma measurement.
const bandsByFamily = new Map();
for (const row of bandRows) {
  const family = familyOf(row.symbol);
  if (!bandsByFamily.has(family)) bandsByFamily.set(family, []);
  bandsByFamily.get(family).push(row);
}

const pct = (n) => (n >= 1000 ? `+${(n / 100).toFixed(0)}×` : `${n.toFixed(1)}%`);
const natureOf = (row) =>
  row.kind === 'ceiling' || row.kind === 'floor' ? 'husbandry limit' : 'husbandry target range';

function bandTable(rows) {
  const out = [
    '| Element | Laboratory | Published band | Nature of the band | Central target | Headroom below | Headroom above | Tighter side |',
    '| --- | --- | --- | --- | --- | --- | --- | --- |',
  ];
  for (const row of rows) {
    out.push(
      `| **${row.symbol}** | ${labName(row.lab)} | ${row.band} | ${natureOf(row)} — *resolution claim: none published* | ` +
        `${Number(row.centre.toPrecision(5))} | −${pct(row.below)} | +${pct(row.above)} | **${row.tighter.toFixed(1)}%** |`
    );
  }
  return out;
}

// ICP bands first. Their widths are described, never compared with another laboratory's
// precision series.
const icpBands = bandsByFamily.get('icp') ?? [];
lines.push(`#### Measured by ICP — ${icpBands.length} bands`);
lines.push('');
if (icpBands.length === 0) {
  lines.push('None. No laboratory publishes a band for a parameter documented as ICP.');
  lines.push('');
} else {
  lines.push(...bandTable(icpBands));
  lines.push('');
  const tightest = icpBands[0];
  lines.push(
    `The tightest is ${labName(tightest.lab)} on ${tightest.symbol}: a reading ${tightest.tighter.toFixed(1)}% ` +
      'below its target is already reported as low. This describes the published husbandry band only. ' +
      'No claim is made about whether that laboratory can resolve a crossing of the band edge.'
  );
  lines.push('');
}

// Everything else: shown, because the bands are real and readers meet them on their
// reports — but held out of the width comparison, with the reason on the row.
const otherFamilies = [...bandsByFamily.entries()].filter(([family]) => family !== 'icp');
if (otherFamilies.length > 0) {
  const total = otherFamilies.reduce((n, [, rows]) => n + rows.length, 0);
  lines.push(`#### Not measured by ICP — ${total} bands, shown but not compared`);
  lines.push('');
  lines.push(
    'These are on the same report and the same invoice, and a reader meets them alongside the elements. ' +
      'They are **not** on the same scale as the table above: a commercial "ICP test" is a composite of ' +
      'instruments, and the width of a titrated band cannot be read against a plasma dispersion. Each ' +
      'section says why it is out.'
  );
  lines.push('');
  for (const [family, rows] of otherFamilies.sort((a, b) => b[1].length - a[1].length)) {
    const evidence = rows.map((r) => families.bySymbol[r.symbol]).find(Boolean);
    lines.push(
      `**${FAMILY_LABELS[family]}** — excluded from the width comparison: ${EXCLUSION_REASON[family]}.` +
        (family === 'unknown'
          ? ' Not a formality: not knowing the method is not permission to assume the usual one.'
          : evidence
            ? ` Source: ${labName(evidence.lab)}, ${link(evidence.url)}, read ${evidence.retrieved}.`
            : '')
    );
    lines.push('');
    lines.push(...bandTable(rows));
    lines.push('');
  }
}

lines.push(
  'None of this says the laboratories measure badly. Band width is husbandry guidance, not a measurement-' +
    'resolution claim. Without same-laboratory precision at the measured concentration, this comparison ' +
    'does not decide whether a band-edge crossing is analytically resolvable.'
);
lines.push('');

// ------------------------------------- published dispersion observations
{
  lines.push('## Published Oceamo control-sample dispersion, by element');
  lines.push('');
  lines.push(
    'Published dispersion from the laboratory\'s own control samples and certified reference materials, ' +
      'sorted by the **worst observed** figure for each parameter. These are discrete observations at the ' +
      'concentrations printed in the source. They describe the dataset; they are not assigned to a reading ' +
      'at a different concentration.'
  );
  lines.push('');
  lines.push(
    'The spread is quoted as the source writes it, "(±X)%", **with no statement of what X is** — standard ' +
      'deviation, standard error and range differ by a factor of two or three, and the source does not ' +
      'say which. So these are read as an order of magnitude, never as a confidence interval.'
  );
  lines.push('');

  const byElement = new Map();
  for (const entry of ranges.precisionData.entries) {
    if (entry.dispersionPercent == null || entry.levelValue == null) continue;
    if (!byElement.has(entry.element)) byElement.set(entry.element, []);
    byElement.get(entry.element).push(entry);
  }
  const dispersionRows = [...byElement.entries()]
    .map(([symbol, points]) => {
      const byLevel = [...points].sort((a, b) => a.levelValue - b.levelValue);
      const lowest = byLevel[0];
      const worst = [...points].sort((a, b) => b.dispersionPercent - a.dispersionPercent)[0];
      const best = [...points].sort((a, b) => a.dispersionPercent - b.dispersionPercent)[0];
      // Shape is judged on control samples only. The CRM rows sit at their own odd
      // concentrations and carry a different material, so including them would read a
      // change of material as a change of concentration.
      const controls = byLevel.filter((p) => p.materialType === 'control sample');
      // Does the dispersion actually fall as concentration rises? For the ICP-MS traces it
      // does, steeply. For the IC majors it does not — the middle level is the worst one,
      // which no "improves with concentration" story survives.
      let shape = 'single level';
      let peaks = false;
      if (controls.length > 1) {
        const cWorst = [...controls].sort((a, b) => b.dispersionPercent - a.dispersionPercent)[0];
        const cBest = [...controls].sort((a, b) => a.dispersionPercent - b.dispersionPercent)[0];
        const falling = controls.every((p, i) => i === 0 || p.dispersionPercent <= controls[i - 1].dispersionPercent);
        const rising = controls.every((p, i) => i === 0 || p.dispersionPercent >= controls[i - 1].dispersionPercent);
        const span = cWorst.dispersionPercent / cBest.dispersionPercent;
        // A worst point strictly between the ends is a genuine interior peak. A worst point
        // AT an end is just a monotonic trend, and calling it "the middle" would be false.
        peaks = !falling && !rising && cWorst !== controls[0] && cWorst !== controls[controls.length - 1];
        if (falling) shape = span >= 2 ? 'falls steeply with concentration' : 'falls slightly';
        else if (rising) shape = span >= 2 ? 'rises steeply with concentration' : 'rises slightly';
        else if (peaks) shape = `**peaks in the middle** — worst at ${cWorst.levelValue} ${cWorst.levelUnit}`;
        else shape = 'not monotonic';
        worst.peakLevel = cWorst.levelValue;
        worst.peakUnit = cWorst.levelUnit;
      }
      return { symbol, lowest, worst, best, points: byLevel, method: lowest.method, shape, peaks };
    })
    .sort((a, b) => b.worst.dispersionPercent - a.worst.dispersionPercent);

  lines.push('| Element | Method | Worst published | Best published | Span | Shape | All levels |');
  lines.push('| --- | --- | --- | --- | --- | --- | --- |');
  for (const row of dispersionRows) {
    const single = row.points.length === 1;
    const span = single ? '—' : `**${(row.worst.dispersionPercent / row.best.dispersionPercent).toFixed(1)}×**`;
    const crm = row.points.some((p) => p.materialType === 'certified reference material');
    lines.push(
      `| **${row.symbol}** | ${row.method} | ±${row.worst.dispersionPercent}% at ${row.worst.levelValue} ${row.worst.levelUnit} | ` +
        `${single ? '*only one level*' : `±${row.best.dispersionPercent}% at ${row.best.levelValue} ${row.best.levelUnit}`} | ` +
        `${span} | ${row.shape} | ${row.points.map((p) => `${p.levelValue}: ±${p.dispersionPercent}%${p.materialType === 'certified reference material' ? ' *(CRM)*' : ''}`).join(' · ')}${crm ? '' : ''} |`
    );
  }
  lines.push('');

  const multi = dispersionRows.filter((r) => r.points.length > 1);
  const steepFallers = multi.filter((r) => r.shape.startsWith('falls steeply'));
  const peakers = multi.filter((r) => r.peaks);
  const worstOverall = dispersionRows[0];
  const names = (rs) => rs.map((r) => r.symbol).join(', ');

  lines.push(
    `The worst figure in the set is **${worstOverall.symbol}**, ±${worstOverall.worst.dispersionPercent}% at ` +
      `${worstOverall.worst.levelValue} ${worstOverall.worst.levelUnit}. **A per-element dispersion is not a ` +
      'single constant**: every figure remains attached to its published concentration and material.'
  );
  lines.push('');
  lines.push(
    `The level-dependence is real but it is **not one pattern**. ${steepFallers.length} elements ` +
      `(${names(steepFallers)}) fall steeply as concentration rises, which is the expected shape near a ` +
      `detection limit — iron improves by a factor of 7.9 between 1 and 10 ppb. But ${peakers.length} ` +
      `(${names(peakers)}) are **worst in the middle of their published range**, not at the bottom` +
      (peakers.length > 0
        ? ` — ${peakers.map((r) => `${r.symbol} peaks at ${r.worst.peakLevel} ${r.worst.peakUnit}`).join(', ')}`
        : '') +
      '. No "precision improves with concentration" story explains that, and this project does not ' +
      'offer one: the shape is recorded, not interpreted.'
  );
  lines.push('');
  lines.push(
    'The mixed shapes are also why this project does not invent an intermediate figure. A linear ' +
      'interpolation would be a model added by this project, not a value published by the laboratory; ' +
      'using the lowest or nearest level would silently move an observation to different conditions.'
  );
  lines.push('');
  lines.push(
    '*Rows mixing control samples with certified reference material are marked. A CRM figure is not ' +
      'directly comparable with a control-sample figure at a neighbouring level — nickel is ±3.32% at ' +
      '1 ppb on a control sample and ±6.02% at 1.04 ppb on a CRM.*'
  );
  lines.push('');

  // The systematic biases. A different failure mode, kept visually apart on purpose.
  // The worst recoveries in the set. Not a separate list of "biased elements" — every row
  // has a recovery, and these are simply the ones furthest from 100.
  const BIAS_CUTOFF = 10;
  const bias = ranges.precisionData.entries
    .filter((e) => Math.abs(e.accuracyPercent - 100) >= BIAS_CUTOFF)
    .sort((a, b) => Math.abs(b.accuracyPercent - 100) - Math.abs(a.accuracyPercent - 100));
  if (bias.length > 0) {
    lines.push('### Systematic bias, which is a different problem');
    lines.push('');
    lines.push(
      'Mean recovery away from 100%. Not a spread: the method reads consistently high or low, so running ' +
        'the sample again does not reveal it and averaging does not remove it. These never enter a noise ' +
        'threshold — a threshold asks whether a difference is resolvable, a bias asks whether the number ' +
        'is in the right place.'
    );
    lines.push('');
    lines.push(`Every recovery in the dataset more than ${BIAS_CUTOFF}% from true, worst first.`);
    lines.push('');
    lines.push('| Element | Mean recovery | Level | Material | Reads |');
    lines.push('| --- | --- | --- | --- | --- |');
    for (const entry of bias) {
      const off = `${entry.accuracyPercent < 100 ? 'low' : 'high'} by ${Math.abs(entry.accuracyPercent - 100).toFixed(2)}%`;
      lines.push(
        `| **${entry.element}** | ${entry.accuracyPercent}% | ${entry.levelValue} ${entry.levelUnit} | ` +
          `${entry.materialType === 'certified reference material' ? 'CRM' : 'control'} | ${off} |`
      );
    }
    lines.push('');

    // Elements whose recovery crosses 100 across their own levels. A single per-element
    // bias figure would not just be imprecise for these — it would have the wrong sign.
    const byEl = new Map();
    for (const e of ranges.precisionData.entries) {
      if (!byEl.has(e.element)) byEl.set(e.element, []);
      byEl.get(e.element).push(e);
    }
    const signFlips = [...byEl.entries()]
      .filter(([, es]) => es.some((e) => e.accuracyPercent < 97) && es.some((e) => e.accuracyPercent > 103))
      .map(([symbol, es]) => {
        const lo = es.reduce((a, b) => (a.accuracyPercent < b.accuracyPercent ? a : b));
        const hi = es.reduce((a, b) => (a.accuracyPercent > b.accuracyPercent ? a : b));
        return `**${symbol}** reads ${lo.accuracyPercent}% at ${lo.levelValue} ${lo.levelUnit} and ${hi.accuracyPercent}% at ${hi.levelValue} ${hi.levelUnit}`;
      });
    if (signFlips.length > 0) {
      lines.push(
        `**The bias is level-dependent, and it changes sign.** ${signFlips.join('; ')}. A single ` +
          'per-element recovery figure would not merely be imprecise for these — it would have the wrong ' +
          'sign at one end of the range. The same objection that killed the constant dispersion kills the ' +
          'constant bias.'
      );
      lines.push('');
    }
    lines.push(
      'For a parameter reported near its detection limit, the bias is larger than most of the dispersions ' +
        'in the table above. A result can be perfectly repeatable and still wrong by a fifth.'
    );
    lines.push('');
  }
}

// -------------------------------------- the bottled natural seawater, alone
//
// ATI sells this water. ATI analysed it. The other two laboratories' published figures
// disagree with ATI's verdict on it.
{
  const bottle = JSON.parse(
    await readFile('fixtures/real/ati/ati-absolute-ocean-charge-5.expected.json', 'utf8')
  ).reports[0];
  const factor = 35 / bottle.salinityPsu;

  lines.push('## A bottle of natural seawater, judged by three laboratories');
  lines.push('');
  lines.push(
    '`ati-absolute-ocean-charge-5` is not an aquarium. It is ATI\'s batch certificate for **Absolute ' +
      'Ocean**, the natural seawater ATI collects, bottles and sells — analysed by ATI itself, and ' +
      `published by ATI. Sampled at ${bottle.salinityPsu} PSU, so the rescale to 35 PSU is a factor of ` +
      `${factor.toFixed(3)} and changes almost nothing.`
  );
  lines.push('');

  const rows = [];
  for (const measurement of bottle.measurements) {
    if (measurement.status !== 'measured') continue;
    const claims = targetClaims(measurement.element);
    const labsHere = new Set(claims.map((c) => c.lab));
    if (labsHere.size < 2) continue;

    const unit = claims[0].unit;
    const perMicrogram = /µg|μg/.test(unit);
    let raw =
      measurement.valueUgL != null
        ? perMicrogram
          ? measurement.valueUgL
          : measurement.valueUgL / 1000
        : Number(measurement.rawValue.replace(',', '.'));
    if (!Number.isFinite(raw)) continue;
    const judged = CONSERVATIVE_SYMBOLS.includes(measurement.element) ? raw * factor : raw;

    const perLab = {};
    for (const claim of claims) {
      const v = verdict(claim, judged);
      if (v !== null) (perLab[claim.lab] ??= []).push(v);
    }
    const distinct = new Set(Object.values(perLab).flat());
    if (distinct.size > 1) rows.push({ measurement, raw, judged, unit, perLab });
  }

  if (rows.length === 0) {
    lines.push('All three laboratories agree on every element they both publish a band for.');
  } else {
    lines.push('Elements on which they do **not** agree about this bottle:');
    lines.push('');
    // A cross-laboratory classification has no common precision denominator. Every row
    // remains a numerical comparison of published bands, never a resolution verdict.
    const thresholdOf = (r) => noiseThresholdFor(r.measurement.element);
    const noneAtAll = rows.filter((r) => thresholdOf(r).percent == null);
    const list = (xs) =>
      xs.length <= 1 ? xs.join('') : `${xs.slice(0, -1).join(', ')} and ${xs[xs.length - 1]}`;
    const syms = (rs) => list(rs.map((r) => r.measurement.element));

    lines.push(
      'Each row carries the numerical margin by which the ATI reading misses another laboratory\'s ' +
        'published edge. It does **not** say whether that margin is resolvable: no ATI-specific numerical ' +
        'precision series is loaded, and Oceamo\'s control-sample figures are not transferred to ATI.'
    );
    lines.push('');
    if (noneAtAll.length > 0) {
      lines.push(
        `**No threshold at all for ${syms(noneAtAll)}** — ` +
          noneAtAll.map((r) => `${r.measurement.element}: ${thresholdOf(r).excluded}`).join('; ') +
          '. The margin is shown; whether it is resolvable is not claimed either way.'
      );
      lines.push('');
    }
    lines.push('| Element | Measured | At 35 PSU | ATI Aquaristik | Fauna Marin | TRITON | Resolution status |');
    lines.push('| --- | --- | --- | --- | --- | --- | --- |');
    for (const row of rows) {
      const cell = (lab) => {
        const v = row.perLab[lab];
        if (!v) {
          const any = (ranges.claims.byElement[row.measurement.element] ?? []).some((c) => c.lab === lab);
          return any ? '*no band*' : '—';
        }
        const claim = targetClaims(row.measurement.element).find((c) => c.lab === lab);
        const margin = marginPercent(claim, row.judged);
        const suffix =
          margin == null
            ? ''
            : margin >= 100
              ? ` (×${(1 + margin / 100).toFixed(0)})`
              : ` (${margin.toFixed(2)}%)`;
        return [...new Set(v)].map((x) => `**${x}**`).join(' / ') + suffix;
      };

      const margins = Object.keys(row.perLab)
        .map((lab) => marginPercent(targetClaims(row.measurement.element).find((c) => c.lab === lab), row.judged))
        .filter((m) => m != null);
      const worstMargin = margins.length ? Math.max(...margins) : null;
      const threshold = noiseThresholdFor(row.measurement.element);
      const rests =
        worstMargin == null
          ? '—'
          : `${worstMargin.toFixed(2)}% past the furthest edge — *${threshold.excluded}; numerical comparison only*`;

      lines.push(
        `| **${row.measurement.element}** | ${Number(row.raw.toPrecision(5))} ${row.unit} | ` +
          `${Number(row.judged.toPrecision(5))} ${row.unit} | ${cell('ati')} | ${cell('faunamarin')} | ` +
          `${cell('triton')} | ${rests} |`
      );
    }
    lines.push('');

    if (noneAtAll.length > 0) {
      lines.push(
        `**No applicable same-laboratory dispersion.** ${noneAtAll.map((r) => `**${r.measurement.element}**`).join(', ')} — ` +
          noneAtAll.map((r) => thresholdOf(r).excluded).join('; ') +
          '. Shown with their margins and left unjudged.'
      );
      lines.push('');
    }
    lines.push(
      '**What this does not show.** One bottle, one batch, one date. Whether the same holds for other ' +
        'batches, other bottled seawater, or an actual aquarium is untested here.'
    );
    lines.push('');
  }
}

// ------------------------------------------------------ real measured values
lines.push('## The same real measurement, judged by each laboratory');
lines.push('');
lines.push(
  '**Neither of these is an aquarium.** Both are bottles of commercial natural seawater sold by ATI. ' +
    'They show that three laboratories disagree about the same water; they show nothing about how they ' +
    'would judge a reef tank.'
);
lines.push('');
lines.push(
  'Values from real ATI reports in `fixtures/real/ati/`, not invented. Conservative elements are shown ' +
    'rescaled to 35 PSU, because every laboratory states its references at that salinity; the raw reading ' +
    'and the sample salinity are given beside them. A blank verdict means that laboratory publishes a ' +
    'figure but no band, so it cannot classify anything.'
);
lines.push('');



for (const fixture of ['ati-nsw-charge-208', 'ati-absolute-ocean-charge-5']) {
  const report = JSON.parse(await readFile(`fixtures/real/ati/${fixture}.expected.json`, 'utf8')).reports[0];
  const salinity = report.salinityPsu;
  const factor = 35 / salinity;

  const interesting = report.measurements.filter((m) => {
    if (m.status !== 'measured') return false;
    const labsHere = new Set(targetClaims(m.element).map((c) => c.lab));
    return labsHere.size >= 2;
  });
  if (interesting.length === 0) continue;

  lines.push(`### ${fixture} — sampled at ${salinity} PSU, rescale factor ${factor.toFixed(3)}`);
  lines.push('');
  const labsHeader = [...new Set(symbols.flatMap((s) => targetClaims(s).map((c) => c.lab)))];
  lines.push('| Element | As measured | At 35 PSU | ' + labsHeader.map(labName).join(' | ') + ' |');
  lines.push('| --- | --- | --- | ' + labsHeader.map(() => '---').join(' | ') + ' |');

  for (const measurement of interesting) {
    const claims = targetClaims(measurement.element);
    const unit = claims[0].unit;
    const perMicrogram = /µg|μg/.test(unit);

    let raw;
    if (measurement.valueUgL != null) raw = perMicrogram ? measurement.valueUgL : measurement.valueUgL / 1000;
    else raw = Number(measurement.rawValue.replace(',', '.'));
    if (!Number.isFinite(raw)) continue;

    const conservative = CONSERVATIVE_SYMBOLS.includes(measurement.element);
    const judged = conservative ? raw * factor : raw;

    const cells = labsHeader.map((lab) => {
      const forLab = claims.filter((c) => c.lab === lab);
      if (forLab.length === 0) {
        // It may still publish a natural-seawater statement — which is not a target and
        // cannot judge anything. That is a different fact from publishing nothing.
        const anyClaim = (ranges.claims.byElement[measurement.element] ?? []).some((c) => c.lab === lab);
        return anyClaim ? '*seawater figure only*' : '—';
      }
      const verdicts = forLab.map((c) => verdict(c, judged)).filter((v) => v !== null);
      if (verdicts.length === 0) return '*no band published*';
      return [...new Set(verdicts)].map((v) => `**${v}**`).join(' / ');
    });

    lines.push(
      `| **${measurement.element}** | ${Number(raw.toPrecision(5))} ${unit} | ` +
        `${conservative ? Number(judged.toPrecision(5)) + ' ' + unit : '*not rescaled*'} | ${cells.join(' | ')} |`
    );
  }
  lines.push('');
}

// ------------------------------------------------- what is and is not public
lines.push('## What this project has documented for each laboratory');
lines.push('');
lines.push(
  'This is an evidence register, not an exhaustive claim about everything a laboratory may have ' +
    'published. “Not loaded” remains different from “does not exist”.'
);
lines.push('');
lines.push('| Laboratory | Public | Behind a login | Not published | Evidence |');
lines.push('| --- | --- | --- | --- | --- |');
for (const [lab, status] of Object.entries(ranges.publicationStatus)) {
  lines.push(
    `| ${labName(lab)} | ${status.published} | ${status.behindAuthentication} | ${status.notPublished} | ` +
      `${status.evidence} ${link(status.source)} |`
  );
}
lines.push('');

// ---------------------------------------------------- measurement uncertainty
{
  const u = ranges.measurementUncertainty;
  lines.push('## What each laboratory says about its own measurement uncertainty');
  lines.push('');
  lines.push(`**${u._finding}**`);
  lines.push('');
  lines.push(u._notDetectionLimits);
  lines.push('');
  lines.push('| Laboratory | Numerical series loaded here | ISO 17025 | What the reviewed source says | Source |');
  lines.push('| --- | --- | --- | --- | --- |');
  for (const [lab, entry] of Object.entries(u.byLab)) {
    const said = entry.quotes.length
      ? entry.quotes.map((q, i) => `"${q}"${entry.quoteTranslation ? ` — *${entry.quoteTranslation[i]}*` : ''}`).join('<br>')
      : '*nothing found*';
    lines.push(
      `| ${labName(lab)} | ${entry.publishesNumber ? 'yes' : '**no**'} | ${entry.iso17025} | ${said} | ` +
        `${link(entry.source.url)} (${entry.source.retrieved}) |`
    );
  }
  lines.push('');
  for (const [lab, entry] of Object.entries(u.byLab)) {
    if (entry.paraphrase) {
      lines.push(`**${labName(lab)}.** ${entry.paraphrase}`);
      lines.push('');
      lines.push(`— ${link(entry.source.url)}, read ${entry.source.retrieved}.`);
      lines.push('');
    }
  }
}

lines.push('## Laboratories without reference claims in the comparison table');
lines.push('');
lines.push('| Laboratory | Why it is absent |');
lines.push('| --- | --- |');
for (const [lab, reason] of Object.entries(ranges.absentLabs)) {
  lines.push(`| ${labName(lab)} | ${reason} |`);
}
lines.push('');

// ------------------------------------------------------------ open questions
if (nsw.orderOfMagnitude) {
  lines.push('## Open questions');
  lines.push('');
  lines.push(
    'Findable, citable, and not conclusive. These are kept apart from the reference values because their ' +
      'precision is not the same, and nothing below licenses a judgement on any measurement.'
  );
  lines.push('');
  for (const [symbol, entry] of Object.entries(nsw.orderOfMagnitude)) {
    lines.push(`**${symbol} — ${entry.statement}** (${Number(entry.approximateUgPerLitre.toPrecision(3))} µg/L)`);
    lines.push('');
    lines.push(`> ${entry.quote}`);
    lines.push('');
    lines.push(`— ${entry.source.citation} ${link(entry.source.url)}, read ${entry.source.retrieved}`);
    lines.push('');
    lines.push(`Conversion: ${entry.conversion}`);
    lines.push('');
    lines.push(`**Limits.** ${entry.limits}`);
    lines.push('');
    lines.push(`**Why it is here.** ${entry.whyItIsHere}`);
    lines.push('');
    for (const q of entry.openQuestions ?? []) {
      lines.push(`- ${q.question}`);
      lines.push(`  - *Not a conclusion:* ${q.whyItIsNotAConclusion}`);
      lines.push('');
    }
  }
}

// -------------------------------------------------------- external statements
if (ranges.externalStatements?.length) {
  lines.push('## Statements from the laboratories that bear on the method');
  lines.push('');
  for (const statement of ranges.externalStatements) {
    lines.push(`**${labName(statement.lab)}** — ${link(statement.source.url)}, read ${statement.source.retrieved}`);
    lines.push('');
    lines.push('> ' + statement.quote.replace(/\n/g, ' '));
    lines.push('');
    if (statement.translation) {
      lines.push('> *' + statement.translation.replace(/\n/g, ' ') + '*');
      lines.push('');
    }
    lines.push(`Bears on: ${statement.supports}`);
    lines.push('');
  }
}

// ------------------------------------------------------------------ sources
lines.push('## Sources');
lines.push('');
for (const meta of Object.values(ranges.labs)) {
  const urls = meta.sources ?? [meta.url].filter(Boolean);
  lines.push(`- **${meta.name}** — read ${meta.retrieved}: ${urls.map(link).join(', ')}`);
  if (meta.coverage) lines.push(`  - ${meta.coverage}`);
  if (meta.note) lines.push(`  - ${meta.note}`);
}
lines.push('');

console.log(lines.join('\n'));
