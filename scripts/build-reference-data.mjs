// Builds src/lib/data/nsw-reference.json and src/lib/data/lab-ranges.json.
//
//   node scripts/build-reference-data.mjs
//
// Every number below is either copied from a cited published table or derived from one by
// arithmetic that is written out in the output. Nothing is remembered, interpolated or
// rounded to look plausible. A parameter with no source does not appear in the output —
// it appears in the `unsourced` list instead.

import { readFile, writeFile } from 'node:fs/promises';

const RETRIEVED = '2026-08-02';

/**
 * What kind of statement a published figure is. A laboratory can publish several of these
 * for one element without contradicting itself, so they are never merged.
 */
const CLAIM_KINDS = {
  setpoint: 'a single ideal value the lab targets',
  'setpoint-with-bands': 'an ideal value with the band edges the lab draws around it',
  range: 'an acceptable interval, without a stated ideal',
  'recommended-range': 'an interval the lab recommends for an aquarium',
  'stated-natural-seawater': "the lab's own statement of what natural seawater contains",
  ceiling: 'an upper limit only — "should remain below X"',
  floor: 'a lower limit only',
};

// ---------------------------------------------------------------------------
// Natural seawater
// ---------------------------------------------------------------------------

/**
 * Table D.3 of the TEOS-10 Manual, "The sea salt composition definition for seawater of
 * Reference-Composition at 25°C and 101325 Pa", which reproduces Table 4 of
 * Millero et al. (2008a) — the official definition of Reference-Composition seawater.
 *
 * Xj: mole fraction × 10^-7. Mj: molar mass, g/mol. Wj: mass fraction of total solute.
 * Copied verbatim from the manual; see `sources.millero2008` in the output.
 */
const REFERENCE_COMPOSITION = [
  { solute: 'Na+',     Mj: 22.98976928, Xj: 4188071, Wj: 0.3065958 },
  { solute: 'Mg2+',    Mj: 24.3050,     Xj: 471678,  Wj: 0.0365055 },
  { solute: 'Ca2+',    Mj: 40.078,      Xj: 91823,   Wj: 0.0117186 },
  { solute: 'K+',      Mj: 39.0983,     Xj: 91159,   Wj: 0.0113495 },
  { solute: 'Sr2+',    Mj: 87.62,       Xj: 810,     Wj: 0.0002260 },
  { solute: 'Cl-',     Mj: 35.453,      Xj: 4874839, Wj: 0.5503396 },
  { solute: 'SO42-',   Mj: 96.0626,     Xj: 252152,  Wj: 0.0771319 },
  { solute: 'HCO3-',   Mj: 61.01684,    Xj: 15340,   Wj: 0.0029805 },
  { solute: 'Br-',     Mj: 79.904,      Xj: 7520,    Wj: 0.0019134 },
  { solute: 'CO32-',   Mj: 60.0089,     Xj: 2134,    Wj: 0.0004078 },
  { solute: 'B(OH)4-', Mj: 78.8404,     Xj: 900,     Wj: 0.0002259 },
  { solute: 'F-',      Mj: 18.9984032,  Xj: 610,     Wj: 0.0000369 },
  { solute: 'OH-',     Mj: 17.00733,    Xj: 71,      Wj: 0.0000038 },
  { solute: 'B(OH)3',  Mj: 61.8330,     Xj: 2807,    Wj: 0.0005527 },
  { solute: 'CO2',     Mj: 44.0095,     Xj: 86,      Wj: 0.0000121 },
];

/** Table D.4 of the same manual. */
const STANDARD_OCEAN_REFERENCE_SALINITY_G_PER_KG = 35.16504; // = 35 PSU
const REFERENCE_SALINITY_MOLAR_MASS_G_PER_MOL = 31.4038218;

/** IUPAC 2021 conventional atomic weights, same table as src/lib/elements/canonical.ts. */
const ATOMIC_WEIGHT = { S: 32.06, B: 10.81 };

/**
 * How each element is recovered from the solutes above.
 * `fromSolutes` lists the solutes that carry the element, with how many atoms of it each
 * one contributes.
 */
const ELEMENT_FROM_SOLUTES = {
  Na: { fromSolutes: [['Na+', 1]] },
  Mg: { fromSolutes: [['Mg2+', 1]] },
  Ca: { fromSolutes: [['Ca2+', 1]] },
  K: { fromSolutes: [['K+', 1]] },
  Sr: { fromSolutes: [['Sr2+', 1]] },
  Cl: { fromSolutes: [['Cl-', 1]] },
  Br: { fromSolutes: [['Br-', 1]] },
  F: { fromSolutes: [['F-', 1]] },
  S: { fromSolutes: [['SO42-', 1]], atomicWeight: ATOMIC_WEIGHT.S },
  B: { fromSolutes: [['B(OH)4-', 1], ['B(OH)3', 1]], atomicWeight: ATOMIC_WEIGHT.B },
};

const bySolute = new Map(REFERENCE_COMPOSITION.map((row) => [row.solute, row]));

function elementConcentrationMgPerKg(spec) {
  // Moles of the element per mole of sea salt, as a fraction of 10^7.
  const moleFractionTimes1e7 = spec.fromSolutes.reduce(
    (total, [solute, atoms]) => total + bySolute.get(solute).Xj * atoms,
    0
  );
  // The mass of one atom of the element. For a monatomic ion this is the solute's own
  // molar mass; for S and B the ion carries oxygen and hydrogen too, so the element's
  // atomic weight is used instead.
  const massPerMole =
    spec.atomicWeight ?? bySolute.get(spec.fromSolutes[0][0]).Mj;

  const gramsPerKg =
    (moleFractionTimes1e7 / 1e7) *
    (massPerMole / REFERENCE_SALINITY_MOLAR_MASS_G_PER_MOL) *
    STANDARD_OCEAN_REFERENCE_SALINITY_G_PER_KG;

  return gramsPerKg * 1000;
}

/**
 * Seawater density, from the TEOS-10 equation of state.
 *
 * Computed with the GSW Oceanographic Toolbox — Python `gsw` 3.6.23, the reference
 * implementation published by the TEOS-10 group:
 *
 *     gsw.rho_t_exact(SA = 35.16504 g/kg, t = 25 degC, p = 0 dbar) = 1023.3436 kg/m3
 *
 * The same run reproduced all four worked examples published at
 * https://www.teos-10.org/pubs/gsw/html/gsw_rho_t_exact.html to twelve significant
 * figures. That is what makes the number trustworthy rather than merely computed.
 *
 * **Why 25 degC.** A decision, not a detail: between 20 and 25 degC the density of
 * standard seawater moves 0.139%, larger than the differences this file is used to
 * measure. 25 degC is chosen because the Reference Composition is itself defined at
 * 25 degC and 101325 Pa (TEOS-10 Table D.3), so the composition and the density it is
 * converted with are stated at one and the same condition.
 *
 * **No laboratory states the temperature at which it reports mg/L** — not ATI, not any of
 * the other five. Every per-litre value here inherits roughly +/-0.15% from that alone.
 */
const DENSITY_KG_PER_LITRE = 1.0233436;
const DENSITY_TEMPERATURE_C = 25;
const DENSITY_PRESSURE_DBAR = 0;
const DENSITY_UNCERTAINTY_PERCENT = 0.15;

/**
 * A consistency check, NOT the source.
 *
 * This value is DERIVED, not quoted from a table. No published density table for
 * standard seawater at these conditions could be read in a form good enough to copy from
 * — the TEOS-10 Manual defines the equation of state but states no numeric density, and
 * the UNESCO and NOAA documents found publish charts rather than usable digits.
 *
 * It is derived from two independent published datasets: ATI's own major-element
 * setpoints, expressed per litre, divided by the Reference Composition values computed
 * above, expressed per kilogram. Ten major elements give a tight cluster; the spread is
 * ATI's rounding.
 *
 * Using it as the density is circular: it is tuned so ATI's majors read 1.000, and then
 * used to measure ATI's deviations. It is kept only as a watchdog — ATI's setpoints and
 * the Reference Composition are two independent published datasets describing the same
 * water, so their ratio should sit on the physical density. If they drift apart by more
 * than half a percent, either ATI changed its setpoints or this pipeline broke.
 *
 * Basis: the six elements carrying 99.5% of sea salt mass, whose ratios agree to within
 * 0.5% of one another. The other four majors are excluded because they do not agree, and
 * that disagreement is reported separately in setpointDeviations rather than averaged in.
 */
const DENSITY_BASIS = ['Cl', 'Na', 'Mg', 'Ca', 'K', 'Sr'];
const CONSISTENCY_TOLERANCE_PERCENT = 0.5;

function deriveDensityFromAti(nswMgPerKg, atiSetpoints) {
  const all = [];
  for (const [symbol, value] of Object.entries(nswMgPerKg)) {
    const setpoint = atiSetpoints[symbol]?.setpoint;
    if (typeof setpoint === 'number' && setpoint > 0) all.push({ symbol, ratio: setpoint / value });
  }
  const basis = all.filter((r) => DENSITY_BASIS.includes(r.symbol));
  const mean = basis.reduce((sum, r) => sum + r.ratio, 0) / basis.length;
  return {
    all,
    basis,
    mean,
    min: Math.min(...basis.map((r) => r.ratio)),
    max: Math.max(...basis.map((r) => r.ratio)),
  };
}

const rawMgPerKg = {};
for (const [symbol, spec] of Object.entries(ELEMENT_FROM_SOLUTES)) {
  rawMgPerKg[symbol] = Number(elementConcentrationMgPerKg(spec).toPrecision(6));
}

// ---------------------------------------------------------------------------
// ATI reference ranges
// ---------------------------------------------------------------------------

const ATI_CAPTURE = process.env.ATI_RANGES ?? 'fixtures/real/ati-web/_reference-values.json';
const atiCapture = JSON.parse(await readFile(ATI_CAPTURE, 'utf8'));

const ATI_SYMBOL_TO_CANONICAL = { 'Al.': 'Al', 'La.': 'La', 'Sal. total': 'Sal' };

/**
 * Triton, read directly off the pages on 2026-08-02 — not through a summariser.
 *
 * Reading them directly changed the conclusion. Triton's two public pages appeared to
 * contradict each other on calcium (420–480 vs 420–440); they do not. They state two
 * different quantities:
 *
 *   the FAQ gives a RECOMMENDED RANGE for a tank,
 *   the supplements page gives Triton's STATED NATURAL SEAWATER concentration.
 *
 * Those are not the same claim and must never be collapsed into one. That distinction is
 * why every entry below carries a `kind`.
 *
 * `quote` is the sentence the number was read from, so any later reader can check it
 * without refetching.
 */
const TRITON_FAQ = { url: 'https://www.triton.de/en/faq', retrieved: '2026-08-02', readDirectly: true };
const TRITON_SUPP = { url: 'https://www.triton.de/en/products/supplements', retrieved: '2026-08-02', readDirectly: true };

/**
 * Fauna Marin, read directly 2026-08-02 from the saved HTML of each knowledge-base page.
 *
 * Each page carries a labelled `Richtwert` field — a guide value for the aquarium. The
 * values below are that field, not prose. German notation: `19.500` is nineteen thousand
 * five hundred, `0,1` is one tenth.
 *
 * Fetched: the elements ATI and Triton also publish, to make columns comparable rather
 * than to make the table long.
 */
const FM = (slug) => ({
  url: `https://www.faunamarin.de/wissensdatenbank/${slug}/`,
  retrieved: '2026-08-02',
  readDirectly: true,
});

const FAUNAMARIN_CLAIMS = [
  { symbol: 'Ca', kind: 'recommended-range', min: 420, max: 440, unit: 'mg/l', source: FM('calcium'), quote: 'Richtwert: 420 mg/l–440 mg/l' },
  { symbol: 'Mg', kind: 'recommended-range', min: 1200, max: 1350, unit: 'mg/l', source: FM('magnesium'), quote: 'Richtwert: 1.200–1.350 mg/l' },
  { symbol: 'K', kind: 'recommended-range', min: 380, max: 420, unit: 'mg/l', source: FM('kalium'), quote: 'Richtwert: 380-420 mg/Liter' },
  { symbol: 'Sr', kind: 'setpoint', value: 8, unit: 'mg/l', source: FM('strontium'), quote: 'Richtwert: 8 mg/l' },
  { symbol: 'B', kind: 'recommended-range', min: 4, max: 5, unit: 'mg/l', source: FM('bor'), quote: 'Richtwert: 4 – 5 mg/l' },
  { symbol: 'Br', kind: 'recommended-range', min: 60, max: 70, unit: 'mg/l', source: FM('brom'), quote: 'Richtwert: 60–70 mg/l' },
  { symbol: 'F', kind: 'recommended-range', min: 1.2, max: 1.5, unit: 'mg/l', source: FM('fluorfluorid'), quote: 'Richtwert: 1,2–1,5 mg/l' },
  { symbol: 'Cl', kind: 'setpoint', value: 19500, unit: 'mg/l', source: FM('chlorid'), quote: 'Richtwert: 19.500 mg/l' },
  { symbol: 'Na', kind: 'setpoint', value: 10700, unit: 'mg/l', source: FM('natrium'), quote: 'Richtwert: 10.700 mg/l' },
  { symbol: 'I', kind: 'recommended-range', min: 60, max: 80, unit: 'µg/l', source: FM('iodgesamtjod'), quote: 'Richtwert: 60-80 µg/l', labelledAs: 'Iod/Gesamtjod' },
  { symbol: 'Mo', kind: 'recommended-range', min: 10, max: 12, unit: 'µg/l', source: FM('molybdaen'), quote: 'Richtwert: 10–12 µg/l' },
  { symbol: 'Li', kind: 'recommended-range', min: 180, max: 350, unit: 'µg/l', source: FM('lithium'), quote: 'Richtwert: 180–350 µg/l' },
  { symbol: 'Fe', kind: 'recommended-range', min: 0.1, max: 0.2, unit: 'µg/l', source: FM('eisen'), quote: 'Richtwert: 0,1–0,2 µg/l' },
  {
    symbol: 'KH', kind: 'recommended-range', min: 6.5, max: 7.5, unit: 'dKH',
    source: FM('alkalinitaet-karbonathaerte'),
    quote: 'Richtwert: Steinkorallenbecken 6,5° – 7,5° dKH',
    note: 'stated for stony-coral tanks specifically, not for reef tanks in general',
  },
];

/**
 * A laboratory stating, independently of this project, the rule the salinity
 * normalisation is built on. This is the best external justification the feature has.
 */
const EXTERNAL_STATEMENTS = [
  {
    id: 'faunamarin-salinity-conservative',
    lab: 'faunamarin',
    source: {
      url: 'https://www.faunamarin.de/wissensdatenbank/',
      retrieved: '2026-08-02',
      readDirectly: true,
    },
    quote:
      'Alle Wasserwerte, die als Referenzwerte in Tests oder in der Literatur benannt werden, basieren auf ' +
      'der Annahme eines bestimmten Salzgehalts. Als Basis dient der im Meerwasser übliche Mittelwert von ' +
      '35 psu. [...] Je geringer der Salzgehalt des Wassers, umso geringer die Konzentration aller darin ' +
      'gelösten Makroelemente. Bei Spurenelementen spielt der Salzgehalt eine untergeordnete Rolle, weil ' +
      'ihre Konzentration auch in Meerwasser geringerer Salzdichte für physiologische Prozesse ausreicht.',
    translation:
      'Every reference value quoted in tests or in the literature assumes a particular salinity; the basis ' +
      'is the usual seawater average of 35 psu. The lower the salinity, the lower the concentration of ' +
      'every dissolved macroelement. For trace elements salinity plays a subordinate role, because their ' +
      'concentration is sufficient for physiological processes even in seawater of lower salt density.',
    supports:
      'CONSERVATIVE_ELEMENTS in src/lib/analysis.ts — macroelements scale with salinity and may be ' +
      'normalised to 35 PSU; trace elements do not and are left alone. Also confirms 35 PSU as the ' +
      'salinity reference values are stated at.',
  },
];

const TRITON_CLAIMS = [
  { symbol: 'Ca', kind: 'recommended-range', min: 420, max: 480, unit: 'ppm', source: TRITON_FAQ,
    quote: 'Recommended ranges: Ca: 420–480 ppm, Alk: 7.0–9.0 dKH, Mg: 1,320–1,370 ppm.' },
  { symbol: 'KH', kind: 'recommended-range', min: 7.0, max: 9.0, unit: 'dKH', source: TRITON_FAQ,
    quote: 'Recommended ranges: Ca: 420–480 ppm, Alk: 7.0–9.0 dKH, Mg: 1,320–1,370 ppm.' },
  { symbol: 'Mg', kind: 'recommended-range', min: 1320, max: 1370, unit: 'ppm', source: TRITON_FAQ,
    quote: 'Recommended ranges: Ca: 420–480 ppm, Alk: 7.0–9.0 dKH, Mg: 1,320–1,370 ppm.' },
  { symbol: 'KH', kind: 'setpoint', value: 7.5, unit: 'dKH', approximate: true, source: TRITON_FAQ,
    quote: 'The TRITON Method targets 7-8 dKH for optimal coral growth and calcification.',
    note: 'stated as a 7-8 dKH target; recorded as its midpoint, flagged approximate' },
  { symbol: 'KH', kind: 'stated-natural-seawater', value: 6.7, unit: 'dKH', approximate: true, source: TRITON_FAQ,
    quote: 'Natural seawater alkalinity is around 6.7 dKH.' },

  { symbol: 'Ca', kind: 'stated-natural-seawater', min: 420, max: 440, unit: 'mg/L', approximate: true, source: TRITON_SUPP,
    quote: 'Natural seawater concentration: approximately 420-440 mg/L.' },
  { symbol: 'Mg', kind: 'stated-natural-seawater', min: 1320, max: 1370, unit: 'mg/L', approximate: true, source: TRITON_SUPP,
    quote: 'Natural seawater concentration: approximately 1,320-1,370 mg/L.' },
  { symbol: 'K', kind: 'stated-natural-seawater', value: 400, unit: 'mg/L', approximate: true, source: TRITON_SUPP,
    quote: 'Natural seawater concentration: approximately 400 mg/L.' },
  { symbol: 'Sr', kind: 'stated-natural-seawater', value: 8, unit: 'mg/L', approximate: true, source: TRITON_SUPP,
    quote: 'Natural seawater concentration: approximately 8 mg/L.' },
  { symbol: 'B', kind: 'stated-natural-seawater', value: 4.5, unit: 'mg/L', approximate: true, source: TRITON_SUPP,
    quote: 'Natural seawater concentration: approximately 4.5 mg/L.' },
  { symbol: 'Br', kind: 'stated-natural-seawater', value: 62, unit: 'mg/L', approximate: true, source: TRITON_SUPP,
    quote: 'Natural seawater concentration: approximately 62 mg/L.' },
  { symbol: 'F', kind: 'stated-natural-seawater', value: 1.3, unit: 'mg/L', approximate: true, source: TRITON_SUPP,
    quote: 'Natural seawater concentration: approximately 1.3 mg/L.' },
  { symbol: 'I', kind: 'stated-natural-seawater', value: 60, unit: 'µg/L', approximate: true, source: TRITON_SUPP,
    quote: 'Natural seawater concentration: approximately 60 µg/L' },
  { symbol: 'Mo', kind: 'stated-natural-seawater', value: 12, unit: 'µg/L', approximate: true, source: TRITON_SUPP,
    quote: 'Natural seawater concentration: approximately 12 µg/L.' },
  { symbol: 'Li', kind: 'stated-natural-seawater', value: 200, unit: 'µg/L', approximate: true, source: TRITON_SUPP,
    quote: 'Natural seawater concentration: approximately 200 µg/L.' },

  { symbol: 'Fe', kind: 'ceiling', value: 1, unit: 'µg/L', source: TRITON_SUPP,
    quote: 'Readings should remain below 1 µg/L — anything above means levels are already too high',
    note: 'a one-sided limit, not a target; Triton publishes no natural-seawater value for iron' },

  {
    symbol: 'S',
    kind: 'stated-natural-seawater',
    value: 900,
    unit: 'mg/L',
    approximate: true,
    source: TRITON_SUPP,
    quote: 'Sulphate is a macro element ... Natural seawater concentration: approximately 900 mg/L.',
    labelledAs: 'Sulphate',
    canonicalSpecies: 'S',
    speciesInferred: true,
    speciesNote:
      'Triton calls this parameter "Sulphate" throughout, including its dosing line ("raises sulphate by ' +
      'approximately 22.6 mg/L"). But 900 mg/L is the elemental sulphur figure: natural seawater holds ' +
      'about 905 mg/L as S and about 2712 mg/L as SO4(2-). The value is recorded against S, and this note ' +
      'records that the mapping was inferred rather than stated. If Triton means sulphate, the figure is ' +
      'wrong by a factor of three; if it means sulphur, the label is loose. Do not resolve this silently.',
  },
];

/**
 * ATI publishes four band edges per parameter. On parameters with a real setpoint they
 * are absolute values in the parameter's own unit (Ca: 360 / 395 / 465 / 500 around 421).
 * On pollutants whose setpoint is 0 the low edges are negative placeholders — those are
 * dropped rather than published, since a negative concentration is not a threshold.
 */
function usableThreshold(value) {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : null;
}

const atiByElement = {};
const atiDropped = [];
for (const entry of atiCapture.collected) {
  const symbol = ATI_SYMBOL_TO_CANONICAL[entry.symbol] ?? entry.symbol;
  const veryLow = usableThreshold(entry.lowPercent2);
  const low = usableThreshold(entry.lowPercent1);
  if (entry.lowPercent2 != null && veryLow === null) atiDropped.push(`${symbol}.veryLow`);
  if (entry.lowPercent1 != null && low === null) atiDropped.push(`${symbol}.low`);

  atiByElement[symbol] = {
    unit: entry.unit,
    group: entry.group,
    setpoint: entry.setpoint,
    veryLow,
    low,
    high: usableThreshold(entry.highPercent1),
    veryHigh: usableThreshold(entry.highPercent2),
    detectionLimit: entry.detectionLimitSample ?? null,
  };
}

// ---------------------------------------------------------------------------
// Output
// ---------------------------------------------------------------------------

const crossCheck = deriveDensityFromAti(rawMgPerKg, atiByElement);
const DENSITY_KG_PER_L = DENSITY_KG_PER_LITRE;
const crossCheckDriftPercent = Number(
  (((DENSITY_KG_PER_L - crossCheck.mean) / DENSITY_KG_PER_L) * 100).toFixed(3)
);

const nswByElement = {};
for (const [symbol, spec] of Object.entries(ELEMENT_FROM_SOLUTES)) {
  const solutes = spec.fromSolutes.map(([solute]) => solute);
  nswByElement[symbol] = {
    valueMgPerKg: rawMgPerKg[symbol],
    valueMgPerLitre: Number((rawMgPerKg[symbol] * DENSITY_KG_PER_L).toPrecision(6)),
    unit: 'mg/kg',
    source: 'millero2008-teos10',
    measuredAs: solutes,
    derivation:
      `sum of mole fractions of ${solutes.join(' + ')} × ` +
      `${spec.atomicWeight ? `atomic weight ${spec.atomicWeight} g/mol` : 'the solute molar mass'} ÷ ` +
      `sea salt molar mass ${REFERENCE_SALINITY_MOLAR_MASS_G_PER_MOL} g/mol × ` +
      `Standard Ocean Reference Salinity ${STANDARD_OCEAN_REFERENCE_SALINITY_G_PER_KG} g/kg`,
  };
}

const nsw = {
  _meta: {
    generated: RETRIEVED,
    salinityPsu: 35,
    unit: 'mg/kg of seawater; valueMgPerLitre is that value × density',
    coverage:
      'Major elements only. The Reference Composition defines the solutes that make up sea salt; ' +
      'it says nothing about trace elements. Those are listed under `unsourced` and must stay out of ' +
      'any deviation scale until a citable source is found for each.',
  },
  density: {
    kgPerLitre: DENSITY_KG_PER_L,
    provenance: 'computed',
    computedWith: 'TEOS-10 equation of state, GSW Oceanographic Toolbox (Python gsw 3.6.23)',
    call: `gsw.rho_t_exact(SA = ${STANDARD_OCEAN_REFERENCE_SALINITY_G_PER_KG} g/kg, t = ${DENSITY_TEMPERATURE_C} degC, p = ${DENSITY_PRESSURE_DBAR} dbar) = 1023.3436 kg/m3`,
    referenceSalinityPsu: 35,
    referenceSalinityGPerKg: STANDARD_OCEAN_REFERENCE_SALINITY_G_PER_KG,
    referenceTemperatureC: DENSITY_TEMPERATURE_C,
    referencePressureDbar: DENSITY_PRESSURE_DBAR,
    /** Beyond this difference from 35 PSU, warn: the factor no longer applies cleanly. */
    salinityToleragePsu: 2,
    why:
      'The Reference Composition is defined per kilogram; every laboratory reports per litre. ' +
      'Without this factor the deviation scale carries a systematic 2.3% bias on every major element.',
    whyThisTemperature:
      `A decision, not a detail: between 20 and ${DENSITY_TEMPERATURE_C} degC the density of standard ` +
      'seawater moves 0.139%, larger than the differences this file is used to measure. ' +
      `${DENSITY_TEMPERATURE_C} degC is chosen because the Reference Composition itself is defined at ` +
      `${DENSITY_TEMPERATURE_C} degC and 101325 Pa (TEOS-10 Table D.3), so composition and density are ` +
      'stated at one and the same condition.',
    uncertaintyPercent: DENSITY_UNCERTAINTY_PERCENT,
    uncertaintyReason:
      'No laboratory states the temperature at which it reports mg/L — not ATI, not any of the other ' +
      'five. Every per-litre value in this file inherits roughly this much from that alone.',
    verification:
      'The same GSW run reproduced all four worked examples published at ' +
      'https://www.teos-10.org/pubs/gsw/html/gsw_rho_t_exact.html to twelve significant figures ' +
      '(1021.840173185531 at SA 34.7118 / 28.7856 degC / 10 dbar, and three others).',
    crossCheckAgainstAti: {
      note:
        'A watchdog, not a source. ATI setpoints (per litre) divided by the Reference Composition ' +
        '(per kilogram) are two independent published datasets describing the same water, so their ratio ' +
        'should land on the density above. Using it AS the density would be circular.',
      basis: DENSITY_BASIS,
      value: Number(crossCheck.mean.toFixed(5)),
      driftPercent: crossCheckDriftPercent,
      tolerancePercent: CONSISTENCY_TOLERANCE_PERCENT,
      withinTolerance: Math.abs(crossCheckDriftPercent) < CONSISTENCY_TOLERANCE_PERCENT,
    },
  },
  sources: {
    'millero2008-teos10': {
      citation:
        'IOC, SCOR and IAPSO (2010), The international thermodynamic equation of seawater – 2010: ' +
        'Calculation and use of thermodynamic properties. Intergovernmental Oceanographic Commission, ' +
        'Manuals and Guides No. 56, UNESCO. Table D.3, which reproduces Table 4 of Millero, F. J., ' +
        'Feistel, R., Wright, D. G. and McDougall, T. J. (2008), "The composition of Standard Seawater ' +
        'and the definition of the Reference-Composition Salinity Scale", Deep-Sea Research I, 55, 50–72.',
      url: 'https://www.teos-10.org/pubs/TEOS-10_Manual.pdf',
      retrieved: RETRIEVED,
      table: 'Table D.3 (p. 144) and Table D.4 (p. 145)',
      note: 'Values are for Reference-Composition seawater at 25 °C and 101325 Pa, Reference Salinity 35.16504 g/kg = 35 PSU.',
    },
  },
  referenceComposition: REFERENCE_COMPOSITION,
  byElement: nswByElement,
  unsourced: [],

  /**
   * Statements about a concentration that are real and citable but not precise enough to
   * be a reference value. They are kept apart from `byElement` on purpose: putting an
   * order-of-magnitude remark in the same shape as a value derived from the Reference
   * Composition would misrepresent what is known.
   *
   * Nothing here may enter the deviation scale.
   */
  orderOfMagnitude: {
    Fe: {
      statement: 'on the order of 1 nmol/kg in the deep sea',
      approximateUgPerLitre: 0.057,
      conversion:
        '1 nmol/kg x 55.845 g/mol = 55.8 ng/kg = 0.0558 ug/kg; x 1.0233 kg/L = 0.057 ug/L',
      quote:
        'allowing the dissolved iron in the deep sea to exist at concentrations on the order of a ' +
        'nmol kg-1 (Johnson et al., 1997)',
      source: {
        citation:
          'Bruland, K. W. and Lohan, M. C. (2003), "Controls of Trace Metals in Seawater", ' +
          'Treatise on Geochemistry vol. 6, chapter 6.02.',
        url: 'https://www.whoi.edu/cms/files/6.02_32043.pdf',
        retrieved: '2026-08-02',
        readDirectly: true,
      },
      limits:
        'This is open-ocean deep water. It is not a statement about coastal water, about water that has ' +
        'been collected, filtered, stored and bottled, or about an aquarium. The same chapter records ' +
        '2-38 nmol/kg over African shelf sediments, three orders of magnitude higher, from benthic ' +
        'processes alone. Do not use this figure to judge any measurement without establishing that the ' +
        'sample is comparable.',
      whyItIsHere:
        'Two ATI reports on bottled natural seawater read 19.79 and 18.79 ug/L of iron, which is far above ' +
        'this figure. That comparison is recorded as an open question, not as a finding: nothing here ' +
        'establishes that bottled seawater should match deep open ocean, and no conclusion is drawn.',
      openQuestions: [
        {
          question:
            'ATI publishes an iron setpoint of 0.5 ug/L. That is about 9x the 0.057 ug/L above. Fauna ' +
            'Marin publishes 0.1-0.2 ug/L, which brackets it within a factor of 4. Triton caps at 1 ug/L.',
          whyItIsNotAConclusion:
            'The same reservations apply as to the figure itself: deep open ocean is not aquarium water, ' +
            'not coastal water, and not bottled water, and the same chapter records 2-38 nmol/kg over ' +
            'shelf sediments. A reef aquarium is also not expected to hold open-ocean trace metal levels ' +
            'in the first place. The ratio is recorded because it is arithmetic on two published numbers, ' +
            'not because it means anything yet.',
        },
      ],
    },
  },
};

const labRanges = {
  _meta: {
    generated: RETRIEVED,
    shape:
      'byElement[symbol][labId] so an element-by-element comparison across labs is a direct read. ' +
      '`labs` carries the provenance of each lab block.',
    rule: 'A lab with no published, retrievable thresholds is absent from this file. Nothing is inferred.',
  },
  labs: {
    ati: {
      name: 'ATI Aquaristik',
      url: 'https://lab.atiaquaristik.com/publicAnalysis/<id>',
      retrieved: '2026-07-31',
      via: 'fixtures/real/ati-web/ — element definitions embedded in ATI\'s own public analysis pages, linked from https://atinorthamerica.com/water-care/labs/',
      salinityBasis:
        'ATI states in its own reports that setpoints scale with salinity ("Deshalb ändern sich auch die Idealwerte mit der Salinität"). ' +
        'The values here are the unscaled base setpoints, ref_value, taken straight from ATI\'s element definitions. ' +
        'ATI\'s own salinity setpoint is exactly 35 PSU. On the two 2018 captures ref_norm_value / ref_value reproduces ' +
        'measured salinity ÷ 35.0000 to six digits; on the 2024+ captures the ratio varies by element (5 to 9 distinct ' +
        'values per analysis), so ATI\'s current normalisation is not a single salinity factor. No value here is rescaled.',
      bandSemantics:
        'setpoint is ATI\'s ideal value; low/veryLow and high/veryHigh are the band edges in the parameter\'s own unit. ' +
        'Negative low edges published on near-zero pollutants are dropped, not converted.',
      droppedThresholds: [...new Set(atiDropped)].sort(),
      elementCount: Object.keys(atiByElement).length,
    },
  },
  byElement: {},
  absentLabs: {
    triton: 'No published per-element reference range found. Results are delivered through a web portal only.',
    faunamarin:
      'The one real report carries a Referenzbereich column, but its PDF text extraction interleaves columns, ' +
      'so pairing a range to its element is not reliable. Needs coordinate-based extraction first.',
    oceamo:
      'No Oceamo reference-range claims have been extracted into `byElement` yet. This is separate from ' +
      'the 2023 accuracy/precision document already loaded under `precisionData` (49 parameters, 145 ' +
      'discrete observations). The public glossary pages read directly cover cobalt and selenium only.',
    icpanalysis:
      'Out of business since July 2024. Its own homepage carried the announcement: "ICP Analysis is ' +
      'closing down. We will be running testing until July 10th." — icp-analysis.com as archived on ' +
      '2024-06-19, https://web.archive.org/web/20240619060557/https://icp-analysis.com/ , read 2026-08-02. ' +
      'The Internet Archive record matches: last HTTP 200 on 2024-06-19, 404 by 2024-09-18, 403 and then ' +
      '301 since. The domain no longer resolves to a site. No reference-value source is loaded here.',
    reeflabs:
      'Publishes no public table. Its own guide states the recommended ranges and detection limits live ' +
      'inside each element tab of a customer results dashboard.',
  },
};

for (const [symbol, range] of Object.entries(atiByElement)) {
  labRanges.byElement[symbol] = { ati: range };
}

/**
 * Every published claim, one entry per statement rather than one per lab-element pair.
 *
 * A laboratory can publish more than one figure for the same element without contradicting
 * itself — a recommended range for a tank and a stated natural-seawater concentration are
 * different quantities. So nothing is chosen between: all of them are kept, each with its
 * kind, its unit as published, its URL, its retrieval date and the sentence it came from.
 */
labRanges.claims = { _kinds: CLAIM_KINDS, byElement: {} };

function addClaim(claim) {
  const bucket = (labRanges.claims.byElement[claim.symbol] ??= []);
  bucket.push(claim);
}

for (const [symbol, range] of Object.entries(atiByElement)) {
  if (typeof range.setpoint !== 'number') continue;
  addClaim({
    symbol,
    lab: 'ati',
    kind: range.low != null || range.high != null ? 'setpoint-with-bands' : 'setpoint',
    value: range.setpoint,
    ...(range.low != null ? { min: range.low } : {}),
    ...(range.high != null ? { max: range.high } : {}),
    unit: range.unit,
    source: {
      url: 'https://lab.atiaquaristik.com/publicAnalysis/<id>',
      retrieved: '2026-07-31',
      readDirectly: true,
    },
    quote: 'element definition embedded in ATI public analysis pages; see fixtures/real/ati-web/',
  });
}

for (const claim of TRITON_CLAIMS) addClaim({ ...claim, lab: 'triton' });
for (const claim of FAUNAMARIN_CLAIMS) addClaim({ ...claim, lab: 'faunamarin' });

labRanges.externalStatements = EXTERNAL_STATEMENTS;

/**
 * Caveats that must survive into anything published from this data. They are stored here,
 * not written into the article by hand, so they cannot be quietly dropped when the numbers
 * are lifted out.
 */
labRanges.publicationCaveats = [
  {
    subject: 'The sample set is not aquariums',
    caveat:
      'Both fixtures used for the worked measurements are bottles of commercial natural seawater sold by ' +
      'ATI, not water from anyone\'s tank. Nothing here shows how three laboratories would judge a real ' +
      'reef aquarium, and no claim about aquariums can rest on it. It cuts both ways: it weakens any ' +
      'generalisation, and it sharpens the one case below, because a bottle of natural seawater is the ' +
      'least controversial sample there is.',
  },
  {
    subject: 'Triton sulphur',
    caveat:
      'Triton labels the parameter "Sulphate" but publishes 900 mg/L, which is the elemental sulphur ' +
      'figure — seawater holds ~905 mg/L as S and ~2712 mg/L as SO4(2-). The mapping to S was inferred, ' +
      'not stated. Treat it as ambiguous and never present it as directly comparable with another ' +
      'laboratory sulphur figure.',
  },
  {
    subject: 'Triton iron',
    caveat:
      'Triton publishes "below 1 µg/L", an upper limit, not a target. It appears in the spread table ' +
      'because it is the only iron figure Triton gives, and it is marked as a ceiling wherever it is ' +
      'used. Do not compare it against a setpoint without saying which is which.',
  },
  {
    subject: 'Fauna Marin carbonate hardness',
    caveat:
      'Fauna Marin\'s 6.5-7.5 dKH is stated for stony-coral tanks (Steinkorallenbecken), not for reef ' +
      'tanks in general. ATI and Triton state theirs without that restriction, so the three are not ' +
      'quite addressing the same aquarium.',
  },
  {
    subject: 'Bromine',
    caveat:
      'Reference Composition 68.9 mg/L, ATI 67 with a 54-80 band, Triton ~62 as a seawater statement, ' +
      'Fauna Marin 60-70. The three central figures sit at or below the reference, but Fauna Marin\'s ' +
      'range overlaps it from above — a lean, not a convergence. ICP calibration on bromine, a deliberate ' +
      'target, and a different reference basis remain indistinguishable on this data.',
  },
];

/**
 * What each laboratory makes public, what it keeps behind a login, and what it does not
 * publish at all. A lab keeping its ranges inside a customer dashboard is a fact about
 * the market, not an absence of data.
 */
/**
 * What each laboratory says about the dispersion of its own measurements.
 *
 * Read directly 2026-08-02. This is NOT the detection limit, which several of them do
 * publish: a detection limit says what is measurable, not how far two runs of the same
 * sample would differ.
 *
 * This register describes what the project has loaded, not every document that may exist.
 * ATI, Triton and Fauna Marin have no numerical precision series loaded here. Oceamo's
 * 2023 document supplies 145 discrete control-sample/CRM observations, but they remain
 * Oceamo-specific and are never transferred to another laboratory.
 */
labRanges.measurementUncertainty = {
  /**
   * How the noise threshold is chosen, in order of preference.
   *
   * A number is available only for the same laboratory and method, at an exact published
   * concentration. Missing evidence remains missing; there is no fallback threshold.
   */
  noiseThreshold: {
    preferenceOrder: [
      'a published dispersion from the same laboratory and method, at the exact published concentration',
      'otherwise no threshold',
    ],
    perElementAvailable: [],
    perElementUsedInComparison: [],
    inUse: false,
    _why:
      'The worked measurements come from ATI. Oceamo\'s control-sample series is neither ATI precision nor ' +
      'a transferable instrument constant, so it cannot produce a cross-laboratory resolution verdict.',
  },
  /**
   * Context only. **Borrowed from another domain** — it is not a laboratory's figure,
   * not a seawater figure, and not this technique on this matrix. It is retained to
   * document a superseded approach and is never applied to a report or comparison.
   *
   * Three things must travel with it:
   *
   *   - it is an acceptance criterion for an instrument checking itself against a clean
   *     single-element check solution, not the precision of a real sample;
   *   - the matrix differs. Method 200.7 was validated on reagent water, drinking water,
   *     surface water and industrial effluents, not seawater or a 35 g/L salt matrix;
   *   - it therefore cannot supply a threshold, floor or verdict for a reef-laboratory
   *     report.
   */
  literatureRepeatability: {
    role: 'context-only',
    borrowed: true,
    borrowedFrom: 'regulatory water analysis (drinking water, surface water, industrial effluent)',
    supersededBy: 'the rule that missing same-laboratory precision remains missing',
    _demoted:
      'This once supplied a borrowed noise floor. It is now retained as research context only and supplies ' +
      'no threshold anywhere in the application or generated comparison.',
    rsdPercent: 3,
    quote:
      'must verify that the instrument is within +/-5% of calibration with a relative standard deviation ' +
      '<3% from replicate integrations >=4',
    source: {
      citation:
        'US EPA (1994), Method 200.7 Revision 4.4: Determination of Metals and Trace Elements in Water ' +
        'and Wastes by Inductively Coupled Plasma-Atomic Emission Spectrometry, section 9.3 ' +
        '(instrument performance check).',
      url: 'https://www.epa.gov/sites/default/files/2015-08/documents/method_200-7_rev_4-4_1994.pdf',
      retrieved: '2026-08-02',
      readDirectly: true,
    },
    appliesTo: 'ICP-OES instrument control on a check solution',
    doesNotApplyTo:
      'seawater or brine matrix; the method study behind it used reagent water, drinking water, surface ' +
      'water and industrial effluents',
    notFromTheLabs: true,
  },
  _finding:
    'Among the four laboratories examined, this project has loaded a numerical control-sample precision ' +
    'series only for Oceamo: 145 discrete levels across 49 parameters. ATI, Triton and Fauna Marin have no ' +
    'numerical precision series loaded here. This describes the evidence collected by the project, not a ' +
    'claim that no other document exists.',
  _correction:
    'An earlier version of this file stated that NO laboratory publishes an uncertainty. That was wrong. ' +
    'It was true of the three examined at the time; Oceamo, which had been deferred, publishes more than ' +
    'any of them. Corrected 2026-08-02 after a forum member said Oceamo publishes more reference data ' +
    'than the others, and direct reading confirmed it.',
  _notDetectionLimits:
    'Detection limits are a different quantity and ATI does publish them. A detection limit bounds what ' +
    'can be seen at all; it says nothing about the spread of repeated measurements of the same sample.',
  byLab: {
    ati: {
      publishesNumber: false,
      iso17025: 'not claimed',
      quotes: ['Highest precision down to the ultra-track range', 'Precision in the light of the plasma flame'],
      source: { url: 'https://atiaquaristik.com/en/icp-oes-service/', retrieved: '2026-08-02', readDirectly: true },
      note: 'Marketing language only. ATI does publish per-element detection limits, which is a different thing.',
    },
    triton: {
      publishesNumber: false,
      iso17025: 'not claimed',
      quotes: [
        'ICP-OES water testing that measures 41+ parameters at parts-per-billion precision',
        'ICP-OES measures 45 water parameters at parts-per-billion precision',
      ],
      source: { url: 'https://www.triton.de/en/faq', retrieved: '2026-08-02', readDirectly: true },
      note: '"Parts-per-billion precision" describes resolution, not dispersion, and carries no figure.',
    },
    faunamarin: {
      publishesNumber: false,
      iso17025: 'explicitly not following accredited standard methods',
      // Kept deliberately short: this is copyrighted text on a commercial site. A few
      // words carry the point; everything else is paraphrase.
      quotes: [
        'nicht auf vorgeschriebene Standardverfahren nach DIN',
        'nie dagewesene Reproduktionsgenauigkeit',
      ],
      quoteTranslation: [
        'not the prescribed DIN standard procedures',
        'unprecedented reproducibility',
      ],
      paraphrase:
        'Fauna Marin describes working to Good Laboratory Practice, taking part in inter-laboratory ' +
        'proficiency tests with recognised institutes and public aquariums, and validating against ' +
        'certified reference materials and natural seawater. It then states that, unlike accredited ' +
        'drinking-water laboratories, it does not use "nicht auf vorgeschriebene Standardverfahren nach ' +
        'DIN" — the prescribed DIN standard procedures — having developed its own calibration and ' +
        'validation methods, which it credits with "nie dagewesene Reproduktionsgenauigkeit", ' +
        'unprecedented reproducibility. No figure is attached to that claim.',
      source: { url: 'https://www.faunamarin.de/labor/', retrieved: '2026-08-02', readDirectly: true },
      note:
        'The most detailed quality statement of the three, and the only one to state its relationship to ' +
        'accreditation. Still no figure.',
    },
    oceamo: {
      publishesNumber: true,
      iso17025: 'not claimed in the reviewed sources',
      quotes: [
        'Mean accuracy @ 1 ppb: 95.61(±3.69)% (9 Measurements split over 3 days)',
        'Mean accuracy @ 0.074 ppb: 94.97(±9.35)% (18 Measurements on 18 consecutive days, CRM data)',
      ],
      source: {
        url: 'https://en.oceamo.com/post/wasserwerte/cobalt/',
        retrieved: '2026-08-02',
        readDirectly: true,
      },
      paraphrase:
        'Oceamo is the only one of the four for which this project has loaded numerical precision data. ' +
        'Each built-out public parameter page carries a ' +
        '"Measurement quality in the Oceamo laboratory" block giving mean accuracy and its spread at 1, 5 ' +
        'and 10 ppb from nine measurements over three days, plus a certified-reference-material figure at ' +
        'the very low end — for cobalt, 94.97 (±9.35)% at 0.074 ppb over 18 consecutive days. It also ' +
        'states a detection limit for each method separately, and reports how long the analyte stays ' +
        'stable in a stored sample. The selenium page follows the same pattern, so this is a template ' +
        'rather than a one-off.',
      whatExactly:
        'Accuracy and precision on control samples and certified reference material — outside the customer ' +
        'report. It is a typical precision for the method, not an error bar on a given result.',
      caveat:
        'The public glossary still has dedicated pages only for cobalt and selenium. Separately, the 2023 ' +
        'accuracy/precision document loaded by this project covers 49 parameters and 145 discrete levels. ' +
        'Neither source provides a per-result uncertainty, and neither may be transferred to another lab.',
    },
  },
};

/**
 * Which analytical method produces each parameter.
 *
 * A commercial "ICP test" is a composite: an ICP instrument for the elements, a titration
 * for alkalinity, a conductivity probe for salinity, a photometer for phosphate, an ion
 * chromatograph for the anions. A dispersion figure is a property of a **method**, so
 * comparing a titrated alkalinity band against an ICP repeatability figure is a category
 * error, not an approximation.
 *
 * Emitted to its own file because two consumers need it and they must not drift: the
 * canonical registry in TypeScript, and the article generator in plain JS.
 *
 * **Default is `unknown`, and it stays `unknown` without a source.** Of the six
 * laboratories, exactly one documents which instrument produces which parameter. The rest
 * sell "ICP" as a product name and say nothing per parameter. A family that looks obvious
 * is still a guess.
 */
{
  // Read from the raw page 2026-08-05. The page prints these lists under its own headings.
  // Ca, Mg and K appear under BOTH ICP-MS and IC — that is the page's wording, not a
  // transcription slip, and it is why those three end up unknown.
  const OCEAMO = {
    lab: 'oceamo',
    url: 'https://en.oceamo.com/product-page/oceamo-icp-ms-meerwasseranalyse/',
    retrieved: '2026-08-05',
  };
  const icpMs = [
    'Mg', 'Ca', 'K', 'B', 'Sr', 'Li', 'Si', 'I', 'Ba', 'Mo', 'Ni', 'Mn', 'Cr', 'Co', 'Fe',
    'Cu', 'V', 'Zn', 'Sn', 'P', 'Al', 'Sb', 'Pb', 'Cd', 'Ti', 'Hg', 'As', 'Rb', 'La', 'W',
    'Nd', 'Te', 'Ga',
  ];
  const ic = ['Na', 'K', 'Mg', 'Ca', 'NO3', 'F', 'S', 'NO2', 'Br', 'Cl'];
  const both = icpMs.filter((symbol) => ic.includes(symbol));

  const families = {};
  const assign = (symbol, family, quote, conflict) => {
    families[symbol] = { family, ...OCEAMO, quote, ...(conflict ? { conflict } : {}) };
  };

  for (const symbol of icpMs) {
    if (!both.includes(symbol)) assign(symbol, 'icp', 'listed under "ICP-MS:" in Oceamo\'s method breakdown');
  }
  for (const symbol of ic) {
    if (!both.includes(symbol)) {
      assign(symbol, 'ion-chromatography', 'listed under "IC:" in Oceamo\'s method breakdown');
    }
  }
  for (const symbol of both) {
    assign(
      symbol,
      'unknown',
      'listed under both "ICP-MS:" and "IC:" in Oceamo\'s method breakdown',
      'The only laboratory that documents its methods files this parameter under two of them. Which one ' +
        'produces the reported number is not stated.'
    );
  }
  assign('KH', 'titration', 'Titrimetric: KH');
  assign('Sal', 'physical', 'Other methods: Conductivity (salinity), phosphate, SAK254');
  assign(
    'PO4',
    'colorimetric-or-other',
    'Procedures performed in addition to ICP-MS: ... photometric phosphate measurement.'
  );

  /**
   * The 2023 accuracy dataset states the method on every one of its 49 parameter pages.
   * It supersedes the product page wherever the two meet: same laboratory, later document,
   * and per-parameter where the page was a bulk list.
   *
   * This is what resolves Ca, Mg and K — the page filed them under both ICP-MS and IC, and
   * they are cation IC.
   */
  const precision2023 = JSON.parse(await readFile('src/lib/data/oceamo-precision-2023.json', 'utf8'));
  let resolved = 0;
  for (const parameter of precision2023.parameters) {
    const wasConflicted = families[parameter.symbol]?.conflict != null;
    families[parameter.symbol] = {
      family: parameter.family,
      lab: 'oceamo',
      url: precision2023._source.url,
      retrieved: precision2023._source.retrieved,
      readDirectly: true,
      quote: `Method: ${parameter.method}`,
      obtainedVia: precision2023._source.obtainedVia,
      ...(wasConflicted
        ? {
            supersedes:
              'The product page listed this parameter under both ICP-MS and IC. The 2023 dataset states ' +
              'one method on the parameter\'s own page, so the conflict is resolved rather than carried.',
          }
        : {}),
    };
    resolved += 1;
  }
  console.log(`  methods from the 2023 dataset: ${resolved} parameters (supersede the product page)`);
  // Selenium is absent from the product page's ICP-MS list; its own parameter page states
  // the method outright, so it is sourced from there instead.
  families.Se = {
    family: 'icp',
    lab: 'oceamo',
    url: 'https://en.oceamo.com/post/wasserwerte/selenium/',
    retrieved: '2026-08-05',
    quote: 'Method: ICP-MS',
  };

  await writeFile(
    'src/lib/data/measurement-families.json',
    JSON.stringify(
      {
        _generated: 'scripts/build-reference-data.mjs — do not edit by hand',
        _default: 'unknown. A parameter absent from `bySymbol` has no documented method.',
        _whyMostlyUnknown:
          'Only one of the six laboratories examined publishes a per-parameter method breakdown. ATI, ' +
          'Triton, Fauna Marin and Reef Labs advertise "ICP" as a product name and do not say what ' +
          'actually measured each line.',
        _perLabCaveat:
          'A family here reflects the evidence available, not a law of the parameter. Oceamo runs Cl, Br, ' +
          'F and sulphate on an ion chromatograph; a laboratory with only an ICP-OES would have to get ' +
          'them off the plasma. Where the evidence is single-lab, treat it as such.',
        bySymbol: families,
      },
      null,
      2
    ) + '\n'
  );
  console.log(
    `measurement-families.json: ${Object.keys(families).length} sourced, default unknown for the rest`
  );
}

/**
 * Published accuracy and dispersion figures, per element and per method.
 *
 * Deliberately a separate section from `claims`. A reference range and a precision figure
 * are different things and a laboratory can publish either without the other: ATI publishes
 * 50 ranges and no precision, Oceamo publishes precision for 2 elements whose ranges it
 * also publishes — and for 38 more it publishes neither.
 *
 * Every entry carries its method and its concentration level because **the figures are not
 * transferable between them**. A ±1.85% spread on nickel at 10 ppb by ICP-MS says nothing
 * about magnesium at 1300 mg/L by ICP-OES: different instrument, different ionisation,
 * different matrix load, six orders of magnitude apart.
 */
/**
 * Published accuracy and dispersion, per parameter, per method, per concentration.
 *
 * Generated from `src/lib/data/oceamo-precision-2023.json`, which is itself extracted from
 * Oceamo's 2023 control-sample and CRM dataset by `scripts/extract-oceamo-precision.mjs`.
 * Nothing here is typed by hand.
 *
 * Two quantities are kept apart on every entry and must stay apart:
 *
 *   - `accuracyPercent` — recovery against a known value. Distance from 100 is a
 *     **systematic bias**: the method reads consistently high or low.
 *   - `dispersionPercent` — the spread across repeated measurements. A **random** error.
 *
 * They fail differently. A recovery of 87% does not become visible by measuring twice; a
 * dispersion of ±8% does. Folding them into one "uncertainty" would hide both.
 */
{
  const oceamo2023 = JSON.parse(await readFile('src/lib/data/oceamo-precision-2023.json', 'utf8'));

  const entries = [];
  for (const parameter of oceamo2023.parameters) {
    for (const level of parameter.levels) {
      entries.push({
        lab: 'oceamo',
        element: parameter.symbol,
        elementName: parameter.name,
        method: parameter.method,
        family: parameter.family,
        levelValue: level.levelValue,
        levelUnit: level.levelUnit,
        accuracyPercent: level.accuracyPercent,
        dispersionPercent: level.dispersionPercent,
        dispersionType: 'unspecified',
        measurements: level.measurements,
        timeSpan: level.timeSpan,
        materialType: level.materialType,
        source: oceamo2023._source,
      });
    }
  }

  const symbols = [...new Set(entries.map((e) => e.element))];
  const majors = ['Ca', 'Mg', 'K', 'Na', 'Sr', 'Cl', 'Br', 'S', 'F', 'B', 'KH'];

  labRanges.precisionData = {
    _what:
      'Mean accuracy — recovery against a control sample or CRM of known concentration — and, separately, ' +
      'the spread across repeated measurements. Not an uncertainty attached to a customer result.',
    _notPerResult:
      'Typical-performance figures for the method. No laboratory here, Oceamo included, prints an error ' +
      'bar next to the number on a customer report. This is what the method does in general, not what ' +
      'happened to your sample.',
    /**
     * The reservation that governs how any of this may be used.
     *
     * The document writes "mean (±X)%" without saying whether X is a standard deviation, a
     * standard error, or a range. Those differ by a factor of two or three and by whether
     * n enters at all, so **no confidence interval can be derived** and none is. The
     * figures are shown only as the source's reported spread at each exact level. A
     * difference larger than one of them is not thereby significant.
     */
    _dispersionTypeUnresolved: {
      status: 'question put to the author, unanswered at time of writing',
      asked: '2026-08-05',
      candidates: ['standard deviation', 'standard error of the mean', 'range / half-range'],
      consequence: 'No confidence interval, no coverage factor, no "95%" anywhere.',
    },
    /**
     * Dispersion is a strong function of concentration, so a per-element constant is not a
     * thing that exists. A figure is applicable only at the concentration level the
     * source actually published.
     */
    _dispersionVariesWithLevel: {
      holds: true,
      rule:
        'Never take a per-element dispersion as a constant. Apply it only at an exact published level; ' +
        'between or outside published levels, leave the reading unassessed.',
      doNotExtrapolate:
        'No interpolation or nearest-level substitution is made. The source publishes discrete observations, ' +
        'not a model for the concentrations between them.',
    },
    _coverage: {
      parameters: symbols.length,
      levels: entries.length,
      elementsWithData: symbols,
      majorElementsCovered: majors.every((symbol) => symbols.includes(symbol)),
      majorsCovered: majors.filter((symbol) => symbols.includes(symbol)),
      majorsNotCovered: majors.filter((symbol) => !symbols.includes(symbol)),
      _majorsNote:
        'Ten of the eleven major parameters are covered, at their working concentrations and by the method ' +
        'that measures them. The exception is chloride, which does not appear in the document at all — ' +
        'the most abundant ion in seawater is the one parameter with no published dispersion. Bromide, ' +
        'fluoride and sulphate are all there, so this is not a gap in the anion run; chloride specifically ' +
        'is missing. `majorElementsCovered` stays false because of it, and false here means "one is ' +
        'missing", not "none are covered".',
      _whatChanged:
        'Until 2026-08-05 this was false and the comparison had no dispersion figure for any element it ' +
        'judged; the noise threshold was a borrowed EPA instrument-control criterion. Oceamo\'s 2023 ' +
        'dataset covers 49 parameters at their working concentrations, by the method that actually ' +
        'measures each one. The borrowed EPA figure is now context only. Missing or non-matching ' +
        'same-laboratory evidence produces no threshold.',
    },
    _source: oceamo2023._source,
    _sourceNotRedistributed:
      'The PDF is an attachment to a Reef2Reef post. reef2reef.com returns HTTP 403 to script clients, so ' +
      'it could not be fetched here; the file was supplied by the user, parsed once locally, and is NOT ' +
      'committed to this repository. Only the extracted figures and the post URL live here.',
    entries: entries.sort(
      (a, b) => a.element.localeCompare(b.element) || a.levelValue - b.levelValue
    ),
  };

  /**
   * Systematic bias, summarised. Kept separate from the noise threshold on purpose: a
   * threshold asks whether a difference is resolvable, a bias asks whether the number is
   * in the right place, and averaging cannot fix the second.
   */
  const worstBias = entries
    .map((e) => ({ ...e, off: Math.abs(e.accuracyPercent - 100) }))
    .sort((a, b) => b.off - a.off);
  labRanges.precisionData._systematicBias = {
    _what:
      'Mean recovery away from 100%. The method reads consistently high or low; repeating the measurement ' +
      'does not reveal it and averaging does not remove it.',
    _notInTheNoiseThreshold:
      'These never enter a noise threshold. Mixing a bias into a dispersion would double-count one and ' +
      'hide the other.',
    _levelDependent:
      'The bias is itself a function of concentration, and it can change sign. Lead reads 90% at 1-10 ppb ' +
      'and 115% on a CRM at 0.098 ppb — low at working levels, high near the detection limit. A ' +
      'single per-element bias figure would be wrong at one end.',
    worst: worstBias.slice(0, 8).map((e) => ({
      element: e.element,
      levelValue: e.levelValue,
      levelUnit: e.levelUnit,
      accuracyPercent: e.accuracyPercent,
      materialType: e.materialType,
    })),
  };

  console.log(
    `precisionData: ${symbols.length} parameters, ${entries.length} levels, ` +
      `majors covered: ${labRanges.precisionData._coverage.majorElementsCovered}`
  );
}

labRanges.precisionData.entries.sort(
  (a, b) => a.element.localeCompare(b.element) || (a.levelValue ?? -1) - (b.levelValue ?? -1)
);

labRanges.publicationStatus = {
  ati: {
    published: 'Full 50-parameter element table with setpoints, band edges and detection limits.',
    behindAuthentication: 'Individual customer results; the PDF export.',
    notPublished: 'Nothing material for reference values.',
    evidence: 'Element definitions are embedded in the public analysis pages ATI links from its own site.',
    source: 'https://atinorthamerica.com/water-care/labs/',
  },
  triton: {
    published: 'Recommended ranges for 3 parameters; stated natural-seawater concentrations for 11 elements; one ceiling.',
    behindAuthentication: 'The full 45-parameter table with its ranges, in the TRITON Lab dashboard.',
    notPublished: 'Per-element ranges for the 30-odd parameters outside the supplement line.',
    evidence: 'Its ICP page states 45 parameters are measured; only the supplement line and the FAQ carry figures.',
    source: 'https://www.triton.de/en/products/supplements',
  },
  faunamarin: {
    published: 'A "Richtwert" guide value per element, in a public knowledge base, one page per element.',
    behindAuthentication: 'Individual customer results at lab.faunamarin.de.',
    notPublished: 'The band edges its report charts draw around each guide value.',
    evidence: 'Public knowledge base, one page per element, each carrying a labelled Richtwert field.',
    source: 'https://www.faunamarin.de/wissensdatenbank/',
  },
  reeflabs: {
    published: 'Nothing numeric.',
    behindAuthentication: 'Recommended ranges and detection limits, inside each element tab of a customer results dashboard.',
    notPublished: 'Any public table.',
    evidence:
      'Their own guide: each element tab "can be expanded to show additional information about the ' +
      'importance of the element, the recommended ranges, and the detection limits".',
    source: 'https://www.reef-labs.com/post/how-to-read-the-results-of-your-icp-oes-water-test-from-the-icp-lab',
  },
  icpanalysis: {
    published: 'Nothing — the laboratory closed in July 2024.',
    behindAuthentication: 'Nothing. The service no longer exists.',
    notPublished: 'No reference-value source is loaded in this project.',
    evidence:
      'Its own homepage announced the closure: "ICP Analysis is closing down. We will be running testing ' +
      'until July 10th."',
    source: 'https://web.archive.org/web/20240619060557/https://icp-analysis.com/',
  },
  oceamo: {
    published:
      'The public glossary pages read directly for cobalt and selenium separate natural-seawater values, ' +
      'aquarium targets, detection limits, accuracy and precision. A separate 2023 document loaded by ' +
      'this project contains 145 discrete accuracy/dispersion observations across 49 parameters.',
    behindAuthentication: 'Individual customer results at oceamo-portal.com.',
    notPublished:
      'A per-result uncertainty. What Oceamo publishes is accuracy and precision on control samples and ' +
      'CRM — a typical precision for the method, stated outside the customer report, not an error bar ' +
      'attached to the number a customer receives. Most public glossary entries still have no dedicated ' +
      'page; the 2023 document is a different source.',
    evidence:
      'The cobalt and selenium pages carry a measurement-quality block; the 49-parameter 2023 document ' +
      'was supplied from the linked Reef2Reef thread and parsed locally.',
    source: 'https://www.reef2reef.com/threads/oceamo-icp-ms-seawater-accuracy-and-precision-data.1022616/',
  },
};

labRanges.labs.faunamarin = {
  name: 'Fauna Marin',
  retrieved: '2026-08-02',
  readDirectly: true,
  sources: ['https://www.faunamarin.de/wissensdatenbank/'],
  coverage:
    'Partial by choice. 14 parameters read — the ones ATI and Triton also publish, so the comparison has ' +
    'columns rather than rows. The knowledge base covers roughly 40.',
  note:
    'Values come from each page\'s labelled "Richtwert" field, a guide value for the aquarium. Fauna Marin ' +
    'states its references assume 35 PSU. No sulphur page was found at the expected slug.',
};
delete labRanges.absentLabs.faunamarin;

for (const bucket of Object.values(labRanges.claims.byElement)) {
  bucket.sort((a, b) => a.lab.localeCompare(b.lab) || a.kind.localeCompare(b.kind));
}

/**
 * Two claims of the SAME kind, from the same lab, for the same element, that do not agree.
 * Different kinds are not conflicts — that is the whole point of typing them.
 */
labRanges.internalConflicts = [];
for (const [symbol, bucket] of Object.entries(labRanges.claims.byElement)) {
  const seen = new Map();
  for (const claim of bucket) {
    const key = `${claim.lab}|${claim.kind}`;
    const shape = JSON.stringify([claim.value ?? null, claim.min ?? null, claim.max ?? null, claim.unit]);
    if (seen.has(key) && seen.get(key) !== shape) {
      labRanges.internalConflicts.push({ symbol, lab: claim.lab, kind: claim.kind, claims: bucket.filter((c) => `${c.lab}|${c.kind}` === key) });
    }
    seen.set(key, shape);
  }
}

labRanges.labs.triton = {
  name: 'TRITON',
  retrieved: '2026-08-02',
  readDirectly: true,
  sources: [TRITON_FAQ.url, TRITON_SUPP.url],
  coverage:
    'Partial. Triton publishes figures for 12 parameters across two public pages; its full 45-parameter ' +
    'table is behind the lab portal and is not public.',
  note:
    'The two pages state different KINDS of figure, not conflicting values: the FAQ gives recommended ' +
    'ranges for a tank, the supplements page gives Triton\'s stated natural-seawater concentrations. ' +
    'Reading them through a summariser made this look like a contradiction; reading them directly did not.',
};
delete labRanges.absentLabs.triton;

/**
 * How far a lab's setpoint sits from natural seawater, once the per-kilogram / per-litre
 * difference has been removed.
 *
 * These are observations to put beside the other laboratories, not a conclusion. A
 * residual of a couple of percent has several possible explanations that this data cannot
 * separate: a setpoint calibrated on the lab's own measurements rather than on the
 * Reference Composition, the accuracy of ICP on that particular element, the unstated
 * reporting temperature, and the lab's own rounding. No intent is attributed.
 */
labRanges.setpointDeviations = {
  _note:
    'percentDifference = (lab setpoint / (natural seawater mg/kg * density)) - 1. Only elements with a ' +
    'sourced natural-seawater value appear.',
  _interpretation:
    'Observations, not conclusions. A residual is not evidence of a deliberate target: setpoints ' +
    'calibrated on real measurements, ICP accuracy on the element, the unstated reporting temperature ' +
    'and the lab\'s rounding all produce residuals of this size. Compare against other laboratories ' +
    'before reading anything into a single one.',
  density: DENSITY_KG_PER_L,
  uncertaintyPercent: DENSITY_UNCERTAINTY_PERCENT,
  uncertaintyNote:
    `Every figure below carries at least +/-${DENSITY_UNCERTAINTY_PERCENT}% from the unknown reporting ` +
    'temperature, plus the lab\'s own rounding (ATI publishes 3 to 4 significant figures, worth up to ' +
    'another +/-0.1%). Treat anything under about +/-0.3% as indistinguishable from zero.',
  byElement: {},
};
for (const [symbol, entry] of Object.entries(nswByElement)) {
  const setpoint = atiByElement[symbol]?.setpoint;
  if (typeof setpoint !== 'number' || setpoint <= 0) continue;
  const percent = Number(((setpoint / entry.valueMgPerLitre - 1) * 100).toFixed(2));
  labRanges.setpointDeviations.byElement[symbol] = {
    naturalSeawaterMgPerLitre: entry.valueMgPerLitre,
    ati: setpoint,
    atiPercentDifference: percent,
    /** False when the residual is inside the combined uncertainty and says nothing. */
    distinguishableFromZero: Math.abs(percent) > 0.3,
  };
}

// Which parameters have a lab range but no sourced natural-seawater value.
nsw.unsourced = Object.keys(labRanges.byElement)
  .filter((symbol) => !(symbol in nswByElement))
  .sort();

await writeFile('src/lib/data/nsw-reference.json', JSON.stringify(nsw, null, 2) + '\n', 'utf8');
await writeFile('src/lib/data/lab-ranges.json', JSON.stringify(labRanges, null, 2) + '\n', 'utf8');

console.log(`nsw-reference.json : ${Object.keys(nswByElement).length} sourced, ${nsw.unsourced.length} unsourced`);
console.log(`  ${Object.entries(nswByElement).map(([s, v]) => `${s}=${v.valueMgPerKg}`).join('  ')}`);
console.log(`lab-ranges.json    : ${Object.keys(labRanges.byElement).length} elements, labs: ${Object.keys(labRanges.labs).join(', ')}`);
console.log(`  dropped ATI thresholds: ${[...new Set(atiDropped)].sort().join(', ') || 'none'}`);
