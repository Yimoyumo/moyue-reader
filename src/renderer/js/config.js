export const FONT_SIZE_MIN = 14;
export const FONT_SIZE_MAX = 32;
export const LINE_HEIGHT_MIN = 1.4;
export const LINE_HEIGHT_MAX = 2.4;

export const DEFAULT_SETTINGS = Object.freeze({
  theme: 'parchment',
  font: 'serif',
  fontSize: 20,
  lineHeight: 1.9,
  pageWidth: 760,
  mode: 'paged',
  indent: true,
});

export const THEMES = [
  { id: 'parchment', name: '羊皮纸', bg: '#f3ecdd', bg2: '#e5d8c2', ink: '#332b22', accent: '#b25731', dark: false },
  { id: 'almond', name: '晨雾白', bg: '#f5f2ec', bg2: '#e8e3d8', ink: '#2b2926', accent: '#3e6b5d', dark: false },
  { id: 'eye', name: '护眼绿', bg: '#dfe9d8', bg2: '#c9d9c0', ink: '#28362b', accent: '#4a7854', dark: false },
  { id: 'slate', name: '雾霭蓝', bg: '#e4e9ee', bg2: '#cfd8e0', ink: '#27313a', accent: '#3f6280', dark: false },
  { id: 'night', name: '夜读', bg: '#1b1f20', bg2: '#2b3132', ink: '#cbc5b8', accent: '#d79769', dark: true },
];

export const FONTS = [
  { id: 'serif', name: '宋体', family: 'var(--font-serif)' },
  { id: 'sans', name: '黑体', family: 'var(--font-ui)' },
  { id: 'kai', name: '楷体', family: 'var(--font-kai)' },
];

export const PAGE_WIDTHS = [
  { value: 640, label: '窄' },
  { value: 760, label: '适中' },
  { value: 900, label: '宽' },
];

function clampNumber(value, min, max, fallback) {
  const n = Number(value);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, n));
}

export function normalizeSettings(raw) {
  const src = raw && typeof raw === 'object' ? raw : {};
  const theme = THEMES.some((t) => t.id === src.theme) ? src.theme : DEFAULT_SETTINGS.theme;
  const font = FONTS.some((f) => f.id === src.font) ? src.font : DEFAULT_SETTINGS.font;
  let pageWidth = Number(src.pageWidth);
  if (!PAGE_WIDTHS.some((w) => w.value === pageWidth)) pageWidth = DEFAULT_SETTINGS.pageWidth;
  const lineHeight = Math.round(clampNumber(src.lineHeight, LINE_HEIGHT_MIN, LINE_HEIGHT_MAX, DEFAULT_SETTINGS.lineHeight) * 20) / 20;
  return {
    theme,
    font,
    fontSize: Math.round(clampNumber(src.fontSize, FONT_SIZE_MIN, FONT_SIZE_MAX, DEFAULT_SETTINGS.fontSize)),
    lineHeight,
    pageWidth,
    mode: src.mode === 'scroll' ? 'scroll' : 'paged',
    indent: src.indent === undefined ? DEFAULT_SETTINGS.indent : Boolean(src.indent),
  };
}
