import { escapeHtml, hashString } from './util.js';

export const COVER_PALETTES = [
  { id: 'jade', from: '#2c5d4c', to: '#143329', ink: '#f7f0df', accent: '#e4c28a' },
  { id: 'cinnabar', from: '#b55337', to: '#782d1f', ink: '#fcf1de', accent: '#f3d3a2' },
  { id: 'indigo', from: '#36597f', to: '#1b2e4b', ink: '#f5efe3', accent: '#e7cb9a' },
  { id: 'ochre', from: '#b68947', to: '#7c5927', ink: '#fcf4e3', accent: '#f8e6c0' },
  { id: 'plum', from: '#6b405e', to: '#3c2038', ink: '#f9eee1', accent: '#f0cab2' },
  { id: 'slate', from: '#475a61', to: '#233136', ink: '#f3efe5', accent: '#d8c6a4' },
  { id: 'moss', from: '#5b6c3f', to: '#334022', ink: '#f7f1dd', accent: '#e8d390' },
  { id: 'ink', from: '#393735', to: '#1b1a19', ink: '#f1e9d9', accent: '#cfa978' },
];

const PATTERNS = {
  peaks: `
    <circle cx="128" cy="78" r="30" fill="currentColor" opacity=".2"/>
    <path d="M-12 208 L30 156 L56 182 L92 126 L130 184 L156 150 L194 208 Z" fill="currentColor" opacity=".24"/>
    <path d="M-12 234 L40 190 L74 216 L112 170 L150 216 L194 184 L194 264 L-12 264 Z" fill="currentColor" opacity=".32"/>
    <path d="M22 236 C44 224 64 232 86 226 C106 220 128 236 154 226 C166 221 176 224 184 228" fill="none" stroke="currentColor" stroke-width="1.4" opacity=".5"/>
    <path d="M-12 252 C18 240 46 248 74 242 C102 236 130 252 158 244 C172 240 182 244 194 246 L194 264 L-12 264 Z" fill="currentColor" opacity=".42"/>
  `,
  moon: `
    <circle cx="122" cy="96" r="44" fill="currentColor" opacity=".18"/>
    <circle cx="122" cy="96" r="44" fill="none" stroke="currentColor" stroke-width="1" opacity=".38"/>
    <path d="M-10 186 C18 172 42 180 64 172 C88 164 108 178 134 170 C154 164 172 170 194 164 L194 184 C172 190 152 184 132 190 C108 198 86 184 64 192 C42 200 18 190 -10 204 Z" fill="currentColor" opacity=".24"/>
    <path d="M-10 214 C22 200 50 210 78 200 C102 192 128 204 152 196 C168 190 182 194 194 190 L194 210 C174 216 156 210 134 218 C108 226 84 212 58 222 C34 230 12 220 -10 232 Z" fill="currentColor" opacity=".32"/>
    <path d="M12 128 C30 122 42 128 58 124 C70 121 80 124 90 122 M98 146 C118 140 134 146 152 142 C162 140 170 142 178 140" fill="none" stroke="currentColor" stroke-width="1.4" opacity=".42" stroke-linecap="round"/>
    <path d="M-10 248 C26 238 54 246 84 240 C114 234 144 248 174 240 L194 238 L194 264 L-10 264 Z" fill="currentColor" opacity=".4"/>
  `,
  waves: `
    <g fill="none" stroke="currentColor" stroke-linecap="round">
      <path d="M-8 164 C16 148 36 148 58 164 C80 180 100 180 122 164 C144 148 164 148 188 164" stroke-width="1.5" opacity=".42"/>
      <path d="M-8 184 C16 168 36 168 58 184 C80 200 100 200 122 184 C144 168 164 168 188 184" stroke-width="1.6" opacity=".5"/>
      <path d="M-8 204 C16 188 36 188 58 204 C80 220 100 220 122 204 C144 188 164 188 188 204" stroke-width="1.7" opacity=".58"/>
      <path d="M-8 224 C16 208 36 208 58 224 C80 240 100 240 122 224 C144 208 164 208 188 224" stroke-width="1.8" opacity=".66"/>
      <path d="M-8 244 C16 228 36 228 58 244 C80 260 100 260 122 244 C144 228 164 228 188 244" stroke-width="2" opacity=".72"/>
    </g>
    <circle cx="132" cy="94" r="26" fill="currentColor" opacity=".2"/>
  `,
  bamboo: `
    <g fill="none" stroke="currentColor" stroke-linecap="round">
      <path d="M44 264 C46 210 44 160 48 104" stroke-width="4.2" opacity=".5"/>
      <path d="M74 264 C72 220 76 182 72 136" stroke-width="3.2" opacity=".4"/>
      <path d="M154 264 C152 222 156 192 152 150" stroke-width="3.6" opacity=".42"/>
      <path d="M43 214 H49 M45 172 H50 M46 132 H51 M73 220 H77 M73 188 H76 M153 230 H157 M153 198 H156" stroke-width="1.6" opacity=".55"/>
      <path d="M48 138 C64 126 84 124 102 132 C84 140 66 144 48 138 Z" fill="currentColor" opacity=".4" stroke="none"/>
      <path d="M48 140 C60 154 62 170 56 186 C48 170 46 154 48 140 Z" fill="currentColor" opacity=".34" stroke="none"/>
      <path d="M72 168 C88 156 106 154 122 162 C104 170 88 174 72 168 Z" fill="currentColor" opacity=".36" stroke="none"/>
      <path d="M73 170 C84 184 84 198 78 214 C70 198 70 182 73 170 Z" fill="currentColor" opacity=".3" stroke="none"/>
      <path d="M152 184 C168 172 180 172 190 176 C178 184 166 188 152 184 Z" fill="currentColor" opacity=".38" stroke="none"/>
      <path d="M152 160 C140 150 128 148 116 152 C128 160 140 164 152 160 Z" fill="currentColor" opacity=".32" stroke="none"/>
    </g>
  `,
  plum: `
    <g fill="none" stroke="currentColor" stroke-linecap="round">
      <path d="M-8 232 C30 214 54 190 78 168 C102 146 128 132 164 112 C176 105 186 96 194 86" stroke-width="3.4" opacity=".5"/>
      <path d="M96 154 C106 162 116 174 124 190 M134 132 C140 122 150 116 164 114 M62 184 C60 170 62 158 70 146" stroke-width="2" opacity=".42"/>
    </g>
    <g fill="currentColor" opacity=".62">
      <circle cx="70" cy="146" r="5"/><circle cx="62" cy="138" r="3.6"/><circle cx="77" cy="138" r="3.4"/><circle cx="68" cy="132" r="3"/>
      <circle cx="126" cy="190" r="5.2"/><circle cx="118" cy="182" r="3.5"/><circle cx="132" cy="181" r="3.4"/><circle cx="124" cy="198" r="3"/>
      <circle cx="166" cy="112" r="4.6"/><circle cx="160" cy="104" r="3.1"/><circle cx="172" cy="104" r="3.1"/>
      <circle cx="44" cy="206" r="3.4"/><circle cx="38" cy="212" r="2.4"/>
    </g>
    <circle cx="42" cy="84" r="28" fill="currentColor" opacity=".14"/>
  `,
  rain: `
    <circle cx="128" cy="82" r="28" fill="currentColor" opacity=".18"/>
    <g fill="none" stroke="currentColor" stroke-linecap="round">
      <path d="M24 120 L12 154 M50 132 L36 172 M80 118 L68 152 M112 138 L98 178 M144 122 L132 160 M174 134 L162 170" stroke-width="1.5" opacity=".38"/>
      <path d="M-10 238 C24 224 54 232 84 226 C114 220 144 234 176 226 L194 224 L194 264 L-10 264 Z" fill="currentColor" opacity=".32" stroke="none"/>
      <path d="M-10 256 C26 244 58 252 92 246 C124 240 152 254 176 248 L194 246 L194 264 L-10 264 Z" fill="currentColor" opacity=".4" stroke="none"/>
      <path d="M26 206 C40 200 52 202 66 198 M104 206 C122 200 136 202 154 196" stroke-width="1.3" opacity=".36"/>
    </g>
  `,
};

const PATTERN_NAMES = Object.keys(PATTERNS);

export function coverTheme(book) {
  const seed = hashString(`${book?.id || ''}|${book?.title || ''}|${book?.author || ''}`);
  const palette = COVER_PALETTES[seed % COVER_PALETTES.length];
  const patternName = PATTERN_NAMES[Math.floor(seed / COVER_PALETTES.length) % PATTERN_NAMES.length];
  return { palette, patternName, pattern: PATTERNS[patternName] };
}

export function coverImageUrl(bookId) {
  return `moyue-asset://cover/${encodeURIComponent(String(bookId || ''))}`;
}

export function coverMarkup(book, extraClass = '') {
  if (book?.format === 'epub' && book?.hasCover && book?.id) {
    return `
      <div class="book-cover cover-image ${extraClass}">
        <img class="cover-img" src="${coverImageUrl(book.id)}" alt="${escapeHtml(book.title || '封面')}" draggable="false" loading="lazy">
      </div>
    `;
  }
  const { palette, pattern } = coverTheme(book);
  const title = String(book?.title || '未命名');
  const author = String(book?.author || '佚名');
  const titleLen = Array.from(title).length;
  const sizeClass = titleLen > 12 ? 'is-xlong' : titleLen > 7 ? 'is-long' : '';
  return `
    <div class="book-cover palette-${palette.id} ${sizeClass} ${extraClass}" style="--c-from:${palette.from};--c-to:${palette.to};--c-ink:${palette.ink};--c-accent:${palette.accent}">
      <div class="cover-spine"></div>
      <div class="cover-pattern" aria-hidden="true">
        <svg viewBox="0 0 180 260" preserveAspectRatio="xMidYMax slice">${pattern}</svg>
      </div>
      <div class="cover-grain" aria-hidden="true"></div>
      <div class="cover-content">
        <div class="cover-seal" aria-hidden="true">阅</div>
        <div class="cover-title">${escapeHtml(title)}</div>
        <div class="cover-rule" aria-hidden="true"></div>
        <div class="cover-author">${escapeHtml(author)} 著</div>
      </div>
      <div class="cover-sheen" aria-hidden="true"></div>
    </div>
  `;
}
