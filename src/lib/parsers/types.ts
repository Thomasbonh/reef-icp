/**
 * The shared parser contract.
 *
 * Nothing in this directory may import a PDF library, a file handle, or anything from
 * `@/lib/sources`. A parser takes text and returns reports. That is what lets the same
 * parser serve a dropped PDF today and a pasted result link later, and what lets every
 * parser test run on a plain string.
 */

import type { LabId } from '@/lib/types';

export type WaterType = 'tank' | 'rodi' | 'unknown';

/**
 * What the report says about this parameter. A boolean was not enough: a lab can say
 * "looked, found nothing above the detection limit" and "did not look", and those are
 * different facts. Neither may become `0`, and neither may be dropped.
 */
export type MeasurementStatus =
  /** A number was reported. */
  | 'measured'
  /** Reported as present below the method's detection limit. ATI prints `n.n` or `---`. */
  | 'below_detection'
  /** Reported as not determined. ATI prints `n.u`, a marker it never explains. */
  | 'not_measured';

export interface Measurement {
  /** Canonical symbol from the element registry: 'Ca', 'Sr', 'NO3'… */
  element: string;
  /** Canonical internal unit, µg/L. `null` unless status is `measured` and the unit converts. */
  valueUgL: number | null;
  /** Exactly what the report prints, including markers like `---`, `n.n`, `n.u`, `< 0.5`. */
  rawValue: string;
  rawUnit: string;
  status: MeasurementStatus;
}

export interface IcpReport {
  lab: LabId;
  /** False when the layout was recognised but too little was read to show safely. */
  usable: boolean;
  /**
   * Identifies the submission, not the report. The aquarium sample and its RO/DI sample
   * come back from the lab as two reports of one envelope and share this value — at ATI,
   * the barcode. `null` when the report carries nothing that identifies the submission.
   *
   * Comparing tank against RO/DI is a diagnosis in itself: silicate high on both sides
   * points at the osmosis membrane, high on the tank side only points somewhere else.
   * Two unlinked reports lose that.
   */
  submissionId: string | null;
  /** ISO date, or `null`. */
  sampleDate: string | null;
  /** Identifies this report alone. */
  reportId: string | null;
  salinityPsu: number | null;
  waterType: WaterType;
  measurements: Measurement[];
  /** Always surfaced to the UI, never swallowed. */
  parseWarnings: string[];
}

export interface LabParser {
  lab: LabId;
  /** Cheap, specific test on the extracted text. */
  detect(text: string): boolean;
  /** One document can hold several reports — an aquarium sample and its RO/DI sample. */
  parse(text: string): IcpReport[];
}
