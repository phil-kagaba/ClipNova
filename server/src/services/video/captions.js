/**
 * Caption styling → Advanced SubStation Alpha (.ass) file, burned in with FFmpeg's libass.
 * The same template definitions are mirrored in web/src/lib/captionTemplates.js for the live preview.
 */

export const CAPTION_TEMPLATES = {
  modern: { font: 'Arial', size: 64, color: '#FFFFFF', highlightColor: '#7C5CFF', outline: 4, shadow: 0, bold: true, uppercase: false, box: false, pop: true },
  bold: { font: 'Arial Black', size: 76, color: '#FFFFFF', highlightColor: '#FFD400', outline: 6, shadow: 2, bold: true, uppercase: true, box: false, pop: true },
  karaoke: { font: 'Arial', size: 68, color: '#FFFFFF', highlightColor: '#22D3EE', outline: 5, shadow: 0, bold: true, uppercase: false, box: false, pop: false, karaoke: true },
  minimal: { font: 'Arial', size: 52, color: '#FFFFFF', highlightColor: '#FFFFFF', outline: 0, shadow: 0, bold: false, uppercase: false, box: true, pop: false },
  neon: { font: 'Arial', size: 66, color: '#F0ABFC', highlightColor: '#4ADE80', outline: 3, shadow: 3, bold: true, uppercase: true, box: false, pop: true },
};

export const DEFAULT_EDITS = {
  aspect: '9:16',
  crop: { mode: 'center', x: 0.5, y: 0.5, zoom: 1 },
  captions: { enabled: true, template: 'modern', position: 'bottom', maxWords: 4 },
  audio: { enhance: true, denoise: true, normalize: true, music: null },
  branding: { watermarkText: '', watermarkPosition: 'top-right' },
  intro: { text: '', duration: 2 },
  outro: { text: '', duration: 2 },
  transition: 'fade',
};

export function mergeEdits(edits = {}) {
  const e = edits || {};
  return {
    ...DEFAULT_EDITS,
    ...e,
    crop: { ...DEFAULT_EDITS.crop, ...(e.crop || {}) },
    captions: { ...DEFAULT_EDITS.captions, ...(e.captions || {}) },
    audio: { ...DEFAULT_EDITS.audio, ...(e.audio || {}) },
    branding: { ...DEFAULT_EDITS.branding, ...(e.branding || {}) },
    intro: { ...DEFAULT_EDITS.intro, ...(e.intro || {}) },
    outro: { ...DEFAULT_EDITS.outro, ...(e.outro || {}) },
  };
}

/** '#RRGGBB' → '&H00BBGGRR' (ASS colour, alpha 00 = opaque) */
export function assColor(hex, alpha = '00') {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex || '');
  const h = m ? m[1] : 'FFFFFF';
  return `&H${alpha}${h.slice(4, 6)}${h.slice(2, 4)}${h.slice(0, 2)}`.toUpperCase();
}

const assTime = (sec) => {
  const s = Math.max(0, sec);
  const cs = Math.round((s % 1) * 100);
  return `${Math.floor(s / 3600)}:${String(Math.floor((s % 3600) / 60)).padStart(2, '0')}:${String(Math.floor(s % 60)).padStart(2, '0')}.${String(cs).padStart(2, '0')}`;
};

const escapeAss = (t) => String(t).replace(/\\/g, '\\\\').replace(/\{/g, '(').replace(/\}/g, ')').replace(/\n/g, '\\N');
const norm = (w) => w.toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');

/**
 * @param {object} opts
 * @param {number} opts.width  output width
 * @param {number} opts.height output height
 * @param {Array}  opts.cues   [{start,end,text,words?,highlights?}] relative to clip start
 * @param {object} opts.edits  merged edits
 * @param {number} opts.duration clip duration
 * @param {string} [opts.watermark] forced watermark text (free plan)
 */
export function buildAss({ width, height, cues, edits, duration, watermark }) {
  const c = edits.captions;
  const t = { ...CAPTION_TEMPLATES[c.template] || CAPTION_TEMPLATES.modern, ...pick(c, ['font', 'size', 'color', 'highlightColor', 'outline', 'uppercase']) };
  const scale = width / 1080; // template sizes are authored for 1080-wide output
  const size = Math.round((t.size || 64) * scale);
  const align = { top: 8, middle: 5, bottom: 2 }[c.position] || 2;
  const marginV = Math.round((c.position === 'bottom' ? height * 0.14 : c.position === 'top' ? height * 0.1 : 0));
  const borderStyle = t.box ? 3 : 1;
  const backColour = t.box ? '&H80000000' : '&H00000000';

  const lines = [
    '[Script Info]', 'ScriptType: v4.00+', `PlayResX: ${width}`, `PlayResY: ${height}`, 'WrapStyle: 0', 'ScaledBorderAndShadow: yes', '',
    '[V4+ Styles]',
    'Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding',
    `Style: Caption,${t.font},${size},${assColor(t.color)},${assColor(t.highlightColor)},&H00000000,${backColour},${t.bold ? -1 : 0},0,0,0,100,100,0,0,${borderStyle},${Math.round((t.outline || 0) * scale)},${Math.round((t.shadow || 0) * scale)},${align},${Math.round(60 * scale)},${Math.round(60 * scale)},${marginV},1`,
    `Style: Mark,Arial,${Math.round(34 * scale)},&H40FFFFFF,&H00FFFFFF,&H80000000,&H00000000,-1,0,0,0,100,100,0,0,1,${Math.max(1, Math.round(2 * scale))},0,9,${Math.round(40 * scale)},${Math.round(40 * scale)},${Math.round(40 * scale)},1`,
    `Style: Card,Arial,${Math.round(84 * scale)},&H00FFFFFF,&H00FFFFFF,&H00000000,&HA0000000,-1,0,0,0,100,100,0,0,3,${Math.round(24 * scale)},0,5,${Math.round(80 * scale)},${Math.round(80 * scale)},0,1`,
    '',
    '[Events]',
    'Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text',
  ];

  if (c.enabled) {
    const hl = c.highlightColor || t.highlightColor;
    for (const cue of cues) {
      const fmt = (w) => (t.uppercase ? w.toUpperCase() : w);
      const hlSet = new Set((cue.highlights || []).map(norm));
      if (t.karaoke && cue.words?.length) {
        // one event per spoken word: the active word is coloured
        cue.words.forEach((w, i) => {
          const end = i < cue.words.length - 1 ? cue.words[i + 1].start : cue.end;
          const text = cue.words
            .map((x, k) => (k === i ? `{\\c${assColor(hl)}}${escapeAss(fmt(x.word))}{\\r}` : escapeAss(fmt(x.word))))
            .join(' ');
          lines.push(`Dialogue: 0,${assTime(w.start)},${assTime(end)},Caption,,0,0,0,,${text}`);
        });
      } else {
        const words = cue.text.split(/\s+/).map((w) => (hlSet.has(norm(w)) ? `{\\c${assColor(hl)}}${escapeAss(fmt(w))}{\\r}` : escapeAss(fmt(w))));
        const anim = t.pop ? '{\\fscx85\\fscy85\\t(0,120,\\fscx100\\fscy100)}' : '';
        lines.push(`Dialogue: 0,${assTime(cue.start)},${assTime(cue.end)},Caption,,0,0,0,,${anim}${words.join(' ')}`);
      }
    }
  }

  const mark = watermark || edits.branding?.watermarkText;
  if (mark) {
    const pos = { 'top-right': 9, 'top-left': 7, 'bottom-right': 3, 'bottom-left': 1 }[edits.branding?.watermarkPosition] || 9;
    lines.push(`Dialogue: 1,${assTime(0)},${assTime(duration)},Mark,,0,0,0,,{\\an${pos}}${escapeAss(mark)}`);
  }
  if (edits.intro?.text) {
    lines.push(`Dialogue: 2,${assTime(0)},${assTime(Math.min(edits.intro.duration || 2, duration))},Card,,0,0,0,,{\\fad(150,250)}${escapeAss(edits.intro.text)}`);
  }
  if (edits.outro?.text) {
    const d = Math.min(edits.outro.duration || 2, duration);
    lines.push(`Dialogue: 2,${assTime(duration - d)},${assTime(duration)},Card,,0,0,0,,{\\fad(250,150)}${escapeAss(edits.outro.text)}`);
  }
  return `${lines.join('\n')}\n`;
}

function pick(obj, keys) {
  const out = {};
  for (const k of keys) if (obj?.[k] !== undefined && obj[k] !== null && obj[k] !== '') out[k] = obj[k];
  return out;
}
