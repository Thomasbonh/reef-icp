/**
 * How much a single reading is worth: the published dispersion at *that* concentration.
 *
 * Written as `.mjs` on purpose. Two consumers need exactly this arithmetic — the app, in
 * TypeScript, and `scripts/build-comparison-table.mjs`, in plain JS — and a second
 * hand-kept copy would drift. `allowJs` in tsconfig lets the typed side import it.
 *
 * ## What this is not
 *
 * The dispersion comes from **Oceamo's** control-sample dataset. It may be used only for
 * an Oceamo reading, and only at a concentration actually published in that dataset. It
 * is never transferred to another laboratory and never interpolated into a figure the
 * source did not publish.
 *
 * The source writes "mean (±X)%" without ever saying whether X is a standard deviation, a
 * standard error or a range. No confidence interval, no coverage factor, no error bar that
 * would imply one.
 */

/**
 * Put a published level and a measured value on one basis so they can be compared.
 * ppb ≡ µg/L, ppm ≡ mg/L. °dKH and PSU convert to nothing and compare as themselves.
 *
 * @param {number} value
 * @param {string} unit
 * @returns {{ scale: string, value: number } | null}
 */
export function toCommonBasis(value, unit) {
  const u = String(unit).toLowerCase().replace('μ', 'µ').trim();
  if (u === 'ppb' || u === 'µg/l' || u === 'ug/l') return { scale: 'concentration', value };
  if (u === 'ppm' || u === 'mg/l') return { scale: 'concentration', value: value * 1000 };
  if (u.includes('dkh')) return { scale: 'dkh', value };
  if (u.includes('psu')) return { scale: 'psu', value };
  return null;
}

/**
 * @typedef {object} Dispersion
 * @property {number | null} percent   The applicable figure, or null when there is none.
 * @property {'between-published'|'at-level'|'below-published'|'above-published'|'no-data'|'incomparable-unit'} status
 * @property {string} basis            Human phrase naming where the figure came from.
 * @property {string | null} method    The instrument, as the source names it.
 * @property {boolean} isBound         True when the value sits outside the published levels.
 * @property {string | null} caveat    Why the figure is not the applicable one, when it is not.
 */

/** @type {Dispersion} */
const NO_DATA = {
  percent: null,
  status: 'no-data',
  basis: 'no applicable published dispersion is loaded for this parameter',
  method: null,
  isBound: false,
  caveat: null,
};

/**
 * The dispersion applicable to one measured value.
 *
 * Returns a figure only when the reading sits on a concentration level the source
 * actually published. Between or outside those levels, the surrounding evidence is
 * described but `percent` stays null. Interpolation would create a new model not stated
 * by the source; taking the nearest level would silently transfer a figure to conditions
 * it did not characterise.
 *
 * @param {Array<object>} entries  precisionData entries
 * @param {string} symbol
 * @param {number | null} value
 * @param {string | null} unit
 * @returns {Dispersion}
 */
export function dispersionFor(entries, symbol, value, unit) {
  const points = entries
    .filter((e) => e.element === symbol && typeof e.dispersionPercent === 'number' && e.levelValue != null)
    .map((e) => ({ ...e, basis: toCommonBasis(e.levelValue, e.levelUnit) }))
    .filter((e) => e.basis != null)
    .sort((a, b) => a.basis.value - b.basis.value);

  if (points.length === 0) return NO_DATA;
  if (value == null || unit == null) return NO_DATA;

  const measured = toCommonBasis(value, unit);
  if (measured == null) {
    return { ...NO_DATA, status: 'incomparable-unit', basis: `no way to compare ${unit} with the published levels` };
  }
  const usable = points.filter((p) => p.basis.scale === measured.scale);
  if (usable.length === 0) {
    return {
      ...NO_DATA,
      status: 'incomparable-unit',
      basis: `published at a level in ${points[0].levelUnit}, which does not compare with ${unit}`,
    };
  }

  const method = usable[0].method;
  const x = measured.value;
  const sameLevel = usable.find(
    (point) => Math.abs(point.basis.value - x) <= Math.max(1, Math.abs(x)) * 1e-9
  );
  const lo = [...usable].reverse().find((p) => p.basis.value < x);
  const hi = usable.find((p) => p.basis.value > x);

  if (sameLevel) {
    return {
      percent: sameLevel.dispersionPercent,
      status: 'at-level',
      basis: `published at ${sameLevel.levelValue} ${sameLevel.levelUnit}`,
      method,
      isBound: false,
      caveat: null,
    };
  }

  if (lo && hi) {
    return {
      percent: null,
      status: 'between-published',
      basis: `reading falls between published levels at ${lo.levelValue} and ${hi.levelValue} ${lo.levelUnit}`,
      method,
      isBound: false,
      caveat: 'No interpolation model is published, so neither dispersion figure is applied.',
    };
  }

  if (!lo) {
    const nearest = usable[0];
    return {
      percent: null,
      status: 'below-published',
      basis: `lowest published level is ${nearest.levelValue} ${nearest.levelUnit}`,
      method,
      isBound: true,
      caveat:
        `This reading sits below every published level. The ±${fmt(nearest.dispersionPercent)}% figure belongs ` +
        `to ${nearest.levelValue} ${nearest.levelUnit} and is not applied here.`,
    };
  }

  // Above every published level.
  const nearest = usable[usable.length - 1];
  return {
    percent: null,
    status: 'above-published',
    basis: `highest published level is ${nearest.levelValue} ${nearest.levelUnit}`,
    method,
    isBound: true,
    caveat:
      `This reading sits above every published level. The ±${fmt(nearest.dispersionPercent)}% figure belongs ` +
      `to ${nearest.levelValue} ${nearest.levelUnit} and is not applied here.`,
  };
}

/**
 * How many times the published dispersion the deviation from natural seawater amounts to.
 *
 * Deliberately a ratio and not a verdict. 1.1x and 94x are different claims and a boolean
 * erases the difference; the reader is shown the number and left to weigh it.
 *
 * ## Why this is not `gapPercent / dispersionPercent`
 *
 * It was, and that was wrong. The gap is a percentage **of the reference**; the dispersion
 * is a percentage **of the reading**. Dividing one by the other only lands on the right
 * answer while the two denominators are nearly equal, which is to say while the reading
 * sits close to the reference. Further out, the quotient comes to the absolute-basis
 * result multiplied by the ratio itself. That can turn a large but unquantified
 * separation into a spectacular and misleading multiplier.
 *
 * Both halves are put on one absolute basis here: |measured - reference| over the
 * dispersion of the measurement, which is `dispersionPercent` of the measured value.
 * Algebraically that is the old expression divided by `ratioToSeawater`.
 *
 * Raised by Lasse on Reef2Reef, 2026-08-08, on the Oceamo precision data: *"you have to
 * recalculate in real figures not use the percentage"*. He was right.
 *
 * **This saturates.** Once the reading is far from the reference the gap is essentially
 * the reading, so the result converges on `100 / dispersionPercent` and stops varying with
 * distance. Even when the inputs are applicable, it answers only whether a gap exceeds a
 * published spread; it is not a distance or a measure of importance.
 *
 * @param {number | null} ratioToSeawater  measured / natural seawater
 * @param {number | null} dispersionPercent
 * @returns {number | null}
 */
export function deviationWeight(ratioToSeawater, dispersionPercent) {
  if (ratioToSeawater == null || dispersionPercent == null || dispersionPercent <= 0) return null;
  // A ratio of zero is a reading of zero, which has no dispersion to be measured against.
  if (ratioToSeawater <= 0) return null;
  return (Math.abs(ratioToSeawater - 1) * 100) / (dispersionPercent * ratioToSeawater);
}

/** Trailing zeros make a published figure look more precise than it is. */
function fmt(n) {
  return Number(n.toFixed(2)).toString();
}

/** The attribution that must travel with every figure from this module. */
export const DISPERSION_ATTRIBUTION =
  'Oceamo control-sample dispersion at this exact published concentration. The source does not define ' +
  'whether ±X is a standard deviation, standard error or range, so it is not a confidence interval.';
