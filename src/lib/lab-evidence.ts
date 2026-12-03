import type { LabId } from './types';

export interface EvidenceSource {
  label: string;
  url: string;
  retrieved: string;
}

export interface LabEvidence {
  lab: Extract<LabId, 'ati' | 'faunamarin' | 'oceamo' | 'triton'>;
  name: string;
  reportInput: string;
  referenceEvidence: string;
  precisionEvidence: string;
  readerUse: string;
  sources: EvidenceSource[];
}

/** Machine-readable promises that every display and calculation must preserve. */
export const EVIDENCE_POLICY = {
  sameLaboratoryOnly: true,
  exactPublishedLevelOnly: true,
  interpolatePrecision: false,
  extrapolatePrecision: false,
  borrowedThresholds: false,
  dosingAdvice: false,
} as const;

/**
 * User-facing evidence register. "Not loaded" is deliberate: it describes the state of
 * this project without claiming that a laboratory has never published something.
 */
export const LAB_EVIDENCE: readonly LabEvidence[] = [
  {
    lab: 'ati',
    name: 'ATI Aquaristik',
    reportInput: 'Supported: German PDF layouts',
    referenceEvidence: '50 public setpoints, bands and detection limits are recorded with provenance.',
    precisionEvidence: 'No ATI-specific numerical precision series is loaded.',
    readerUse:
      'Reads the measurements. Compares sourced major elements with natural seawater; makes no resolution verdict.',
    sources: [
      {
        label: 'ATI public laboratory analyses',
        url: 'https://atinorthamerica.com/water-care/labs/',
        retrieved: '2026-07-31',
      },
    ],
  },
  {
    lab: 'oceamo',
    name: 'Oceamo',
    reportInput: 'Not supported yet',
    referenceEvidence: 'Method attribution and discrete control-sample levels are recorded.',
    precisionEvidence:
      '145 accuracy/dispersion observations across 49 parameters. The meaning of ±X is not defined by the document.',
    readerUse:
      'Never applied to ATI. Reserved for a future Oceamo parser, same method and exact published level only.',
    sources: [
      {
        label: 'Oceamo 2023 accuracy/precision document',
        url: 'https://www.reef2reef.com/threads/oceamo-icp-ms-seawater-accuracy-and-precision-data.1022616/',
        retrieved: '2026-08-05',
      },
    ],
  },
  {
    lab: 'faunamarin',
    name: 'Fauna Marin',
    reportInput: 'Not supported yet',
    referenceEvidence: '14 public guide values are recorded; coverage is intentionally partial.',
    precisionEvidence: 'No Fauna Marin-specific numerical precision series is loaded.',
    readerUse: 'Not used to judge an ATI report.',
    sources: [
      {
        label: 'Fauna Marin knowledge base',
        url: 'https://www.faunamarin.de/wissensdatenbank/',
        retrieved: '2026-08-02',
      },
    ],
  },
  {
    lab: 'triton',
    name: 'TRITON',
    reportInput: 'Not supported yet',
    referenceEvidence:
      'Partial public aquarium ranges and stated natural-seawater values are kept as different claim types.',
    precisionEvidence: 'No TRITON-specific numerical precision series is loaded.',
    readerUse: 'Not used to judge an ATI report.',
    sources: [
      {
        label: 'TRITON FAQ',
        url: 'https://www.triton.de/en/faq',
        retrieved: '2026-08-02',
      },
      {
        label: 'TRITON supplements reference',
        url: 'https://www.triton.de/en/products/supplements',
        retrieved: '2026-08-02',
      },
    ],
  },
] as const;
