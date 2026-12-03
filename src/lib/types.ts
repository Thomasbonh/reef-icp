/** Shared primitives. Nothing here may import from parsers, sources, or the app. */

export type LabId = 'ati' | 'triton' | 'faunamarin' | 'oceamo' | 'icpanalysis' | 'reeflabs';

/** Languages a lab report is known to be issued in. */
export type Lang = 'de' | 'en' | 'fr' | 'es' | 'it' | 'cn';

/**
 * The published dispersion applicable to one reading, from `elements/dispersion.mjs`.
 *
 * The type lives here rather than beside the implementation because the implementation is
 * `.mjs` — shared with the plain-JS generator so the arithmetic exists once — and a JSDoc
 * typedef there is not importable as a TypeScript type.
 */
export interface Dispersion {
  /** The applicable figure, or null when nothing is published for the parameter. */
  percent: number | null;
  status:
    | 'between-published'
    | 'at-level'
    | 'below-published'
    | 'above-published'
    | 'no-data'
    | 'incomparable-unit';
  /** Human phrase naming where the figure came from. */
  basis: string;
  /** The instrument, as the source names it. */
  method: string | null;
  /** True when the reading sits outside every published level. */
  isBound: boolean;
  /** Why the figure is not the applicable one, when it is not. */
  caveat: string | null;
}
