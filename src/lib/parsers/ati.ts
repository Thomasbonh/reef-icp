/**
 * ATI Aquaristik.
 *
 * Two report generations are in circulation and both are supported, because both exist in
 * `fixtures/real/ati/`:
 *
 *   2017–2022  a table. Columns `Wert / Ang.Idealwert / Differenz / Status`, one line per
 *              parameter. Below-detection prints `n.n` (no trailing dot). The oldest
 *              fixture also prints `n.u`, a marker the report never explains.
 *   2024–2025  cards. Symbol, German name, value, `Idealwert:` line, verdict, band — one
 *              per line. Below-detection prints `---`.
 *
 * Both are German. No English ATI PDF has been found, so no English layout is claimed
 * here — the element registry knows ATI's English labels and will resolve them if one
 * ever turns up, but the line grammar below is only proven against German files.
 *
 * Takes text, returns reports. Nothing in this file knows what a PDF is.
 */

import { detectDecimalSeparator, parseDecimal, type DecimalSeparator } from '@/lib/elements/numbers';
import { resolveElement } from '@/lib/elements/canonical';
import { parseUnit, toMicrogramsPerLitre } from '@/lib/elements/units';
import type { IcpReport, LabParser, Measurement, MeasurementStatus } from './types';

/** Below this, a report is not usable and must be reported as a failure, not shown. */
export const MINIMUM_MEASUREMENTS = 10;

type Generation = 'table-2019' | 'card-2024';

/**
 * Markers seen in real ATI reports.
 *
 * `n.n` is nicht nachweisbar — the element is below the detection limit. `---` is the
 * same state in the card layout: the web portal renders that value as "Not detectable".
 * `n.u` appears only in the 2017 fixture and is never explained in the document, so it is
 * carried through as a raw value, not asserted to mean below-detection, and reported.
 */
const BELOW_DETECTION = /^(n\.n\.?|-{2,3})$/i;
const UNDOCUMENTED_MARKER = /^n\.u\.?$/i;
const NON_NUMERIC = /^(n\.[nug]\.?|-{2,3})$/i;
const NUMERIC = /^[+-]?\d[\d.,]*$/;

const isValueToken = (token: string) => NON_NUMERIC.test(token) || NUMERIC.test(token);

export function detect(text: string): boolean {
  return /atiaquaristik|ATI Aquaristik/i.test(text);
}

function detectGeneration(text: string): Generation | null {
  if (/Ang\.Idealwert/.test(text)) return 'table-2019';
  if (/^Idealwert:/m.test(text)) return 'card-2024';
  return null;
}

/**
 * The slice of the document that holds measurements.
 *
 * This matters more than it looks. The 2019 layout repeats `Mangan` in its dosing block
 * (`Mangan Empfohlen Dosierung 0,10 ml`) and prints that block's numbers with a comma
 * while every measurement above uses a point. Reading the separator, or the rows, from
 * the whole file gets both wrong.
 */
function measurementRegion(text: string, generation: Generation): string {
  let region = text;
  const end = region.search(/^\s*Empfehlungen:?\s*$|^Empfehlungen\b/m);
  if (end !== -1) region = region.slice(0, end);

  if (generation === 'table-2019') {
    // Skip the short `Messwert / Wert / Sollwert` summary above the table, whose labels
    // end in a colon and whose values repeat the ones below.
    const start = region.search(/^Basiswerte\b/m);
    if (start !== -1) region = region.slice(start);
  }
  return region;
}

/** Repeated page furniture that carries numbers but is not a measurement. */
function isChrome(line: string): boolean {
  return (
    /atiaquaristik\.com/i.test(line) ||
    /Herbert-Rust-Weg|Elke Pritzel|^by ATI|^\s*Seite\s|^\s*\d+\/\d+\s*$/i.test(line) ||
    /^(Benutzer|Analyse ID|Aquarium ID|Datum)\s*:/i.test(line) ||
    /Wert\s+Ang\.Idealwert/.test(line)
  );
}

interface Row {
  label: string;
  rawValue: string;
  rawUnit: string;
}

function parseTableRows(region: string): { rows: Row[]; unresolved: string[] } {
  const rows: Row[] = [];
  const unresolved: string[] = [];

  for (const line of region.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (trimmed === '' || isChrome(trimmed)) continue;

    const tokens = trimmed.split(/\s+/);
    const valueIndex = tokens.findIndex(isValueToken);
    if (valueIndex <= 0) continue;

    const label = tokens.slice(0, valueIndex).join(' ');
    const rawValue = tokens[valueIndex];

    // The unit is the next token when the value is numeric, but a below-detection row
    // carries no unit of its own — the unit then comes from the Ang.Idealwert column,
    // which is the next unit-looking token on the line.
    let rawUnit = '';
    for (let i = valueIndex + 1; i < tokens.length; i++) {
      if (parseUnit(tokens[i])) { rawUnit = tokens[i]; break; }
    }
    if (rawUnit === '') continue;

    if (!resolveElement(label, { lab: 'ati' })) {
      unresolved.push(label);
      continue;
    }
    rows.push({ label, rawValue, rawUnit });
  }
  return { rows, unresolved };
}

function parseCardRows(region: string): { rows: Row[]; unresolved: string[] } {
  const rows: Row[] = [];
  const unresolved: string[] = [];
  const lines = region.split(/\r?\n/).map((line) => line.trim());

  for (let i = 0; i < lines.length; i++) {
    const ideal = /^Idealwert:\s*\S+\s*(\S+)?\s*$/.exec(lines[i]);
    if (!ideal) continue;
    if (i < 2) continue;

    const valueLine = lines[i - 1];
    const label = lines[i - 2];
    const idealUnit = ideal[1] ?? '';

    let rawValue: string;
    let rawUnit: string;

    const parts = valueLine.split(/\s+/);
    if (parts.length >= 2 && isValueToken(parts[0]) && parseUnit(parts[1])) {
      rawValue = parts[0];
      rawUnit = parts[1];
    } else if (parts.length === 1 && NON_NUMERIC.test(parts[0])) {
      // `---` alone: the card prints its unit only on the Idealwert line.
      rawValue = parts[0];
      rawUnit = idealUnit;
    } else {
      continue;
    }
    if (rawUnit === '' || !parseUnit(rawUnit)) continue;

    if (!resolveElement(label, { lab: 'ati' })) {
      unresolved.push(label);
      continue;
    }
    rows.push({ label, rawValue, rawUnit });
  }
  return { rows, unresolved };
}

function toMeasurement(row: Row, separator: DecimalSeparator, warnings: string[]): Measurement | null {
  const element = resolveElement(row.label, { lab: 'ati' });
  if (!element) return null;

  const status: MeasurementStatus = BELOW_DETECTION.test(row.rawValue)
    ? 'below_detection'
    : UNDOCUMENTED_MARKER.test(row.rawValue)
      ? 'not_measured'
      : 'measured';

  const base = {
    element: element.symbol,
    rawValue: row.rawValue,
    rawUnit: row.rawUnit,
    status,
  };

  if (NON_NUMERIC.test(row.rawValue)) return { ...base, valueUgL: null };

  const parsed = parseDecimal(row.rawValue, separator);
  if (!parsed.ok) {
    warnings.push(`${element.symbol}: could not read the value "${row.rawValue}" (${parsed.reason})`);
    return { ...base, status: 'not_measured', valueUgL: null };
  }

  const converted = toMicrogramsPerLitre(parsed.value, row.rawUnit);
  // °dKH and PSU are real measurements that are not element concentrations. They keep
  // their raw value and carry no µg/L — that is not a failure and produces no warning.
  return { ...base, valueUgL: converted.ok ? converted.valueUgL : null };
}

function parseHeader(text: string, generation: Generation) {
  const iso = (german: string) => {
    const [day, month, year] = german.split('.');
    return `${year}-${month}-${day}`;
  };

  if (generation === 'card-2024') {
    const barcode = /\(ID:\s*(\d+)\)/.exec(text);
    const dates = /^Erstellt.*$\n^\s*(\d{2}\.\d{2}\.\d{4})/m.exec(text);
    return {
      submissionId: barcode ? barcode[1] : null,
      reportId: null,
      sampleDate: dates ? iso(dates[1]) : null,
    };
  }

  const analysisId = /Analyse ID:\s*(\d+)/.exec(text);
  const date = /Datum:\s*(\d{2}\.\d{2}\.\d{4})/.exec(text);
  return {
    // This generation prints an Analyse ID, which identifies the analysis, and nothing
    // that identifies the envelope. Inventing a submission id from it would be wrong the
    // day an RO/DI companion analysis shows up with its own Analyse ID.
    submissionId: null,
    reportId: analysisId ? analysisId[1] : null,
    sampleDate: date ? iso(date[1]) : null,
  };
}

export function parse(text: string): IcpReport[] {
  const warnings: string[] = [];
  const generation = detectGeneration(text);

  if (!generation) {
    return [
      {
        lab: 'ati',
        usable: false,
        submissionId: null,
        reportId: null,
        sampleDate: null,
        salinityPsu: null,
        waterType: 'unknown',
        measurements: [],
        parseWarnings: ['the document looks like an ATI report but matches neither known layout'],
      },
    ];
  }

  const region = measurementRegion(text, generation);
  const separator = detectDecimalSeparator(region);
  if (separator === 'mixed' || separator === 'unknown') {
    warnings.push(`decimal separator could not be determined for the measurement section (${separator})`);
  }

  const { rows, unresolved } = generation === 'table-2019' ? parseTableRows(region) : parseCardRows(region);

  const measurements: Measurement[] = [];
  for (const row of rows) {
    const measurement = toMeasurement(row, separator, warnings);
    if (measurement) measurements.push(measurement);
  }

  for (const label of [...new Set(unresolved)]) {
    warnings.push(`unknown parameter label: "${label}"`);
  }

  const undocumented = measurements.filter((m) => UNDOCUMENTED_MARKER.test(m.rawValue));
  if (undocumented.length > 0) {
    warnings.push(
      `${undocumented.length} parameters use the marker "n.u", which this report does not explain; ` +
        `they are recorded as not measured rather than as below the detection limit: ` +
        `${undocumented.map((m) => m.element).join(', ')}`
    );
  }

  // No fixture contains an RO/DI result set, so no splitting logic is written. If a
  // document ever carries one, say so instead of silently returning half of it.
  if (/Osmosewasser|Osmose-?Analyse|Auswertung Osmosewasser/i.test(region)) {
    warnings.push('this report appears to contain an RO/DI result set, which is not supported yet');
  }

  if (measurements.length < MINIMUM_MEASUREMENTS) {
    warnings.push(
      `only ${measurements.length} parameters could be read, which is too few to trust; the report is not usable`
    );
  }

  const salinity = measurements.find((m) => m.element === 'Sal');
  const salinityPsu =
    salinity && !NON_NUMERIC.test(salinity.rawValue)
      ? (() => {
          const parsed = parseDecimal(salinity.rawValue, separator);
          return parsed.ok ? parsed.value : null;
        })()
      : null;

  return [
    {
      lab: 'ati',
      usable: measurements.length >= MINIMUM_MEASUREMENTS,
      ...parseHeader(text, generation),
      salinityPsu,
      waterType: 'tank',
      measurements,
      parseWarnings: warnings,
    },
  ];
}

export const atiParser: LabParser = { lab: 'ati', detect, parse };
