type Row = { label: string; value: number };

const WIDTH = 640;
const HEIGHT = 160;
const GAP = 2; // surface gap between adjacent bars

/**
 * One-series bar chart: thin ink bars rounded at the data end, anchored to a recessive baseline,
 * a hover title per bar, and the same numbers as a table (identity never relies on the picture).
 */
export function BarChart({ title, rows, unit }: { title: string; rows: Row[]; unit: string }) {
  const max = Math.max(1, ...rows.map((r) => r.value));
  const total = rows.reduce((sum, r) => sum + r.value, 0);
  const peak = rows.reduce((best, r) => (r.value > best.value ? r : best), rows[0] ?? { label: "", value: 0 });
  const slot = WIDTH / Math.max(1, rows.length);
  const bar = Math.max(2, Math.min(28, slot - GAP));
  const summary = `${title}: ${total} ${unit} over ${rows.length} ${rows.length === 1 ? "day" : "days"}, peak ${peak.value} on ${peak.label}`;

  return (
    <figure className="flex flex-col gap-md">
      <svg
        role="img"
        aria-label={summary}
        viewBox={`0 0 ${WIDTH} ${HEIGHT + 1}`}
        preserveAspectRatio="none"
        className="h-40 w-full"
      >
        <line x1={0} x2={WIDTH} y1={HEIGHT} y2={HEIGHT} className="stroke-hairline" strokeWidth={1} />
        {rows.map((row, index) => {
          const height = (row.value / max) * (HEIGHT - 8);
          const x = index * slot + (slot - bar) / 2;
          return (
            <g key={row.label}>
              {/* A full-height transparent target, so the hover title is easy to reach. */}
              <rect x={index * slot} y={0} width={slot} height={HEIGHT} className="fill-transparent">
                <title>{`${row.label}: ${row.value} ${unit}`}</title>
              </rect>
              <rect
                data-bar=""
                x={x}
                y={HEIGHT - height}
                width={bar}
                height={height}
                rx={Math.min(4, bar / 2)}
                className="pointer-events-none fill-ink"
              >
                <title>{`${row.label}: ${row.value} ${unit}`}</title>
              </rect>
            </g>
          );
        })}
      </svg>
      <details className="text-sm text-charcoal">
        <summary className="cursor-pointer outline-none focus-visible:ring-3 focus-visible:ring-ring">Show as table</summary>
        <table aria-label={title} className="mt-sm w-full max-w-[420px] text-left text-sm">
          <thead>
            <tr className="border-b border-hairline">
              <th className="py-xs font-semibold text-ink">Day</th>
              <th className="py-xs text-right font-semibold text-ink">{unit[0].toUpperCase() + unit.slice(1)}</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.label} className="border-b border-hairline">
                <td className="py-xs">{row.label}</td>
                <td className="py-xs text-right font-mono">{row.value}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </details>
    </figure>
  );
}
