import { forwardRef } from 'react';
import { ASPECTS, captionStyle } from '../lib/captionTemplates.js';
import { isHighlighted } from '../lib/captions.js';

/**
 * Live WYSIWYG preview: crops the source proxy with CSS using the exact same math as the FFmpeg
 * crop filter, and overlays captions / watermark / intro & outro cards styled like the ASS render.
 */
const PreviewFrame = forwardRef(function PreviewFrame({ src, srcW, srcH, edits, cues, t, clipDuration, height = 560, watermark, onLoaded }, ref) {
  const A = ASPECTS[edits.aspect] || 9 / 16;
  const frameH = A >= 1 ? Math.round(height * 0.62) : height;
  const frameW = Math.round(frameH * A);
  const W = srcW || 1280;
  const H = srcH || 720;
  const z = Math.max(1, edits.crop.zoom || 1);
  const cw = Math.min(W, H * A) / z;
  const ch = Math.min(H, W / A) / z;
  const x = (W - cw) * (edits.crop.x ?? 0.5);
  const y = (H - ch) * (edits.crop.y ?? 0.5);
  const s = frameW / cw;

  const c = edits.captions;
  const st = captionStyle(c);
  const k = frameW / 1080;
  const cue = c.enabled ? cues.find((q) => t >= q.start && t <= q.end + 0.05) : null;
  const pos = c.position === 'top' ? { top: '10%' } : c.position === 'middle' ? { top: '50%', transform: 'translateY(-50%)' } : { bottom: '14%' };
  const stroke = (st.outline || 0) * k * 2;
  const capStyle = {
    ...pos,
    fontFamily: `"${st.font}", Arial, sans-serif`,
    fontSize: Math.max(8, st.size * k),
    fontWeight: st.bold ? 800 : 500,
    color: st.color,
    WebkitTextStroke: stroke ? `${stroke}px #000` : undefined,
    paintOrder: 'stroke fill',
    textShadow: st.shadow ? `${st.shadow * k * 2}px ${st.shadow * k * 2}px 0 rgba(0,0,0,.8)` : undefined,
  };
  const fmt = (w) => (st.uppercase ? w.toUpperCase() : w);

  let words = null;
  if (cue) {
    if (st.karaoke && cue.words?.length) {
      words = cue.words.map((w, i) => {
        const next = cue.words[i + 1]?.start ?? cue.end;
        const on = t >= w.start && t < next;
        return <span key={i} className="cap-word" style={{ color: on ? st.highlightColor : undefined }}>{fmt(w.word)}</span>;
      });
    } else {
      words = cue.text.split(/\s+/).map((w, i) => (
        <span key={i} className="cap-word" style={{ color: isHighlighted(w, cue.highlights) ? st.highlightColor : undefined }}>{fmt(w)}</span>
      ));
    }
  }

  const mark = watermark || edits.branding.watermarkText;
  const markPos = { 'top-right': { top: 8, right: 10 }, 'top-left': { top: 8, left: 10 }, 'bottom-right': { bottom: 8, right: 10 }, 'bottom-left': { bottom: 8, left: 10 } }[edits.branding.watermarkPosition] || { top: 8, right: 10 };
  const introOn = edits.intro.text && t < (edits.intro.duration || 2);
  const outroOn = edits.outro.text && t > clipDuration - (edits.outro.duration || 2);

  return (
    <div className="frame" style={{ width: frameW, height: frameH }}>
      {src && (
        <video
          ref={ref} src={src} playsInline preload="auto" onLoadedMetadata={onLoaded}
          style={{ width: W * s, height: H * s, left: -x * s, top: -y * s }}
        />
      )}
      {cue && (
        <div className="cap-layer" style={capStyle}>
          {st.box ? <span style={{ background: 'rgba(0,0,0,.5)', padding: '0.1em 0.35em', borderRadius: 4, boxDecorationBreak: 'clone', WebkitBoxDecorationBreak: 'clone' }}>{words}</span> : words}
        </div>
      )}
      {mark && <div className="watermark" style={{ ...markPos, fontSize: Math.max(9, 34 * k) }}>{mark}</div>}
      {(introOn || outroOn) && <div className="card-overlay" style={{ fontSize: Math.max(12, 84 * k) }}>{introOn ? edits.intro.text : edits.outro.text}</div>}
    </div>
  );
});

export default PreviewFrame;
