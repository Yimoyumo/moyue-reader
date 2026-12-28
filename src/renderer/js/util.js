export const $ = (selector, root = document) => root.querySelector(selector);
export const $$ = (selector, root = document) => Array.from(root.querySelectorAll(selector));

export function escapeHtml(value) {
  return String(value ?? '').replace(/[&<>"']/g, (ch) => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;',
  }[ch]));
}

export function escapeRegExp(value) {
  return String(value).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value));
}

export function debounce(fn, wait = 150) {
  let timer = null;
  const wrapped = (...args) => {
    clearTimeout(timer);
    timer = setTimeout(() => {
      timer = null;
      fn(...args);
    }, wait);
  };
  wrapped.cancel = () => {
    clearTimeout(timer);
    timer = null;
  };
  wrapped.flush = (...args) => {
    clearTimeout(timer);
    timer = null;
    fn(...args);
  };
  return wrapped;
}

export function hashString(str) {
  let hash = 2166136261;
  const text = String(str ?? '');
  for (let i = 0; i < text.length; i += 1) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

export function uid(prefix = 'id') {
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
}

export function padNumber(n, length = 2) {
  return String(n).padStart(length, '0');
}

/** Counts visible characters (whitespace excluded), the usual way Chinese novels are measured. */
export function countChars(text) {
  return String(text ?? '').replace(/\s+/g, '').length;
}

export function formatCount(n) {
  const value = Math.max(0, Number(n) || 0);
  if (value < 10000) return `${value.toLocaleString('zh-CN')} 字`;
  if (value < 1000000) {
    const wan = value / 10000;
    return `${wan >= 100 ? wan.toFixed(0) : wan.toFixed(1)} 万字`;
  }
  return `${(value / 10000).toFixed(0)} 万字`;
}

function startOfDay(ts) {
  const d = new Date(ts);
  d.setHours(0, 0, 0, 0);
  return d.getTime();
}

export function formatDate(ts) {
  if (!ts) return '';
  const now = Date.now();
  const diffDays = Math.round((startOfDay(now) - startOfDay(ts)) / 86400000);
  const d = new Date(ts);
  if (diffDays <= 0) {
    return `今天 ${padNumber(d.getHours())}:${padNumber(d.getMinutes())}`;
  }
  if (diffDays === 1) return '昨天';
  if (diffDays < 7) return `${diffDays} 天前`;
  if (d.getFullYear() === new Date(now).getFullYear()) {
    return `${d.getMonth() + 1} 月 ${d.getDate()} 日`;
  }
  return `${d.getFullYear()} 年 ${d.getMonth() + 1} 月 ${d.getDate()} 日`;
}

export function formatFullDate(ts) {
  if (!ts) return '';
  const d = new Date(ts);
  return `${d.getFullYear()}-${padNumber(d.getMonth() + 1)}-${padNumber(d.getDate())} ${padNumber(d.getHours())}:${padNumber(d.getMinutes())}`;
}

export function readingMinutes(chars) {
  return Math.max(1, Math.round((Number(chars) || 0) / 400));
}

export function icon(name, size = 18, className = '') {
  return `<svg class="icon ${className}" width="${size}" height="${size}" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><use href="#i-${name}"></use></svg>`;
}

export function nextFrame() {
  return new Promise((resolve) => requestAnimationFrame(() => resolve()));
}

export function wait(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
