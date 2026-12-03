import { SCALE_MAX_RATIO, SCALE_MIN_RATIO, isPinned, scalePosition } from '@/lib/analysis';

/**
 * The one thing the page is for: where this element sits relative to natural seawater.
 *
 * Natural seawater is the centre line. The bar runs from the centre to the measured
 * value, so its length is the distance and its side is the direction. A value beyond the
 * end of the axis is pinned there and marked, rather than drawn as if it were at the end.
 */
export function DeviationAxis({ ratio }: { ratio: number }) {
  const position = scalePosition(ratio);
  const centre = 0.5;
  const direction = ratio < 0.99 ? 'low' : ratio > 1.01 ? 'high' : 'none';
  const pinned = isPinned(ratio);

  const left = Math.min(position, centre);
  const width = Math.abs(position - centre);

  return (
    <div className="axis" role="img" aria-label={`${ratio.toFixed(2)} times natural seawater`}>
      <div className="axis-line" />
      <div className="axis-tick" style={{ left: `${scalePosition(0.75) * 100}%` }} />
      <div className="axis-tick" style={{ left: `${scalePosition(1.33) * 100}%` }} />
      <div className="axis-centre" style={{ left: '50%' }} />
      <div
        className="axis-bar"
        data-direction={direction}
        style={{ left: `${left * 100}%`, width: `${width * 100}%` }}
      />
      {pinned ? (
        <div
          className="axis-pin"
          data-direction={direction}
          style={{ left: `${position * 100}%` }}
          aria-hidden="true"
        >
          {ratio < 1 ? '◂' : '▸'}
        </div>
      ) : (
        <div className="axis-dot" data-direction={direction} style={{ left: `${position * 100}%` }} />
      )}
    </div>
  );
}

export function DeviationLegend() {
  return (
    <div className="axis-legend figure">
      <span>{`${SCALE_MIN_RATIO}x or less`}</span>
      <span>0.75x</span>
      <span>natural seawater</span>
      <span>1.33x</span>
      <span>{`${SCALE_MAX_RATIO}x or more`}</span>
    </div>
  );
}
