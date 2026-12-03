import { describe, expect, it } from 'vitest';
import type { Analysis } from '@/lib/analysis';
import { buildBetaSummary } from '@/lib/beta-summary';

const analysis: Analysis = {
  lab: 'ati',
  rows: [
    { status: 'measured' },
    { status: 'measured' },
    { status: 'below_detection' },
    { status: 'not_measured' },
  ] as Analysis['rows'],
  defaultView: 'normalized',
  normalization: {
    available: true,
    salinityPsu: 33.6,
    factor: 35 / 33.6,
    reason: null,
  },
  onScale: 2,
  warnings: ['one warning'],
};

describe('buildBetaSummary', () => {
  it('reports parser coverage without report contents or identifiers', () => {
    const summary = buildBetaSummary({ analysis, waterType: 'tank', salinityPsu: 33.6 });

    expect(summary).toContain('Laboratory: ATI');
    expect(summary).toContain('Water: aquarium');
    expect(summary).toContain('Rows read: 4');
    expect(summary).toContain('Numeric measurements: 2');
    expect(summary).toContain('Below detection: 1');
    expect(summary).toContain('Not measured: 1');
    expect(summary).toContain('Placed against sourced seawater: 2');
    expect(summary).toContain('Warnings shown: 1');
    expect(summary).not.toContain('33.6');
  });

  it('does not receive or emit identifying report fields', () => {
    const summary = buildBetaSummary({ analysis, waterType: 'rodi', salinityPsu: null });

    expect(summary).toContain('Water: RO/DI');
    expect(summary).toContain('Salinity found: no');
    expect(summary).toContain(
      'Excluded: filename, user name, report and submission IDs, dates, and measurement values.'
    );
    expect(summary).not.toMatch(/submission[:#]/i);
    expect(summary).not.toMatch(/report[:#]/i);
  });
});
