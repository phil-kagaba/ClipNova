/* Mirrors server/src/services/video/captions.js so the live preview matches the burned-in render. */
export const CAPTION_TEMPLATES = {
  modern: { label: 'Modern', font: 'Arial', size: 64, color: '#FFFFFF', highlightColor: '#7C5CFF', outline: 4, shadow: 0, bold: true, uppercase: false, box: false, pop: true },
  bold: { label: 'Bold', font: 'Arial Black', size: 76, color: '#FFFFFF', highlightColor: '#FFD400', outline: 6, shadow: 2, bold: true, uppercase: true, box: false, pop: true },
  karaoke: { label: 'Karaoke', font: 'Arial', size: 68, color: '#FFFFFF', highlightColor: '#22D3EE', outline: 5, shadow: 0, bold: true, uppercase: false, box: false, karaoke: true },
  minimal: { label: 'Minimal', font: 'Arial', size: 52, color: '#FFFFFF', highlightColor: '#FFFFFF', outline: 0, shadow: 0, bold: false, uppercase: false, box: true },
  neon: { label: 'Neon', font: 'Arial', size: 66, color: '#F0ABFC', highlightColor: '#4ADE80', outline: 3, shadow: 3, bold: true, uppercase: true, box: false, pop: true },
};

export const FONTS = ['Arial', 'Arial Black', 'Verdana', 'Georgia', 'Impact', 'Trebuchet MS', 'Courier New'];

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

export function mergeEdits(e = {}) {
  e = e || {};
  return {
    ...DEFAULT_EDITS, ...e,
    crop: { ...DEFAULT_EDITS.crop, ...(e.crop || {}) },
    captions: { ...DEFAULT_EDITS.captions, ...(e.captions || {}) },
    audio: { ...DEFAULT_EDITS.audio, ...(e.audio || {}) },
    branding: { ...DEFAULT_EDITS.branding, ...(e.branding || {}) },
    intro: { ...DEFAULT_EDITS.intro, ...(e.intro || {}) },
    outro: { ...DEFAULT_EDITS.outro, ...(e.outro || {}) },
  };
}

/** Effective caption style = template + user overrides. */
export function captionStyle(c) {
  const t = CAPTION_TEMPLATES[c.template] || CAPTION_TEMPLATES.modern;
  const pick = (k) => (c[k] !== undefined && c[k] !== null && c[k] !== '' ? c[k] : t[k]);
  return { ...t, font: pick('font'), size: pick('size'), color: pick('color'), highlightColor: pick('highlightColor'), outline: pick('outline'), uppercase: pick('uppercase') };
}

export const ASPECTS = { '9:16': 9 / 16, '1:1': 1, '4:5': 4 / 5, '16:9': 16 / 9 };
