'use client';

import { useMemo, useRef, useState } from 'react';
import {
  dispersionForView,
  offScaleReasonText,
  ratioFor,
  salinityContribution,
  valueFor,
  weightForView,
  weightUnderSalinityError,
  type Analysis,
  type Row,
  type View,
} from '@/lib/analysis';
import { reportSubmissionMailto } from '@/lib/contact';
import { buildBetaSummary } from '@/lib/beta-summary';
import {
  dispersionExclusionReason,
  FAMILY_LABELS,
  type MeasurementFamily,
} from '@/lib/elements/measurement-family';
import { DISPERSION_ATTRIBUTION } from '@/lib/elements/dispersion.mjs';
import type { ParseResponse } from './api/parse/route';
import { DeviationAxis, DeviationLegend } from './deviation-axis';

const GROUP_ORDER = ['Base', 'Major elements', 'Trace elements', 'Nutrients', 'Other'];

/**
 * A commercial "ICP report" is a composite of instruments. The tag says which one, for
 * everything that is not the plasma — because a reader comparing how tight two numbers
 * look is comparing two different measurements, and nothing on the page said so.
 *
 * ICP rows carry no tag: they are the majority, and tagging them would turn a signal into
 * wallpaper.
 */
const FAMILY_SHORT: Record<MeasurementFamily, string> = {
  icp: '',
  titration: 'titrated',
  physical: 'probe',
  'ion-chromatography': 'chromatography',
  'colorimetric-or-other': 'photometric',
  unknown: 'method not stated',
};

/** Must match MAX_BYTES in the route, and stay under the host's own body limit. */
const MAX_UPLOAD_BYTES = 4 * 1024 * 1024;

function formatValue(value: number): string {
  if (value >= 1000) return value.toFixed(0);
  if (value >= 100) return value.toFixed(1);
  if (value >= 1) return value.toFixed(2);
  return value.toPrecision(2);
}

function Reading({ row, view }: { row: Row; view: View }) {
  const value = valueFor(row, view);
  if (value == null) {
    return <span className="marker-off">{row.rawValue}</span>;
  }
  return (
    <>
      <span className="figure">{formatValue(value)}</span>
      <span className="unit">{row.displayUnit}</span>
    </>
  );
}

/**
 * How much weight a row's gap from seawater can carry.
 *
 * Two numbers, deliberately in that order: the gap as a multiple of the published
 * dispersion, then the dispersion itself. A reading 0.8x its own dispersion away from
 * seawater has not moved; one 94x away has. Today every report prints the same "low /
 * normal / high" for both, and that is the thing this column exists to break.
 *
 * Not a verdict, not a colour, not an error bar. The published spread is untyped — the
 * source never says whether it is a standard deviation, a standard error or a range — so
 * anything that looked like a confidence interval would be a fabrication.
 */
function DispersionCell({
  row,
  view,
  analysis,
}: {
  row: Row;
  view: View;
  analysis: Analysis;
}) {
  // Both halves come from the same view. The numerator is the gap under this view, the
  // denominator is the dispersion at the concentration this view shows.
  const d = dispersionForView(row, view);
  const weight = weightForView(row, view);
  const salinity = salinityContribution(row, analysis, view);

  if (d.percent == null) {
    const why =
      d.status === 'incomparable-unit'
        ? `${d.basis}. No figure can be placed against this reading.`
        : [d.basis, d.caveat].filter(Boolean).join('. ');
    return (
      <td className="right dispersion">
        <span className="marker-off" title={why}>
          {d.status === 'incomparable-unit' ? 'not comparable' : 'not applicable'}
        </span>
      </td>
    );
  }

  const detail = [
    `Published dispersion ±${formatPercent(d.percent)}% — ${d.basis}${d.method ? `, by ${d.method}` : ''}.`,
    d.caveat,
    weight != null
      ? `This reading sits ${weight.toFixed(2)}x that dispersion from natural seawater, ` +
        `${view === 'normalized' ? 'rescaled to 35 PSU' : 'as the laboratory reported it'}.`
      : null,
    salinity
      ? `Gap from seawater: ${salinity.gapRawPercent.toFixed(2)}% on the laboratory's own numbers, ` +
        `${salinity.gapNormalizedPercent.toFixed(2)}% after rescaling — the correction ` +
        `${salinity.widened ? 'widened' : 'narrowed'} it by ${salinity.shiftPoints.toFixed(2)} points. ` +
        (salinity.share != null
          ? `That is ${Math.round(salinity.share * 100)}% of the gap shown. `
          : '') +
        'The same multiplier moves every conservative element alike, so this part says nothing about ' +
        'this element in particular.'
      : null,
    DISPERSION_ATTRIBUTION,
  ]
    .filter(Boolean)
    .join(' ');

  return (
    <td className="right dispersion" title={detail}>
      {weight != null ? (
        <span className="figure weight" data-weak={weight < 1}>
          {weight < 10 ? `${weight.toFixed(1)}×` : `${Math.round(weight)}×`}
        </span>
      ) : (
        <span className="weight-none">—</span>
      )}
      <span className="spread figure">
        {/*
         * The two bounds are not the same claim and must not share a symbol. Below the
         * lowest published level the real figure is worse, so the published one is a
         * genuine floor: "≥". Above the highest, the real figure is simply not published
         * and its direction is unknown, so the nearest one is an approximation: "≈".
         */}
        {d.status === 'below-published' ? '≥' : d.status === 'above-published' ? '≈' : '±'}
        {formatPercent(d.percent)}%
      </span>
      {/*
       * The gap before rescaling, on every conservative row in the normalised view.
       *
       * Two numbers rather than a percentage: a "share of the gap" breaks wherever the
       * correction pulls a value towards seawater instead of away, and on this fixture
       * that is four elements out of nine. The unrescaled gap is always defined, always
       * comparable with the one shown, and lets a reader see for themselves how much of
       * the result is the conversion.
       */}
      {salinity && (
        <span
          className="salinity-share"
          data-dominant={salinity.share != null && salinity.share >= 0.5}
        >
          {salinity.gapRawPercent.toFixed(2)}% unrescaled
        </span>
      )}
    </td>
  );
}

function formatPercent(n: number): string {
  return n >= 10 ? n.toFixed(0) : n >= 1 ? n.toFixed(1) : n.toFixed(2);
}

/**
 * Which of five states a row is in, under the active view.
 *
 * The old layout sorted by the laboratory's own chemical grouping, which put a reading
 * that moved and a reading that was never taken side by side in identical type. The
 * distinction that matters to a reader is not what kind of element it is — it is whether
 * the number can be trusted to say anything at all.
 */
type Bucket = 'standout' | 'unweighable' | 'quiet' | 'no-reference' | 'not-measured';

function bucketOf(row: Row, view: View): Bucket {
  if (row.status === 'not_measured' || row.status === 'below_detection') return 'not-measured';
  if (ratioFor(row, view) == null) return 'no-reference';
  const weight = weightForView(row, view);
  // On the scale, but no applicable dispersion is loaded. Kept out of "nothing to
  // report", because that would be a claim this data cannot support.
  if (weight == null) return 'unweighable';
  return weight >= 1 ? 'standout' : 'quiet';
}

/** The folded sections, in the order a reader would work down to them. */
const FOLDED: Array<{ id: Bucket; label: string; hint: string }> = [
  {
    id: 'quiet',
    label: 'Inside the applicable dispersion',
    hint: 'on the scale, with a same-laboratory dispersion large enough to contain the gap',
  },
  {
    id: 'unweighable',
    label: 'On the scale, no applicable dispersion',
    hint: 'a numerical gap is visible, but its resolvability is unknown',
  },
  {
    id: 'no-reference',
    label: 'No sourced seawater reference',
    hint: 'measured, but this project has no sourced natural-seawater value to place it against',
  },
  { id: 'not-measured', label: 'Not measured', hint: 'below the detection limit, or not run' },
];

/** How far off a salinity reading is assumed to be, for the sensitivity below. */
const SALINITY_PROBE_PSU = 0.25;

/**
 * What the normalised weights would be if the reported salinity were wrong.
 *
 * Only shown in the normalised view, because only there does the factor enter. It has to
 * be shown at all because the factor is a measured quantity with **no published
 * uncertainty** — salinity is the one parameter for which not even Oceamo publishes a
 * dispersion — and it multiplies every conservative element, so its error passes into
 * every weight above.
 *
 * A sensitivity, not an interval. The ±0.25 PSU is a probe chosen here, not a figure
 * derived from anything a laboratory published; there is nothing to derive one from.
 */
function SalinitySensitivity({ analysis, view }: { analysis: Analysis; view: View }) {
  if (view !== 'normalized' || !analysis.normalization.available) return null;

  const moved = analysis.rows
    .map((row) => ({
      row,
      weight: weightForView(row, 'normalized'),
      range: weightUnderSalinityError(row, analysis, SALINITY_PROBE_PSU),
    }))
    .filter((entry) => entry.weight != null && entry.range != null)
    // Same order as everything else on the page: what moved most, first.
    .sort((a, b) => b.weight! - a.weight!);

  if (moved.length === 0) return null;
  const salinity = analysis.normalization.salinityPsu!;

  return (
    <div className="sensitivity">
      <h3>What rests on the salinity reading</h3>
      <p>
        Every weight above is divided by a rescaling of{' '}
        <span className="figure">
          35 / {salinity.toFixed(2)} = {analysis.normalization.factor!.toFixed(4)}
        </span>
        . That factor is itself a measurement, and <strong>no laboratory publishes an uncertainty for
        salinity</strong> — not the one that produced this report, and not the one whose dispersion figures
        this page uses. So the factor has no known margin, and every conservative weight inherits that.
      </p>
      <p>
        If the salinity were off by <span className="figure">±{SALINITY_PROBE_PSU} PSU</span>, the weights
        would land here. A probe, chosen to show the sensitivity — not a confidence interval, and not
        derived from any published figure.
      </p>
      <ul className="sensitivity-list">
        {moved.map(({ row, weight, range }) => (
          <li key={row.symbol}>
            <span className="symbol figure">{row.symbol}</span>
            <span className="figure">
              {weight!.toFixed(2)}× → {range!.low.toFixed(2)}–{range!.high.toFixed(2)}×
            </span>
            {range!.low < 1 && weight! >= 1 && (
              <span className="crosses">crosses below 1× — the gap would be inside the dispersion</span>
            )}
          </li>
        ))}
      </ul>
    </div>
  );
}

/** One row of the readout. Extracted so both layouts render identically. */
function ReadoutRow({
  row,
  view,
  analysis,
}: {
  row: Row;
  view: View;
  analysis: Analysis;
}) {
  const ratio = ratioFor(row, view);
  const gapPercent = ratio != null ? Math.abs(ratio - 1) * 100 : null;

  return (
    <tr data-significant={(weightForView(row, view) ?? 0) >= 1}>
      <td className="symbol figure">{row.symbol}</td>
      <td className="name">
        {row.name}
        {view === 'normalized' && row.conservative && (
          <span className="scaled" title="rescaled to 35 PSU">
            {' '}
            ×{analysis.normalization.factor!.toFixed(3)}
          </span>
        )}
        {row.measurementFamily !== 'icp' && row.measurementFamily !== 'unknown' && (
          <span
            className="family"
            title={`${FAMILY_LABELS[row.measurementFamily]} — ${dispersionExclusionReason(row.symbol)}`}
          >
            {' '}
            {FAMILY_SHORT[row.measurementFamily]}
          </span>
        )}
      </td>
      <td className="value right">
        <Reading row={row} view={view} />
      </td>
      <td className="reference right figure">
        {row.referenceValue != null ? formatValue(row.referenceValue) : '—'}
      </td>
      <td>
        {ratio != null ? (
          <>
            <DeviationAxis ratio={ratio} />
            {/* The bar shows direction and scale; the number says how much. */}
            <span className="gap figure">
              {ratio < 1 ? '−' : '+'}
              {gapPercent! < 10 ? gapPercent!.toFixed(2) : gapPercent!.toFixed(0)}%
            </span>
          </>
        ) : (
          <span className="marker-off">{offScaleReasonText(row.offScale!)}</span>
        )}
      </td>
      <DispersionCell row={row} view={view} analysis={analysis} />
    </tr>
  );
}

/**
 * The answer to "what am I supposed to look at", before any table.
 *
 * Only readings whose gap exceeds the dispersion of their own measurement. On a typical
 * report that is a handful of rows out of forty-odd, and on many it will be none — which
 * is a result in itself and the most likely one.
 */
function Verdict({
  analysis,
  standout,
  assessable,
  view,
}: {
  analysis: Analysis;
  standout: Row[];
  assessable: number;
  view: View;
}) {
  if (assessable === 0) {
    return (
      <p className="verdict">
        <strong>No measurement-resolution verdict is available.</strong> {analysis.onScale} of{' '}
        {analysis.rows.length} readings can be placed against sourced natural seawater, but none has
        an applicable {analysis.lab.toUpperCase()}-specific dispersion in this project. Their
        numerical gaps remain visible; no other laboratory&rsquo;s precision is substituted.
      </p>
    );
  }
  if (standout.length === 0) {
    return (
      <p className="verdict">
        <strong>None of the {assessable} assessable readings sits outside its applicable dispersion.</strong>{' '}
        The remaining readings are unassessable, off the natural-seawater scale, or were not measured.
      </p>
    );
  }
  return (
    <p className="verdict">
      <strong>
        {standout.length} of {assessable} assessable readings sit outside their applicable dispersion
      </strong>
      :{' '}
      {standout.map((row, i) => (
        <span key={row.symbol}>
          {i > 0 && ', '}
          <span className="figure">
            {row.symbol} {weightForView(row, view)!.toFixed(1)}×
          </span>
        </span>
      ))}
      . Every other row remains available below, including those for which no resolution claim can be
      made.
    </p>
  );
}

/**
 * The readout.
 *
 * Organised by evidence outcome rather than by the laboratory's chemical grouping. Where
 * an applicable dispersion exists, the standout bucket is sorted by its ratio; where it
 * does not, the explicit "no applicable dispersion" bucket prevents numerical distance
 * from masquerading as analytical confidence. Nothing is dropped.
 */
function Readout({ analysis, view }: { analysis: Analysis; view: View }) {
  const [layout, setLayout] = useState<'weight' | 'group'>('weight');
  const [open, setOpen] = useState<ReadonlySet<Bucket>>(new Set());

  const buckets = useMemo<Map<Bucket, Row[]>>(() => {
    const map = new Map<Bucket, Row[]>();
    for (const row of analysis.rows) {
      const bucket = bucketOf(row, view);
      if (!map.has(bucket)) map.set(bucket, []);
      map.get(bucket)!.push(row);
    }
    const standout = (map.get('standout') ?? []).sort(
      (a, b) => weightForView(b, view)! - weightForView(a, view)!
    );
    map.set('standout', standout);
    return map;
  }, [analysis, view]);

  const standout = buckets.get('standout') ?? [];
  const assessable = standout.length + (buckets.get('quiet') ?? []).length;
  const toggle = (id: Bucket) =>
    setOpen((previous) => {
      const next = new Set(previous);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  const header = (
    <thead>
      <tr>
        <th scope="col">El.</th>
        <th scope="col" className="name-head">
          Element
        </th>
        {/*
         * The header names what the column actually holds. It said "Measured" over
         * rescaled numbers — the view banner disclosed it, the header contradicted it,
         * and a screenshot of the table carries the header.
         */}
        <th scope="col" className="right">
          {view === 'normalized' ? 'Normalised to 35 PSU' : 'Measured'}
        </th>
        <th scope="col" className="right reference-head">
          Seawater
        </th>
        <th scope="col">Distance from natural seawater</th>
        <th
          scope="col"
          className="right dispersion-head"
          title={analysis.lab === 'oceamo' ? DISPERSION_ATTRIBUTION : undefined}
        >
          Gap ÷ applicable dispersion
        </th>
      </tr>
    </thead>
  );

  return (
    <>
      <Verdict analysis={analysis} standout={standout} assessable={assessable} view={view} />

      <div className="readout-controls">
        <span>Order</span>
        <button type="button" data-active={layout === 'weight'} onClick={() => setLayout('weight')}>
          By evidence
        </button>
        <button type="button" data-active={layout === 'group'} onClick={() => setLayout('group')}>
          As the laboratory groups it
        </button>
      </div>

      <table className="readout">
        <caption>
          Each bar runs from natural seawater to the measured value. Only elements with a sourced
          seawater reference can be placed; the rest keep their value and say why they are off the
          scale. Dispersion is used only when it belongs to the laboratory and method that produced
          the reading; an external laboratory&rsquo;s precision is never substituted.
        </caption>
        {header}

        {layout === 'group' ? (
          GROUP_ORDER.filter((group) => analysis.rows.some((row) => row.group === group)).map((group) => (
            <tbody key={group}>
              <tr>
                <th scope="rowgroup" colSpan={6}>
                  {group}
                </th>
              </tr>
              {analysis.rows
                .filter((row) => row.group === group)
                .map((row) => (
                  <ReadoutRow key={row.symbol} row={row} view={view} analysis={analysis} />
                ))}
            </tbody>
          ))
        ) : (
          <>
            <tbody>
              {standout.length === 0 ? (
                <tr>
                  <td colSpan={6} className="empty">
                    No assessable reading above 1×. Open a section below to see the readings.
                  </td>
                </tr>
              ) : (
                standout.map((row) => (
                  <ReadoutRow key={row.symbol} row={row} view={view} analysis={analysis} />
                ))
              )}
            </tbody>

            {FOLDED.map(({ id, label, hint }) => {
              const rows = buckets.get(id) ?? [];
              if (rows.length === 0) return null;
              const isOpen = open.has(id);
              return (
                <tbody key={id} className="folded" data-open={isOpen}>
                  <tr>
                    <th scope="rowgroup" colSpan={6}>
                      <button type="button" onClick={() => toggle(id)} aria-expanded={isOpen}>
                        <span className="marker" aria-hidden="true">
                          {isOpen ? '−' : '+'}
                        </span>
                        {label}
                        <span className="count figure">{rows.length}</span>
                        <span className="hint">{hint}</span>
                      </button>
                    </th>
                  </tr>
                  {isOpen &&
                    rows.map((row) => (
                      <ReadoutRow key={row.symbol} row={row} view={view} analysis={analysis} />
                    ))}
                </tbody>
              );
            })}
          </>
        )}
      </table>
    </>
  );
}

/**
 * Which numbers are on screen, and why. Always visible — a reader who does not know
 * whether they are looking at raw or rescaled values cannot use either.
 */
function ViewBanner({
  analysis,
  view,
  onChange,
}: {
  analysis: Analysis;
  view: View;
  onChange: (view: View) => void;
}) {
  const [showSensitivity, setShowSensitivity] = useState(false);
  const { normalization } = analysis;

  if (!normalization.available) {
    return (
      <div className="viewbar" data-single="true">
        <p>
          Showing values <strong>as the laboratory reported them</strong>. They are not rescaled:{' '}
          {normalization.reason}.
        </p>
      </div>
    );
  }

  const salinity = normalization.salinityPsu!;
  return (
    <div className="viewbar">
      <div className="viewbar-choice" role="group" aria-label="Which values to show">
        <button type="button" data-active={view === 'normalized'} onClick={() => onChange('normalized')}>
          Normalised to 35 PSU
        </button>
        <button type="button" data-active={view === 'as-measured'} onClick={() => onChange('as-measured')}>
          As measured
        </button>
      </div>
      <p>
        {view === 'normalized' ? (
          <>
            Elements that follow salinity are scaled by{' '}
            <span className="figure">
              35 / {salinity.toFixed(2)} = {normalization.factor!.toFixed(3)}
            </span>
            . Nutrients, pollutants, trace elements and carbonate hardness are never scaled and read as
            measured.
          </>
        ) : (
          <>
            Raw laboratory values at{' '}
            <span className="figure">{salinity.toFixed(2)} PSU</span>. Every element that follows salinity
            is offset by the salinity itself, not by anything specific to that element.
          </>
        )}
        {/*
         * Reachable from the banner that introduces the factor, rather than parked below
         * forty rows of table. A reader questioning the rescaling is questioning it here.
         */}
        {view === 'normalized' && (
          <>
            {' '}
            <button
              type="button"
              className="inline-disclosure"
              onClick={() => setShowSensitivity((s) => !s)}
              aria-expanded={showSensitivity}
            >
              {showSensitivity ? 'Hide' : 'What rests on this factor'}
            </button>
          </>
        )}
      </p>
      {showSensitivity && <SalinitySensitivity analysis={analysis} view={view} />}
    </div>
  );
}

function ReportEvidence({ analysis }: { analysis: Analysis }) {
  const hasApplicablePrecision = analysis.lab === 'oceamo';

  return (
    <section className="report-evidence" aria-label="Evidence used for this readout">
      <h2>Evidence used for this readout</h2>
      <dl>
        <div>
          <dt>Measurements</dt>
          <dd>The uploaded {analysis.lab.toUpperCase()} report.</dd>
        </div>
        <div>
          <dt>Comparison baseline</dt>
          <dd>
            Sourced natural seawater at 35 PSU. Only parameters with a cited value appear on
            the scale.
          </dd>
        </div>
        <div>
          <dt>Measurement precision</dt>
          <dd>
            {hasApplicablePrecision
              ? 'Oceamo data may be used only for the same method at an exact published concentration. No interpolation or extrapolation.'
              : `No ${analysis.lab.toUpperCase()}-specific numerical series is loaded, so no resolution verdict is made.`}
          </dd>
        </div>
        <div>
          <dt>Excluded</dt>
          <dd>Other laboratories&rsquo; ranges and precision figures do not enter this readout.</dd>
        </div>
      </dl>
    </section>
  );
}

function BetaFeedback({
  analysis,
  waterType,
  salinityPsu,
}: {
  analysis: Analysis;
  waterType: string;
  salinityPsu: number | null;
}) {
  const [copyState, setCopyState] = useState<'idle' | 'copied' | 'failed'>('idle');
  const summary = useMemo(
    () => buildBetaSummary({ analysis, waterType, salinityPsu }),
    [analysis, waterType, salinityPsu]
  );

  async function copySummary() {
    try {
      await navigator.clipboard.writeText(summary);
      setCopyState('copied');
    } catch {
      setCopyState('failed');
    }
  }

  return (
    <section className="beta-feedback" aria-label="Anonymous beta feedback">
      <h2>Help test this reader</h2>
      <p>
        Copy a small diagnostic summary if you want to report a problem. It contains counts only —
        never the PDF, filename, user name, identifiers, dates or measurement values. Nothing is sent
        automatically.
      </p>
      <div className="beta-feedback-actions">
        <button type="button" className="reset" onClick={() => void copySummary()}>
          {copyState === 'copied' ? 'Anonymous summary copied' : 'Copy anonymous test summary'}
        </button>
        <span role="status" aria-live="polite">
          {copyState === 'failed' ? 'Could not copy. Your browser may block clipboard access.' : ''}
        </span>
      </div>
    </section>
  );
}

export function ReportReader() {
  const [state, setState] = useState<'idle' | 'reading' | 'done' | 'failed'>('idle');
  const [dragging, setDragging] = useState(false);
  const [result, setResult] = useState<ParseResponse | null>(null);
  const [view, setView] = useState<View | null>(null);
  const input = useRef<HTMLInputElement>(null);

  async function send(file: File) {
    setState('reading');
    setResult(null);
    setView(null);

    // Checked here as well as on the server. The host rejects an oversized body before any
    // of our code runs and answers with its own error page, so the only way the reader
    // gets a sentence written for them is to refuse before sending.
    if (file.size > MAX_UPLOAD_BYTES) {
      setResult({
        ok: false,
        message: `That file is ${(file.size / 1024 / 1024).toFixed(1)} MB. An ICP report is well under ${MAX_UPLOAD_BYTES / 1024 / 1024} MB — this is almost certainly not one.`,
      });
      setState('failed');
      return;
    }

    const body = new FormData();
    body.append('file', file);
    try {
      const response = await fetch('/api/parse', { method: 'POST', body });
      // A platform-level rejection is not JSON. Do not let it surface as a parse crash.
      const text = await response.text();
      let parsed: ParseResponse;
      try {
        parsed = JSON.parse(text) as ParseResponse;
      } catch {
        parsed = {
          ok: false,
          message:
            response.status === 413
              ? 'That file was too large to send.'
              : 'The server could not read that file, and did not say why.',
        };
      }
      setResult(parsed);
      setState(parsed.ok ? 'done' : 'failed');
    } catch {
      setResult({ ok: false, message: 'The report could not be sent for reading. Try again.' });
      setState('failed');
    }
  }

  function reset() {
    setState('idle');
    setResult(null);
    setView(null);
    if (input.current) input.current.value = '';
  }

  const busy = state === 'reading';

  return (
    <>
      {state !== 'done' && (
        <section className="intake">
          <button
            type="button"
            className="dropzone"
            data-dragging={dragging}
            data-busy={busy}
            disabled={busy}
            onClick={() => input.current?.click()}
            onDragOver={(event) => {
              event.preventDefault();
              setDragging(true);
            }}
            onDragLeave={() => setDragging(false)}
            onDrop={(event) => {
              event.preventDefault();
              setDragging(false);
              const file = event.dataTransfer.files[0];
              if (file) void send(file);
            }}
          >
            <strong>{busy ? 'Reading the report…' : 'Drop an ICP report here, or click to choose one'}</strong>
            <span>PDF only.</span>
          </button>
          <input
            ref={input}
            type="file"
            accept="application/pdf,.pdf"
            hidden
            onChange={(event) => {
              const file = event.target.files?.[0];
              if (file) void send(file);
            }}
          />
          <ul className="intake-notes">
            <li>PDF, under 4 MB. Read in memory, then discarded.</li>
          </ul>
        </section>
      )}

      {result && !result.ok && (
        <div className="notice" data-tone="fault">
          <h2>Not read</h2>
          <p>{result.message}</p>
          {result.unreadLab !== undefined && (
            <p>
              Adding a laboratory needs one thing: a real report in its format. If you are willing
              to send {result.unreadLab ? `this ${result.unreadLab} report` : 'this report'},{' '}
              <a href={reportSubmissionMailto(result.unreadLab ?? null)}>email it</a>. Nothing here
              collects it for you — no form, no upload, no storage.
            </p>
          )}
          {result.detail && result.unreadLab === undefined && (
            <p style={{ color: 'var(--ink-soft)' }}>{result.detail}</p>
          )}
          <button type="button" className="reset" onClick={reset}>
            Try another file
          </button>
        </div>
      )}

      {result?.ok &&
        result.reports.map((report, index) => {
          const rows = report.analysis.rows;
          const activeView: View = view ?? report.analysis.defaultView;

          return (
            <section key={report.reportId ?? index}>
              <dl className="specimen">
                <div>
                  <dt>Laboratory</dt>
                  <dd>{result.lab.toUpperCase()}</dd>
                </div>
                <div>
                  <dt>Sample date</dt>
                  <dd className="figure">{report.sampleDate ?? '—'}</dd>
                </div>
                <div>
                  <dt>Salinity</dt>
                  <dd className="figure">
                    {report.salinityPsu != null ? `${report.salinityPsu.toFixed(2)} PSU` : '—'}
                  </dd>
                </div>
                <div>
                  <dt>Water</dt>
                  <dd>{report.waterType === 'rodi' ? 'RO/DI' : 'Aquarium'}</dd>
                </div>
                <div>
                  <dt>{report.submissionId ? 'Submission' : 'Report'}</dt>
                  <dd className="figure">{report.submissionId ?? report.reportId ?? '—'}</dd>
                </div>
                <div>
                  <dt>On the scale</dt>
                  <dd className="figure">
                    {report.analysis.onScale} of {rows.length}
                  </dd>
                </div>
              </dl>

              {report.analysis.warnings.length > 0 && (
                <div className="notice">
                  <h2>What the reading could not settle</h2>
                  <ul>
                    {report.analysis.warnings.map((warning) => (
                      <li key={warning}>{warning}</li>
                    ))}
                  </ul>
                </div>
              )}

              <ReportEvidence analysis={report.analysis} />

              <ViewBanner analysis={report.analysis} view={activeView} onChange={setView} />

              <Readout analysis={report.analysis} view={activeView} />

              <DeviationLegend />

              <BetaFeedback
                analysis={report.analysis}
                waterType={report.waterType}
                salinityPsu={report.salinityPsu}
              />

              {report.analysis.lab === 'oceamo' ? (
                <p className="dispersion-note">
                  <strong>Gap ÷ applicable dispersion</strong>{' '}is how far this reading sits from
                  natural seawater, counted in multiples of the published same-laboratory spread at an
                  exact published concentration. No value is interpolated or extrapolated. Below 1× the
                  gap is smaller than that published scatter.{' '}
                  {DISPERSION_ATTRIBUTION} The figure is published as{' '}
                  <span className="figure">±X%</span> with no statement of what X is, so it is shown as
                  a magnitude and never as a confidence interval.
                </p>
              ) : (
                <p className="dispersion-note">
                  <strong>No {report.analysis.lab.toUpperCase()}-specific dispersion is loaded.</strong>{' '}
                  The distance from natural seawater is a numerical comparison only. Oceamo&rsquo;s
                  published precision belongs to Oceamo and is deliberately not used to judge this
                  report.
                </p>
              )}

              <button type="button" className="reset" onClick={reset}>
                Read another report
              </button>
            </section>
          );
        })}
    </>
  );
}
