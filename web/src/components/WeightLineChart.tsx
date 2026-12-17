import { useId, useState } from "react";


export interface WeightLineChartProps {
  label?: string;
  entries: Array<{date:string; weight_kg:number; user_id?:string}>;
}

const CHART_WIDTH = 300;
const CHART_HEIGHT = 132;
const PAD_LEFT = 42;
const PAD_RIGHT = 14;
const PAD_TOP = 16;
const PAD_BOTTOM = 24;

function formatShortDate(isoDate: string): string {
  const parts = isoDate.split("-");
  if (parts.length !== 3) return isoDate;
  const monthNames = [
    "Jan",
    "Feb",
    "Mar",
    "Apr",
    "May",
    "Jun",
    "Jul",
    "Aug",
    "Sep",
    "Oct",
    "Nov",
    "Dec",
  ];
  const monthIdx = Number(parts[1]) - 1;
  const day = Number(parts[2]);
  const monthLabel = monthNames[monthIdx] ?? parts[1];
  return `${day} ${monthLabel}`;
}

export function WeightLineChart({ entries, label = "Bodyweight" }: WeightLineChartProps) {
  const [cursor,setCursor] = useState<number>();
  const [showTable, setShowTable] = useState(false);
  const titleId = useId();
  const descId = useId();

  const sorted = [...entries].sort((a, b) => a.date.localeCompare(b.date));
  const weights = sorted.map((item) => item.weight_kg);
  const rawMin = Math.min(...weights);
  const rawMax = Math.max(...weights);
  const span = rawMax - rawMin;
  const minVal = span === 0 ? Math.max(0, rawMin - 1) : rawMin - Math.max(0.5, span * 0.15);
  const maxVal = span === 0 ? rawMax + 1 : rawMax + Math.max(0.5, span * 0.15);

  const plotWidth = CHART_WIDTH - PAD_LEFT - PAD_RIGHT;
  const plotHeight = CHART_HEIGHT - PAD_TOP - PAD_BOTTOM;

  const points = sorted.map((entry, idx) => {
    const xRatio = sorted.length === 1 ? 0.5 : idx / (sorted.length - 1);
    const yRatio = (entry.weight_kg - minVal) / (maxVal - minVal || 1);
    const x = PAD_LEFT + xRatio * plotWidth;
    const y = PAD_TOP + (1 - yRatio) * plotHeight;
    return {
      x: Number(x.toFixed(1)),
      y: Number(y.toFixed(1)),
      entry,
    };
  });

  const polylinePoints = points.map((p) => `${p.x},${p.y}`).join(" ");
  const areaPoints =
    points.length > 1
      ? `${points[0]?.x ?? PAD_LEFT},${PAD_TOP + plotHeight} ${polylinePoints} ${points[points.length - 1]?.x ?? PAD_LEFT + plotWidth},${PAD_TOP + plotHeight}`
      : "";

  const first = sorted[0];
  const latest = sorted[sorted.length - 1];
  const delta = first && latest ? Number((latest.weight_kg - first.weight_kg).toFixed(1)) : 0;
  const deltaText =
    delta === 0 ? "no change" : `${delta > 0 ? "+" : ""}${delta.toFixed(1)} kg`;

  const chartDescription = latest && first
    ? `${sorted.length} ${label.toLowerCase()} ${sorted.length === 1 ? "entry" : "entries"} from ${first.weight_kg.toFixed(1)} kg on ${first.date} to ${latest.weight_kg.toFixed(1)} kg on ${latest.date} (${deltaText}).`
    : "No bodyweight entries recorded.";

  return (
    <div className="flex flex-col gap-3">
      {latest ? (
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <div>
            <p className="text-xs font-extrabold uppercase tracking-wide text-ink/70">
              Latest weight
            </p>
            <p className="font-display text-2xl font-extrabold text-ink">
              {latest.weight_kg.toFixed(1)} kg
            </p>
          </div>
          {sorted.length > 1 && first ? (
            <span className="rounded-full bg-sky px-3 py-1 text-xs font-extrabold text-ink">
              {deltaText} since {formatShortDate(first.date)}
            </span>
          ) : (
            <span className="rounded-full bg-canvas px-3 py-1 text-xs font-bold text-ink/80">
              {formatShortDate(latest.date)}
            </span>
          )}
        </div>
      ) : null}

      <div className="rounded-2xl bg-canvas p-3">
        <svg
          viewBox={`0 0 ${CHART_WIDTH} ${CHART_HEIGHT}`}
          role="img"
          aria-labelledby={`${titleId} ${descId}`}
          className="trend h-36 w-full overflow-visible"
          onPointerMove={event => {
            const matrix = event.currentTarget.getScreenCTM();
            if (!matrix || !points.length) return;
            const x = new DOMPoint(event.clientX,event.clientY).matrixTransform(matrix.inverse()).x;
            setCursor(points.reduce((closest,point,index) =>
              Math.abs(point.x-x) < Math.abs((points[closest]?.x ?? 0)-x) ? index : closest,0));
          }}
          onPointerLeave={event => { if (event.pointerType === "mouse") setCursor(undefined); }}
        >
          <title id={titleId}>{label} trend chart</title>
          <desc id={descId}>{chartDescription}</desc>

          {/* Horizontal reference grid */}
          <line
            x1={PAD_LEFT}
            y1={PAD_TOP}
            x2={CHART_WIDTH - PAD_RIGHT}
            y2={PAD_TOP}
            stroke="#1B1433"
            strokeOpacity="0.12"
            strokeDasharray="3 3"
          />
          <line
            x1={PAD_LEFT}
            y1={PAD_TOP + plotHeight / 2}
            x2={CHART_WIDTH - PAD_RIGHT}
            y2={PAD_TOP + plotHeight / 2}
            stroke="#1B1433"
            strokeOpacity="0.1"
            strokeDasharray="3 3"
          />
          <line
            x1={PAD_LEFT}
            y1={PAD_TOP + plotHeight}
            x2={CHART_WIDTH - PAD_RIGHT}
            y2={PAD_TOP + plotHeight}
            stroke="#1B1433"
            strokeOpacity="0.16"
          />

          {/* Y-axis min / max labels */}
          <text
            x={PAD_LEFT - 6}
            y={PAD_TOP + 4}
            textAnchor="end"
            fill="#1B1433"
            fontSize="10"
            fontWeight="700"
          >
            {maxVal.toFixed(1)}
          </text>
          <text
            x={PAD_LEFT - 6}
            y={PAD_TOP + plotHeight + 3}
            textAnchor="end"
            fill="#1B1433"
            fontSize="10"
            fontWeight="700"
          >
            {minVal.toFixed(1)}
          </text>

          {/* Area fill under line */}
          {areaPoints ? (
            <polygon points={areaPoints} fill="#5B3DF5" fillOpacity="0.12" />
          ) : null}

          {/* Trend line */}
          {points.length > 1 ? (
            <polyline
              fill="none"
              stroke="#5B3DF5"
              strokeWidth="3"
              strokeLinecap="round"
              strokeLinejoin="round"
              pathLength={1} points={polylinePoints}
            />
          ) : null}

          {cursor !== undefined && points[cursor] && <line x1={points[cursor].x} x2={points[cursor].x} y1="10" y2="110" stroke="currentColor" strokeDasharray="3 3"/>}
          {/* Data points */}
          {points.map((pt) => (
            <g key={pt.entry.date}>
              <circle
                cx={pt.x}
                cy={pt.y}
                r={4.5}
                fill="#FFFFFF"
                stroke="#5B3DF5"
                strokeWidth="2.5"
              >
                <title>
                  {pt.entry.date}: {pt.entry.weight_kg.toFixed(1)} kg
                </title>
              </circle>
            </g>
          ))}

          {/* X-axis date labels */}
          {first ? (
            <text
              x={points.length === 1 ? points[0]?.x : PAD_LEFT}
              y={CHART_HEIGHT - 4}
              textAnchor={points.length === 1 ? "middle" : "start"}
              fill="#1B1433"
              fontSize="10"
              fontWeight="700"
            >
              {formatShortDate(first.date)}
            </text>
          ) : null}
          {sorted.length > 1 && latest ? (
            <text
              x={CHART_WIDTH - PAD_RIGHT}
              y={CHART_HEIGHT - 4}
              textAnchor="end"
              fill="#1B1433"
              fontSize="10"
              fontWeight="700"
            >
              {formatShortDate(latest.date)}
            </text>
          ) : null}
        </svg>
        {cursor !== undefined && sorted[cursor] && <output>{sorted[cursor].date} · {sorted[cursor].weight_kg} kg</output>}
        {sorted.length > 1 && <input type="range" className="chart-cursor" aria-label={label + " history point"} min={0} max={sorted.length-1} value={cursor ?? sorted.length-1} onChange={event => setCursor(Number(event.target.value))}/>}

        {sorted.length === 1 ? (
          <p className="mt-1 text-center text-xs font-semibold text-ink/75">
            Log one more weigh-in on another day to draw a trend line.
          </p>
        ) : null}
      </div>

      {/* Screen-reader accessible summary + toggleable visual data table */}
      <div className="flex items-center justify-between gap-2">
        <p className="text-xs font-semibold text-ink/75">
          Range: {rawMin.toFixed(1)}–{rawMax.toFixed(1)} kg ({sorted.length}{" "}
          {sorted.length === 1 ? "entry" : "entries"})
        </p>
        <button
          type="button"
          aria-expanded={showTable}
          onClick={() => setShowTable((prev) => !prev)}
          className="inline-flex min-h-[44px] cursor-pointer items-center rounded-full px-3 text-xs font-extrabold text-violet hover:bg-canvas focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-violet"
        >
          {showTable ? "Hide weight table" : "View weight table"}
        </button>
      </div>

      <div className={showTable ? "overflow-hidden rounded-2xl border-2 border-ink/10" : "sr-only"}>
        <table className="w-full text-left text-xs text-ink" aria-label={`${label} history table`}>
          <caption className="sr-only">{chartDescription}</caption>
          <thead className="bg-canvas font-extrabold">
            <tr>
              <th scope="col" className="px-3 py-2">
                Date
              </th>
              <th scope="col" className="px-3 py-2 text-right">
                Weight
              </th>
            </tr>
          </thead>
          <tbody className="divide-y divide-ink/10 bg-white font-semibold">
            {[...sorted].reverse().map((row) => (
              <tr key={row.date}>
                <td className="px-3 py-2">{row.date}</td>
                <td className="px-3 py-2 text-right">{row.weight_kg.toFixed(1)} kg</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
