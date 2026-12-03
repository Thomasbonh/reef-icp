import type { Analysis } from '@/lib/analysis';
import type { WaterType } from '@/lib/parsers/types';

export interface BetaSummaryInput {
  analysis: Analysis;
  waterType: WaterType | string;
  salinityPsu: number | null;
}

function waterLabel(waterType: BetaSummaryInput['waterType']): string {
  if (waterType === 'tank') return 'aquarium';
  if (waterType === 'rodi') return 'RO/DI';
  return 'unknown';
}

/**
 * A deliberately low-information diagnostic a tester can choose to share.
 *
 * The input type makes report identifiers, dates, filenames and measured values
 * unavailable to this function. It can describe parser coverage without accidentally
 * turning a feedback request into collection of somebody's report.
 */
export function buildBetaSummary({ analysis, waterType, salinityPsu }: BetaSummaryInput): string {
  const measured = analysis.rows.filter((row) => row.status === 'measured').length;
  const belowDetection = analysis.rows.filter((row) => row.status === 'below_detection').length;
  const notMeasured = analysis.rows.filter((row) => row.status === 'not_measured').length;

  return [
    'Reef ICP — anonymous beta summary',
    '',
    `Laboratory: ${analysis.lab.toUpperCase()}`,
    `Water: ${waterLabel(waterType)}`,
    `Salinity found: ${salinityPsu == null ? 'no' : 'yes'}`,
    `Rows read: ${analysis.rows.length}`,
    `Numeric measurements: ${measured}`,
    `Below detection: ${belowDetection}`,
    `Not measured: ${notMeasured}`,
    `Placed against sourced seawater: ${analysis.onScale}`,
    `Normalised view available: ${analysis.normalization.available ? 'yes' : 'no'}`,
    `Warnings shown: ${analysis.warnings.length}`,
    '',
    'Feedback',
    '1. Did the number of rows look complete?',
    '2. Did you notice any value or unit that was read incorrectly?',
    '3. What was unclear or missing?',
    '',
    'Excluded: filename, user name, report and submission IDs, dates, and measurement values.',
  ].join('\n');
}
