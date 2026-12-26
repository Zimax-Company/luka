import React from 'react';

// Palette slots defined in globals.css (light + dark variants).
export const CHART_COLORS = [1, 2, 3, 4, 5, 6, 7, 8].map((i) => `var(--chart-${i})`);

export function chartColor(index: number): string {
  return CHART_COLORS[index % CHART_COLORS.length];
}

export interface DialSegment {
  value: number;
  color: string;
}

const SLOTS = 60;
const USED_MAX = 44;

// Radial "spoke" chart: each segment gets a run of spokes sized by its share,
// spoke length grows with the segment's value. An optional needle marks a
// 0..1 ratio clockwise from the top. Children are centred over the dial.
export function SpokeDial({
  segments,
  needle,
  size = 300,
  children,
}: {
  segments: DialSegment[];
  needle?: number;
  size?: number;
  children?: React.ReactNode;
}) {
  const c = size / 2;
  const rCore = size * 0.25;
  const rMin = rCore + size * 0.06;
  const rMax = size * 0.47;

  const live = segments.filter((s) => s.value > 0);
  const total = live.reduce((a, s) => a + s.value, 0);
  const max = live.reduce((a, s) => Math.max(a, s.value), 0);
  const used = Math.min(USED_MAX, 16 + live.length * 7);
  const spokes: { slot: number; len: number; color: string }[] = [];
  if (total > 0) {
    let slot = 0;
    for (const s of live) {
      const count = Math.max(1, Math.round((s.value / total) * used));
      for (let j = 0; j < count && slot < SLOTS; j++, slot++) {
        const wobble = [1, 0.78, 0.9, 0.7, 0.95, 0.82][j % 6];
        const strength = 0.35 + 0.65 * (s.value / max);
        spokes.push({ slot, len: (rMax - rMin) * strength * wobble, color: s.color });
      }
      slot += 1;
    }
  }

  const point = (slot: number, r: number) => {
    const a = ((slot / SLOTS) * 360 - 90) * (Math.PI / 180);
    return { x: c + r * Math.cos(a), y: c + r * Math.sin(a) };
  };

  let needleLine: { x1: number; y1: number; x2: number; y2: number } | null = null;
  if (needle != null && Number.isFinite(needle)) {
    const ratio = Math.max(0, Math.min(1, needle));
    const a = (ratio * 360 - 90) * (Math.PI / 180);
    needleLine = {
      x1: c + (rCore + 4) * Math.cos(a),
      y1: c + (rCore + 4) * Math.sin(a),
      x2: c + size * 0.5 * Math.cos(a),
      y2: c + size * 0.5 * Math.sin(a),
    };
  }

  return (
    <div className="relative mx-auto" style={{ width: size, height: size }}>
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} aria-hidden>
        <circle cx={c} cy={c} r={size * 0.49} fill="var(--card)" />
        {Array.from({ length: SLOTS }, (_, i) => {
          const a = point(i, rCore + 6);
          const b = point(i, rCore + 13);
          return (
            <line key={`t${i}`} x1={a.x} y1={a.y} x2={b.x} y2={b.y} stroke="var(--chart-track)" strokeWidth={3} strokeLinecap="round" />
          );
        })}
        {spokes.map((s) => {
          const a = point(s.slot, rMin);
          const b = point(s.slot, rMin + s.len);
          return (
            <line key={`s${s.slot}`} x1={a.x} y1={a.y} x2={b.x} y2={b.y} stroke={s.color} strokeWidth={size * 0.017} strokeLinecap="round" />
          );
        })}
        {needleLine && (
          <line {...needleLine} stroke="var(--foreground)" strokeWidth={size * 0.024} strokeLinecap="round" />
        )}
        <circle cx={c} cy={c} r={rCore} fill="var(--background)" />
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center pointer-events-none text-center">
        {children}
      </div>
    </div>
  );
}

// Small progress ring with the percentage inside and a caps label under it.
// A share as people read it: "45%" up to 200%, then a multiple ("2.5×",
// "10×") so a big overspend doesn't turn into "1001%". null → "—".
export function formatRatio(ratio: number | null | undefined): string {
  if (ratio == null || !Number.isFinite(ratio)) return '—';
  const r = Math.max(0, ratio);
  if (r < 2) return `${Math.round(r * 100)}%`;
  if (r >= 100) return '99×+';
  return r < 10 ? `${(Math.round(r * 10) / 10).toString()}×` : `${Math.round(r)}×`;
}

// Progress ring with the share inside. Past 100% the ring closes and switches
// to `overColor` (e.g. spending more than came in). `ratio: null` means there's
// nothing to compare against and shows an empty ring with "—".
export function RingStat({
  ratio,
  label,
  color,
  overColor,
  size = 64,
}: {
  ratio: number | null;
  label: string;
  color: string;
  overColor?: string;
  size?: number;
}) {
  const stroke = 5;
  const r = (size - stroke) / 2;
  const circ = 2 * Math.PI * r;
  const valid = ratio != null && Number.isFinite(ratio);
  const clamped = valid ? Math.max(0, Math.min(1, ratio)) : 0;
  const over = valid && ratio > 1 && !!overColor;
  const stroked = over ? overColor : color;
  return (
    <div className="flex flex-col items-center gap-2">
      <div className="relative" style={{ width: size, height: size }}>
        <svg width={size} height={size} className="-rotate-90" aria-hidden>
          <circle cx={size / 2} cy={size / 2} r={r} stroke="var(--chart-track)" strokeWidth={stroke} fill="none" />
          {clamped > 0 && (
            <circle
              cx={size / 2}
              cy={size / 2}
              r={r}
              stroke={stroked}
              strokeWidth={stroke}
              fill="none"
              strokeLinecap="round"
              strokeDasharray={clamped >= 1 ? undefined : `${circ * clamped} ${circ}`}
            />
          )}
        </svg>
        <span
          className="absolute inset-0 flex items-center justify-center text-sm font-bold"
          style={{ color: over ? overColor : 'var(--foreground)' }}
        >
          {formatRatio(ratio)}
        </span>
      </div>
      <span className="eyebrow" style={{ fontSize: 10 }}>{label}</span>
    </div>
  );
}
