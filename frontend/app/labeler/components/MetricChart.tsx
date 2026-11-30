"use client";

import type React from "react";
import { useEffect, useRef, useState } from "react";

export type Series = { key: string; label: string; color: string; values: (number | null)[] };

type Props = {
  title: string;
  epochs: number[];
  totalEpochs: number;
  series: Series[];
  /** Fixed y-range (e.g. 0–1 for scores); omitted = from the data, starting at 0. */
  yMax?: number;
  format: (v: number) => string;
};

const HEIGHT = 190;
const PAD = { top: 12, right: 74, bottom: 24, left: 38 };

export function MetricChart({ title, epochs, totalEpochs, series, yMax, format }: Props) {
  const wrapRef = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(520);
  const [hover, setHover] = useState<number | null>(null);

  useEffect(() => {
    const el = wrapRef.current;
    if (!el) return;
    const ro = new ResizeObserver(([entry]) => setWidth(Math.max(240, entry.contentRect.width)));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const plotW = width - PAD.left - PAD.right;
  const plotH = HEIGHT - PAD.top - PAD.bottom;
  const xMax = Math.max(totalEpochs, epochs[epochs.length - 1] ?? 1, 1);
  const allValues = series.flatMap((s) => s.values.filter((v): v is number => v !== null));
  const top = yMax ?? niceCeil(Math.max(...allValues, 0.0001));
  const x = (epoch: number) => PAD.left + (epoch / xMax) * plotW;
  const y = (v: number) => PAD.top + plotH - (v / top) * plotH;
  const yTicks = [0, 0.25, 0.5, 0.75, 1].map((f) => f * top);
  const xTicks = Array.from(new Set([1, Math.round(xMax / 2), xMax])).filter((t) => t >= 1);

  // Direct labels at the end of each line, nudged apart if they would overlap.
  const ends = series
    .map((s) => {
      const lastIdx = lastIndexWithValue(s.values);
      return lastIdx < 0 ? null : { s, idx: lastIdx, v: s.values[lastIdx] as number, ly: y(s.values[lastIdx] as number) };
    })
    .filter((e): e is NonNullable<typeof e> => e !== null)
    .sort((a, b) => a.ly - b.ly);
  for (let i = 1; i < ends.length; i += 1) {
    if (ends[i].ly - ends[i - 1].ly < 13) ends[i].ly = ends[i - 1].ly + 13;
  }

  const onMove = (e: React.MouseEvent<SVGRectElement>) => {
    if (epochs.length === 0) return;
    const rect = (e.currentTarget as SVGRectElement).getBoundingClientRect();
    const epoch = ((e.clientX - rect.left) / rect.width) * xMax;
    let best = 0;
    for (let i = 1; i < epochs.length; i += 1) if (Math.abs(epochs[i] - epoch) < Math.abs(epochs[best] - epoch)) best = i;
    setHover(best);
  };

  return (
    <div className="chart">
      <div className="chart__head">
        <span className="chart__title">{title}</span>
        <span className="legend">
          {series.map((s) => (
            <span key={s.key} className="legend__item">
              <span className="legend__line" style={{ background: s.color }} />
              {s.label}
            </span>
          ))}
        </span>
      </div>
      <div ref={wrapRef} style={{ position: "relative" }}>
        <svg width={width} height={HEIGHT} role="img" aria-label={`${title} by epoch`}>
          <g className="grid">
            {yTicks.map((t) => (
              <line key={t} x1={PAD.left} x2={PAD.left + plotW} y1={y(t)} y2={y(t)} />
            ))}
          </g>
          <g className="axis">
            {yTicks.map((t) => (
              <text key={t} x={PAD.left - 8} y={y(t) + 3.5} textAnchor="end">
                {format(t)}
              </text>
            ))}
            {xTicks.map((t) => (
              <text key={t} x={x(t)} y={HEIGHT - 6} textAnchor="middle">
                {t}
              </text>
            ))}
          </g>
          {series.map((s) => (
            <path key={s.key} d={linePath(epochs, s.values, x, y)} fill="none" stroke={s.color} strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />
          ))}
          {ends.map(({ s, idx, v, ly }) => (
            <g key={s.key}>
              <circle cx={x(epochs[idx])} cy={y(v)} r={4} fill={s.color} stroke="var(--panel-2)" strokeWidth={2} />
              <text x={PAD.left + plotW + 8} y={ly + 4} fill="var(--text-2)" fontSize={11} fontFamily="var(--font-mono)">
                {format(v)}
              </text>
            </g>
          ))}
          {hover !== null && epochs[hover] !== undefined && (
            <g>
              <line x1={x(epochs[hover])} x2={x(epochs[hover])} y1={PAD.top} y2={PAD.top + plotH} stroke="var(--line-2)" strokeDasharray="3 3" />
              {series.map((s) =>
                s.values[hover] === null || s.values[hover] === undefined ? null : (
                  <circle key={s.key} cx={x(epochs[hover])} cy={y(s.values[hover] as number)} r={4} fill={s.color} stroke="var(--panel-2)" strokeWidth={2} />
                )
              )}
            </g>
          )}
          <rect
            x={PAD.left}
            y={PAD.top}
            width={plotW}
            height={plotH}
            fill="transparent"
            onMouseMove={onMove}
            onMouseLeave={() => setHover(null)}
          />
        </svg>
        {hover !== null && epochs[hover] !== undefined && (
          <div
            className="chart__tooltip"
            style={{
              left: Math.min(x(epochs[hover]) + 10, width - 150),
              top: PAD.top
            }}
          >
            <div className="faint" style={{ marginBottom: 4 }}>
              Epoch <span className="num">{epochs[hover]}</span>
            </div>
            {series.map((s) => (
              <div key={s.key} className="chart__tooltip-row">
                <span className="legend__line" style={{ background: s.color }} />
                {s.label}
                <span className="num">{s.values[hover] === null ? "–" : format(s.values[hover] as number)}</span>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

function lastIndexWithValue(values: (number | null)[]): number {
  for (let i = values.length - 1; i >= 0; i -= 1) if (values[i] !== null) return i;
  return -1;
}

function linePath(epochs: number[], values: (number | null)[], x: (e: number) => number, y: (v: number) => number): string {
  let d = "";
  let pen = false;
  values.forEach((v, i) => {
    if (v === null) {
      pen = false;
      return;
    }
    d += `${pen ? "L" : "M"}${x(epochs[i]).toFixed(1)},${y(v).toFixed(1)}`;
    pen = true;
  });
  return d;
}

function niceCeil(v: number): number {
  const exp = Math.pow(10, Math.floor(Math.log10(v)));
  const n = v / exp;
  const step = n <= 1 ? 1 : n <= 2 ? 2 : n <= 2.5 ? 2.5 : n <= 5 ? 5 : 10;
  return step * exp;
}
