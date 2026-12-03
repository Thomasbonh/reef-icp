/**
 * Lab detection and dispatch.
 *
 * Adding a lab is adding a file to this directory and one line to `PARSERS`. Nothing else
 * in the project changes. A lab with no real fixture does not belong here.
 */

import type { LabId } from '@/lib/types';
import type { IcpReport, LabParser } from './types';
import { atiParser } from './ati';

/** Only labs with a real report fixture and a parser proven against it. */
export const PARSERS: readonly LabParser[] = [atiParser];

export type DetectionResult =
  | { ok: true; lab: LabId }
  | { ok: false; reason: 'no-lab-matched' | 'several-labs-matched'; candidates: LabId[] };

export function detectLab(text: string): DetectionResult {
  const matches = PARSERS.filter((parser) => parser.detect(text));
  if (matches.length === 1) return { ok: true, lab: matches[0].lab };
  return {
    ok: false,
    reason: matches.length === 0 ? 'no-lab-matched' : 'several-labs-matched',
    candidates: matches.map((parser) => parser.lab),
  };
}

export type ParseResult =
  | { ok: true; lab: LabId; reports: IcpReport[] }
  | { ok: false; reason: 'no-lab-matched' | 'several-labs-matched'; candidates: LabId[] }
  | { ok: false; reason: 'unusable-report'; lab: LabId; detail: string };

/**
 * Identify the lab and parse. Detection failure is a result, not an exception — the UI has
 * to say which of the two happened, and neither may be shown as a partial table.
 */
export function parseReport(text: string): ParseResult {
  const detection = detectLab(text);
  if (!detection.ok) return detection;

  const parser = PARSERS.find((candidate) => candidate.lab === detection.lab)!;
  const reports = parser.parse(text);
  const unusable = reports.filter((report) => !report.usable);
  if (unusable.length > 0) {
    return {
      ok: false,
      reason: 'unusable-report',
      lab: detection.lab,
      detail: unusable.flatMap((report) => report.parseWarnings).join(' '),
    };
  }
  return { ok: true, lab: detection.lab, reports };
}

/** Labs the product can read today. */
export function supportedLabs(): LabId[] {
  return PARSERS.map((parser) => parser.lab);
}

/**
 * Name the laboratory of a report we cannot read, so the failure can say which one rather
 * than only that it failed.
 *
 * Every signature here is a string observed in a real document held in `fixtures/real/`.
 * Labs with no fixture are absent: guessing a signature for a report format never seen
 * would be the same mistake as guessing the format itself.
 */
const UNSUPPORTED_SIGNATURES: ReadonlyArray<{ name: string; pattern: RegExp }> = [
  // fixtures/real/oceamo/oceamo-icpms-pielach-freshwater.txt
  { name: 'Oceamo', pattern: /oceamo/i },
  // fixtures/real/faunamarin/faunamarin-analysis-120-salt.txt
  { name: 'Fauna Marin', pattern: /fauna\s*marin/i },
];

/** The laboratory's name, or `null` when the document gives nothing recognisable. */
export function identifyUnsupportedLab(text: string): string | null {
  return UNSUPPORTED_SIGNATURES.find((entry) => entry.pattern.test(text))?.name ?? null;
}
