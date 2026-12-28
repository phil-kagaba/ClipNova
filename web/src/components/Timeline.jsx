import { useRef } from 'react';
import { fmtTimePrecise } from '../lib/format.js';

/**
 * Trim timeline: shows a window around the clip with transcript segment markers.
 * Drag the handles to change start/end, drag the body to move the clip, click to seek.
 */
export default function Timeline({ duration, start, end, current, segments = [], onChange, onSeek, onCommit }) {
  const ref = useRef();
  const pad = Math.max(15, (end - start) * 0.6);
  const v0 = Math.max(0, start - pad);
  const v1 = Math.min(duration || end + pad, end + pad);
  const span = Math.max(1, v1 - v0);
  const pct = (t) => ((t - v0) / span) * 100;

  const timeAt = (clientX) => {
    const r = ref.current.getBoundingClientRect();
    return v0 + Math.max(0, Math.min(1, (clientX - r.left) / r.width)) * span;
  };

  const drag = (kind) => (e) => {
    e.preventDefault();
    e.stopPropagation();
    const t0 = timeAt(e.clientX);
    const s0 = start;
    const e0 = end;
    const move = (ev) => {
      const t = timeAt(ev.clientX);
      if (kind === 'start') onChange(Math.min(Math.max(0, t), e0 - 3), e0);
      else if (kind === 'end') onChange(s0, Math.max(Math.min(t, duration || t), s0 + 3));
      else {
        const d = t - t0;
        const len = e0 - s0;
        const ns = Math.max(0, Math.min(s0 + d, (duration || e0 + d) - len));
        onChange(ns, ns + len);
      }
    };
    const up = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      onCommit?.();
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  };

  const nudge = (which, d) => {
    if (which === 'start') onChange(Math.max(0, Math.min(start + d, end - 3)), end);
    else onChange(start, Math.max(start + 3, Math.min(end + d, duration || end + d)));
    onCommit?.();
  };

  return (
    <div className="stack" style={{ gap: 8 }}>
      <div ref={ref} className="timeline" onPointerDown={(e) => onSeek(timeAt(e.clientX))} role="slider" aria-label="Clip timeline" aria-valuemin={0} aria-valuemax={duration} aria-valuenow={current}>
        {segments.filter((s) => s.end > v0 && s.start < v1).map((s, i) => (
          <div key={i} className="seg-mark" style={{ left: `${pct(s.start)}%`, width: `${pct(s.end) - pct(s.start)}%` }} title={s.text} />
        ))}
        <div className="sel" style={{ left: `${pct(start)}%`, width: `${pct(end) - pct(start)}%`, cursor: 'grab' }} onPointerDown={drag('move')} />
        <div className="handle" style={{ left: `calc(${pct(start)}% - 6px)`, borderRadius: '6px 0 0 6px' }} onPointerDown={drag('start')} aria-label="Trim start" />
        <div className="handle" style={{ left: `calc(${pct(end)}% - 6px)`, borderRadius: '0 6px 6px 0' }} onPointerDown={drag('end')} aria-label="Trim end" />
        <div className="playhead" style={{ left: `${pct(current)}%` }} />
      </div>
      <div className="row-between small">
        <div className="row" style={{ gap: 4 }}>
          <span className="muted">Start</span><span className="mono">{fmtTimePrecise(start)}</span>
          <button className="btn btn-sm btn-ghost" onClick={() => nudge('start', -0.5)} aria-label="Start earlier">−0.5s</button>
          <button className="btn btn-sm btn-ghost" onClick={() => nudge('start', 0.5)} aria-label="Start later">+0.5s</button>
        </div>
        <span className="badge">{(end - start).toFixed(1)}s</span>
        <div className="row" style={{ gap: 4 }}>
          <button className="btn btn-sm btn-ghost" onClick={() => nudge('end', -0.5)} aria-label="End earlier">−0.5s</button>
          <button className="btn btn-sm btn-ghost" onClick={() => nudge('end', 0.5)} aria-label="End later">+0.5s</button>
          <span className="muted">End</span><span className="mono">{fmtTimePrecise(end)}</span>
        </div>
      </div>
    </div>
  );
}
