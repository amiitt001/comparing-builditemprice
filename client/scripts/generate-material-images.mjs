/**
 * Generates one studio-style SVG image per catalogue material and the
 * slug → image lookup used by <MaterialArt />.
 *
 *   npm run images -w client
 *
 * Output:
 *   client/public/materials/<slug>.svg
 *   client/src/lib/materialImages.js
 */
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { MATERIALS } from '../../server/src/db/data.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const OUT_DIR = path.resolve(here, '../public/materials');
const MAP_FILE = path.resolve(here, '../src/lib/materialImages.js');

const slugify = (s) =>
  s
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');

const esc = (s = '') =>
  String(s)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');

const FONT = 'Manrope, Segoe UI, Arial, sans-serif';

const PALETTES = {
  cement: { a: '#f7ecda', b: '#e2cba4', ink: '#8a6a3c', accent: '#b98a4a' },
  steel: { a: '#eef1f5', b: '#c1cad6', ink: '#4a5a6a', accent: '#6b7f94' },
  brick: { a: '#f8e2d8', b: '#e2ae98', ink: '#a34c36', accent: '#c2654a' },
  sand: { a: '#faf0d5', b: '#e9d5a0', ink: '#9c8236', accent: '#c6a64a' },
  concrete: { a: '#f0efec', b: '#d0cfc8', ink: '#6c6d68', accent: '#8b8c86' },
  pipe: { a: '#e7f1f3', b: '#bfd7dc', ink: '#39747f', accent: '#4f8f9b' },
  tile: { a: '#f0eafa', b: '#d1c5e6', ink: '#655587', accent: '#7f6ba6' },
  paint: { a: '#fbe6e2', b: '#eebdb4', ink: '#a34c46', accent: '#c96a61' },
  wood: { a: '#f6e9d6', b: '#dfc19a', ink: '#865f34', accent: '#a97844' },
};

const SHORT_SPEC = {
  'ultratech-opc-53-grade-cement': 'OPC 53',
  'acc-ppc-cement': 'PPC',
  'ambuja-opc-43-grade-cement': 'OPC 43',
  'dalmia-ppc-cement': 'PPC',
  'birla-white-white-cement': 'WHITE',
  'tata-tiscon-tmt-fe500d-8-mm': 'Fe500D · 8 mm',
  'jsw-neosteel-tmt-fe550d-12-mm': 'Fe550D · 12 mm',
  'kamdhenu-tmt-fe500-16-mm': 'Fe500 · 16 mm',
  'sail-tmt-fe500d-25-mm': 'Fe500D · 25 mm',
  'ms-binding-wire-18-gauge': '18 GAUGE',
  'ms-square-pipe-1-inch': '25 × 25 mm',
  'red-clay-bricks-first-class': 'CLASS 1',
  'fly-ash-bricks': 'FLY ASH',
  'aac-block-600x200x100-mm': 'AAC · 100 mm',
  'aac-block-600x200x200-mm': 'AAC · 200 mm',
  'hollow-concrete-block-8-inch': 'HOLLOW · 8 in',
  'm-sand-manufactured-sand': 'M-SAND · ZONE II',
  'river-sand-fine-grade': 'RIVER SAND',
  '20-mm-coarse-aggregate': '20 mm',
  '40-mm-coarse-aggregate': '40 mm',
  'quarry-dust': 'CRUSHER DUST',
  'ready-mix-concrete-m20': 'M20',
  'ready-mix-concrete-m25': 'M25',
  'ready-mix-concrete-m30': 'M30',
  'pvc-pipe-4-inch-6-m': 'PVC · 4 in',
  'cpvc-pipe-1-inch-3-m': 'CPVC · 1 in',
  'vitrified-tiles-600x600-mm': '600 × 600 mm',
  'interior-emulsion-paint-20-l': '20 L',
  'wall-putty-40-kg': '40 kg',
  'waterproofing-liquid-20-l': '20 L',
  'construction-adhesive-20-kg': '20 kg',
  'plywood-19-mm-8x4-ft': 'BWP · 19 mm',
  'shuttering-ply-12-mm-8x4-ft': 'FILM · 12 mm',
};

const BAND = {
  UltraTech: '#1c4f9b',
  ACC: '#c62828',
  Ambuja: '#0b7a5d',
  Dalmia: '#b03a2e',
  'Birla White': '#b08a3e',
};

function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const standardDefs = (p) => `
  <linearGradient id="bg" x1="0" y1="0" x2="1" y2="1">
    <stop offset="0" stop-color="${p.a}"/><stop offset="1" stop-color="${p.b}"/>
  </linearGradient>
  <radialGradient id="glow" cx=".76" cy=".1" r=".72">
    <stop offset="0" stop-color="#fff" stop-opacity=".72"/><stop offset="1" stop-color="#fff" stop-opacity="0"/>
  </radialGradient>
  <pattern id="grid" width="46" height="46" patternUnits="userSpaceOnUse">
    <path d="M46 0H0V46" fill="none" stroke="#fff" stroke-opacity=".32"/>
  </pattern>
  <filter id="soft" x="-25%" y="-25%" width="150%" height="160%">
    <feDropShadow dx="0" dy="9" stdDeviation="9" flood-color="#43341f" flood-opacity=".2"/>
  </filter>
  <linearGradient id="metal" x1="0" y1="0" x2="0" y2="1">
    <stop offset="0" stop-color="#f4f6f8"/><stop offset=".36" stop-color="#cdd4dc"/>
    <stop offset=".56" stop-color="#a8b2bd"/><stop offset="1" stop-color="#e5e9ed"/>
  </linearGradient>`;

function frame(p, spec, body, sceneDefs = '') {
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 640 400" width="640" height="400" role="img" aria-label="${esc(spec)} material image">
  <defs>${standardDefs(p)}${sceneDefs}</defs>
  <rect width="640" height="400" fill="url(#bg)"/>
  <rect width="640" height="400" fill="url(#glow)"/>
  <rect width="640" height="400" fill="url(#grid)"/>
  <circle cx="72" cy="326" r="116" fill="#fff" opacity=".16"/>
  <ellipse cx="324" cy="344" rx="224" ry="24" fill="#3d2f1c" opacity=".12"/>
  ${body}
  <g transform="translate(444 336)">
    <rect width="168" height="32" rx="16" fill="#fffdf8" opacity=".86"/>
    <text x="84" y="21" text-anchor="middle" font-family="${FONT}" font-size="14" font-weight="700" letter-spacing=".5" fill="${p.ink}">${esc(spec)}</text>
  </g>
</svg>
`;
}

/* ------------------------------------------------------------------ */
/* Cement                                                              */
/* ------------------------------------------------------------------ */

function cementScene(m, p, spec) {
  const band = BAND[m.brand] || p.accent;
  const white = /white/i.test(m.name);
  const defs = `<linearGradient id="paper" x1="0" y1="0" x2="0" y2="1">
    <stop offset="0" stop-color="${white ? '#ffffff' : '#fdf8ec'}"/>
    <stop offset="1" stop-color="${white ? '#ece3d2' : '#e6d5b8'}"/>
  </linearGradient>`;

  const bag = (x, y, w, h, rot, op) => `
    <g transform="translate(${x} ${y}) rotate(${rot})" opacity="${op}">
      <rect width="${w}" height="${h}" rx="11" fill="url(#paper)" stroke="#c7b18a"/>
      <path d="M10 15H${w - 10}" stroke="#c7b18a" stroke-width="2"/>
      <path d="M12 20H${w - 12}" stroke="#fff" stroke-opacity=".55"/>
      <path d="M0 31H${w}" stroke="#d6c5a5"/>
      <path d="M7 ${h - 9} Q ${w / 2} ${h - 19} ${w - 7} ${h - 9}" fill="none" stroke="#cbb693" stroke-opacity=".6"/>
      <rect x="18" y="${h * 0.33}" width="${w - 36}" height="${h * 0.3}" rx="5" fill="${band}"/>
      <text x="${w / 2}" y="${h * 0.47}" text-anchor="middle" font-family="${FONT}" font-size="18" font-weight="800" fill="#fff" letter-spacing=".4">${esc(m.brand || 'CEMENT')}</text>
      <text x="${w / 2}" y="${h * 0.58}" text-anchor="middle" font-family="${FONT}" font-size="9.5" font-weight="700" fill="#fff" opacity=".92" letter-spacing="1.6">${esc(spec)}</text>
      <text x="${w / 2}" y="${h * 0.79}" text-anchor="middle" font-family="${FONT}" font-size="10" font-weight="700" fill="#8d7752" letter-spacing="1.2">${esc(m.unitNote || '50 kg bag')}</text>
      <circle cx="${w - 26}" cy="${h - 22}" r="4" fill="${band}" opacity=".55"/>
    </g>`;

  const body = `<g filter="url(#soft)">
    ${bag(238, 94, 194, 102, -7, 0.88)}
    ${bag(126, 130, 198, 106, 5, 0.93)}
    ${bag(196, 176, 228, 120, -2, 1)}
  </g>
  <g opacity=".9">
    <path d="M522 92l8 16 16 8-16 8-8 16-8-16-16-8 16-8z" fill="#fff" opacity=".55"/>
  </g>`;

  return { defs, body };
}

/* ------------------------------------------------------------------ */
/* Steel                                                               */
/* ------------------------------------------------------------------ */

function steelTag(brand, spec, p) {
  return `<g transform="translate(388 78) rotate(5)">
    <path d="M0 0h158a8 8 0 0 1 8 8v40a8 8 0 0 1-8 8H0z" fill="#fffdf8" stroke="#dfd3bd"/>
    <circle cx="12" cy="12" r="3" fill="#9aa4af"/>
    <path d="M0 22h166" stroke="#eadfcd"/>
    <text x="16" y="19" font-family="${FONT}" font-size="11.5" font-weight="800" fill="${p.ink}" letter-spacing=".8">${esc((brand || 'TMT').toUpperCase())}</text>
    <text x="16" y="40" font-family="${FONT}" font-size="13" font-weight="700" fill="#5d646c">${esc(spec)}</text>
  </g>`;
}

function rebarScene(m, p, spec, index) {
  const n = 5;
  const th = 9 + (index % 3) * 4;
  const gap = th + 11;
  const span = n * gap + 26;
  const ribs = Array.from({ length: 15 }, (_, k) => `<path d="M${126 + k * 27} 1 l12 ${th - 2}" stroke="#7b8794" stroke-width="1.4" opacity=".55"/>`).join('');
  const rods = Array.from({ length: n }, (_, k) => `
    <g transform="translate(0 ${140 + k * gap})">
      <rect x="110" y="0" width="430" height="${th}" rx="${th / 2}" fill="url(#metal)" stroke="#7f8b98" stroke-width="1.2"/>
      <rect x="122" y="${Math.max(1.5, th * 0.16)}" width="404" height="${Math.max(2, th * 0.2)}" rx="2" fill="#fff" opacity=".5"/>
      ${ribs}
      <ellipse cx="540" cy="${th / 2}" rx="${th * 0.55}" ry="${th / 2}" fill="#d7dde3" stroke="#7f8b98"/>
      <ellipse cx="540" cy="${th / 2}" rx="${th * 0.22}" ry="${th * 0.32}" fill="#6c7885"/>
    </g>`).join('');

  const body = `<g transform="rotate(-24 320 208)" filter="url(#soft)">
    ${rods}
    <rect x="206" y="130" width="15" height="${span}" rx="3" fill="#404852"/>
    <rect x="398" y="130" width="15" height="${span}" rx="3" fill="#404852"/>
    <path d="M214 132V${span + 128}" stroke="#aeb7c1" stroke-width="2" opacity=".7"/>
    <path d="M406 132V${span + 128}" stroke="#aeb7c1" stroke-width="2" opacity=".7"/>
  </g>
  ${steelTag(m.brand, spec, p)}
  <path d="M472 132 Q 506 154 526 184" stroke="#b9a98c" stroke-width="2" fill="none" stroke-dasharray="3 4"/>`;

  return { defs: '', body };
}

function coilScene(m, p, spec) {
  const loops = Array.from({ length: 7 }, (_, k) => {
    const off = (k - 3) * 6;
    return `<ellipse cx="320" cy="${198 + off}" rx="${122 - Math.abs(off) * 0.6}" ry="35" fill="none" stroke="url(#metal)" stroke-width="8"/>`;
  }).join('');
  const body = `<g filter="url(#soft)">
    ${loops}
    <ellipse cx="320" cy="198" rx="122" ry="35" fill="none" stroke="#8b97a4" stroke-width="1.6" opacity=".55"/>
    <rect x="204" y="177" width="15" height="46" rx="4" fill="#3f4650" transform="rotate(-8 211 200)"/>
    <rect x="421" y="177" width="15" height="46" rx="4" fill="#3f4650" transform="rotate(8 428 200)"/>
    <path d="M438 208 q34 6 30 28 q-2 14-18 12" fill="none" stroke="#8b97a4" stroke-width="4" stroke-linecap="round"/>
  </g>
  ${steelTag(m.brand || 'Binding wire', spec, p)}`;

  return { defs: '', body };
}

function squareTubeScene(m, p, spec) {
  const tubes = [0, 1, 2].map((k) => {
    const y = 148 + k * 58;
    return `<g transform="translate(0 ${y})">
      <rect x="118" y="0" width="392" height="48" rx="5" fill="url(#metal)" stroke="#7f8b98" stroke-width="1.2"/>
      <rect x="131" y="10" width="366" height="28" rx="2" fill="#a5b0bb"/>
      <rect x="131" y="10" width="366" height="6" rx="2" fill="#6f7b88" opacity=".5"/>
      <ellipse cx="510" cy="24" rx="10" ry="24" fill="#c9d1d9" stroke="#7f8b98"/>
      <ellipse cx="510" cy="24" rx="6" ry="17" fill="#7d8995"/>
    </g>`;
  }).join('');
  const body = `<g transform="rotate(-6 320 208)" filter="url(#soft)">${tubes}</g>
  ${steelTag(m.brand || 'MS Square Pipe', spec, p)}`;

  return { defs: '', body };
}

/* ------------------------------------------------------------------ */
/* Bricks & blocks                                                     */
/* ------------------------------------------------------------------ */

function brickBlock(x, y, w, h, front, top, side, extra = '') {
  return `<g transform="translate(${x} ${y})">
    <polygon points="0,0 ${w},0 ${w + 10},-8 10,-8" fill="${top}"/>
    <polygon points="${w},0 ${w + 10},-8 ${w + 10},${h - 8} ${w},${h}" fill="${side}"/>
    <rect width="${w}" height="${h}" rx="2" fill="${front}"/>
    ${extra}
  </g>`;
}

function brickScene(m, p, spec, slug) {
  let body = '';

  if (/aac/.test(slug)) {
    const thick = /200/.test(slug) ? 1 : 0;
    const cols = 2;
    const rows = 3;
    const w = 160;
    const h = 62 + thick * 5;
    const parts = [];
    for (let r = rows - 1; r >= 0; r -= 1) {
      for (let c = 0; c < cols; c += 1) {
        const x = 152 + c * (w + 14) + (r % 2 ? 34 : 0);
        const y = 126 + r * (h + 8);
        const pores = Array.from({ length: 10 }, (_, k) => {
          const rr = mulberry32(r * 31 + c * 17 + k + 5)();
          return `<circle cx="${18 + rr * (w - 36)}" cy="${12 + rr * (h - 24)}" r="${1.4 + rr * 2.2}" fill="#bdb6a6" opacity=".55"/>`;
        }).join('');
        parts.push(brickBlock(x, y, w, h, '#e2ddd1', '#f0ebdf', '#c8c2b4', pores));
      }
    }
    body = `<g filter="url(#soft)">${parts.join('')}</g>`;
  } else if (/hollow/.test(slug)) {
    const parts = [];
    for (let r = 2; r >= 0; r -= 1) {
      for (let c = 0; c < 3; c += 1) {
        const x = 142 + c * 124 + (r % 2 ? 30 : 0);
        const y = 152 + r * 58;
        const holes = [0, 1]
          .map((k) => `<rect x="${22 + k * 50}" y="16" width="28" height="32" rx="7" fill="#6e716b"/><rect x="${24 + k * 50}" y="18" width="24" height="6" rx="3" fill="#8f928b"/>`)
          .join('');
        parts.push(brickBlock(x, y, 100, 48, '#b7b6ae', '#cfcec6', '#95958d', holes));
      }
    }
    body = `<g filter="url(#soft)">${parts.join('')}</g>`;
  } else {
    const fly = /fly-ash/.test(slug);
    const front = fly ? '#a7a9a3' : '#b5533c';
    const top = fly ? '#c3c5be' : '#cf6a4e';
    const side = fly ? '#83857f' : '#8f3f2e';
    const parts = [];
    for (let r = 3; r >= 0; r -= 1) {
      for (let c = 0; c < 5; c += 1) {
        const x = 128 + c * 78 + (r % 2 ? 38 : 0);
        const y = 140 + r * 44;
        const speck = fly
          ? `<circle cx="${12 + (c * 9) % 50}" cy="${10 + (r * 7) % 20}" r="1.4" fill="#74766f" opacity=".5"/>`
          : `<path d="M10 ${12 + r} h18 M44 26 h14" stroke="#8f3f2e" stroke-width="1.4" opacity=".28"/>`;
        parts.push(brickBlock(x, y, 72, 38, front, top, side, speck));
      }
    }
    body = `<g filter="url(#soft)">${parts.join('')}</g>
      <g opacity=".35">
        <rect x="116" y="318" width="388" height="10" rx="4" fill="#8a6a44"/>
        <rect x="140" y="328" width="22" height="14" rx="3" fill="#755834"/>
        <rect x="452" y="328" width="22" height="14" rx="3" fill="#755834"/>
      </g>`;
  }

  return { defs: '', body };
}

/* ------------------------------------------------------------------ */
/* Sand & aggregates                                                   */
/* ------------------------------------------------------------------ */

function sandScene(m, p, spec, slug) {
  const aggregate = /aggregate/.test(slug);
  const dust = /quarry/.test(slug);
  const river = /river/.test(slug);
  const big = /40-mm/.test(slug);

  const tones = dust
    ? ['#b6b0a4', '#a39d91', '#c7c1b5']
    : aggregate
      ? ['#98938b', '#857f77', '#aaa49b']
      : river
        ? ['#d9bc85', '#c7a66c', '#e5cfa1']
        : ['#cdb98f', '#bda77b', '#dccdaa'];
  const pile = dust ? '#b9b3a7' : aggregate ? '#9d978e' : river ? '#d3b47a' : '#c6b083';

  const rand = mulberry32(100 + spec.length * 7 + (aggregate ? 3 : 0));
  const grains = Array.from({ length: aggregate ? 34 : 86 }, (_, k) => {
    const x = 120 + rand() * 400;
    const y = 210 + rand() * 108;
    const r = aggregate ? (big ? 7 + rand() * 7 : 5 + rand() * 5) : 1 + rand() * 2.4;
    const fill = tones[k % tones.length];
    if (aggregate) {
      return `<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="${r.toFixed(1)}" fill="${fill}" opacity=".9"/>`;
    }
    return `<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="${r.toFixed(1)}" fill="${fill}" opacity=".8"/>`;
  }).join('');

  const body = `<g filter="url(#soft)">
    <path d="M112 318 C 138 258 210 214 316 218 C 424 214 502 264 530 318 Z" fill="${pile}"/>
    <path d="M112 318 C 138 258 210 214 316 218 C 424 214 502 264 530 318 Z" fill="url(#pileShade)" opacity=".55"/>
    <g>${grains}</g>
    <path d="M150 300 C 220 274 262 262 316 260" stroke="#fff" stroke-opacity=".28" stroke-width="3" fill="none"/>
  </g>
  <g transform="translate(446 258)">
    <polygon points="0,18 44,0 122,0 78,18" fill="#d2b072"/>
    <polygon points="0,18 78,18 78,72 0,72" fill="#a98246"/>
    <polygon points="78,18 122,0 122,54 78,72" fill="#8d6a37"/>
    <text x="39" y="51" text-anchor="middle" font-family="${FONT}" font-size="10" font-weight="800" fill="#f6e8c9">1 BRASS</text>
  </g>
  ${dust ? `<g opacity=".4" fill="#fff"><circle cx="226" cy="196" r="4"/><circle cx="252" cy="182" r="3"/><circle cx="280" cy="192" r="5"/><circle cx="312" cy="176" r="3"/></g>` : ''}`;

  const defs = `<linearGradient id="pileShade" x1="0" y1="0" x2="0" y2="1">
    <stop offset="0" stop-color="#fff" stop-opacity=".5"/><stop offset="1" stop-color="#6e5b37" stop-opacity=".22"/>
  </linearGradient>`;

  return { defs, body };
}

/* ------------------------------------------------------------------ */
/* Ready-mix concrete                                                  */
/* ------------------------------------------------------------------ */

function concreteScene(m, p, spec, index) {
  const grade = spec;
  const body = `<g filter="url(#soft)">
    <g transform="translate(322 214) rotate(-10)">
      <rect x="-118" y="-72" width="236" height="144" rx="72" fill="url(#drum)" stroke="#a8512a" stroke-width="2"/>
      <path d="M-98 -44 C -48 -82 8 30 62 4" stroke="#f8e7ce" stroke-width="17" fill="none" opacity=".82" stroke-linecap="round"/>
      <path d="M-90 26 C -30 -8 34 84 96 44" stroke="#f8e7ce" stroke-width="15" fill="none" opacity=".7" stroke-linecap="round"/>
      <path d="M-70 -62 C -14 -90 44 8 102 -18" stroke="#b45a2f" stroke-width="5" fill="none" opacity=".35"/>
      <path d="M104 -54 L156 -94 L174 -58 L120 -26 Z" fill="#c96a3b" stroke="#a8512a" stroke-width="2"/>
      <path d="M116 -60 L150 -84" stroke="#f4d9b8" stroke-width="4" opacity=".7"/>
      <path d="M-120 30 L-178 80 L-146 98 L-90 54 Z" fill="#c96a3b" stroke="#a8512a" stroke-width="2"/>
      <circle cx="-8" cy="-4" r="34" fill="#fff8ee" opacity=".94"/>
      <text x="-8" y="5" text-anchor="middle" font-family="${FONT}" font-size="25" font-weight="800" fill="#a8512a">${esc(grade)}</text>
      <text x="-8" y="20" text-anchor="middle" font-family="${FONT}" font-size="8" font-weight="700" letter-spacing="1.4" fill="#b18463">RMC</text>
    </g>
    <rect x="130" y="292" width="380" height="26" rx="7" fill="#5a5f66"/>
    <rect x="150" y="286" width="90" height="12" rx="4" fill="#777d85"/>
    <circle cx="210" cy="330" r="30" fill="#2f333a"/>
    <circle cx="210" cy="330" r="14" fill="#8f969e"/>
    <circle cx="452" cy="330" r="30" fill="#2f333a"/>
    <circle cx="452" cy="330" r="14" fill="#8f969e"/>
    <path d="M236 278 L300 232 M404 278 L360 236" stroke="#6b7077" stroke-width="8" stroke-linecap="round"/>
  </g>
  <g opacity=".22" fill="#fff">
    <circle cx="512" cy="112" r="28"/><circle cx="548" cy="142" r="16"/><circle cx="480" cy="148" r="12"/>
  </g>`;

  const defs = `<linearGradient id="drum" x1="0" y1="0" x2="0" y2="1">
    <stop offset="0" stop-color="#eb9a5c"/><stop offset=".5" stop-color="#d3723a"/><stop offset="1" stop-color="#b05227"/>
  </linearGradient>`;

  return { defs, body };
}

/* ------------------------------------------------------------------ */
/* Pipes                                                               */
/* ------------------------------------------------------------------ */

function pipeScene(m, p, spec, slug) {
  const cpvc = /cpvc/.test(slug);
  const stripe = cpvc ? '#c0392b' : '#2f6f9e';
  const len = cpvc ? 330 : 390;
  const y0 = cpvc ? 190 : 176;
  const gap = cpvc ? 62 : 58;
  const pipes = [0, 1, 2].map((k) => {
    const y = y0 + k * gap;
    return `<g transform="translate(${132 + k * 16} ${y})">
      <rect width="${len}" height="46" rx="23" fill="url(#pipeBody)" stroke="#a9bcbf" stroke-width="1.4"/>
      <rect x="14" y="20" width="${len - 28}" height="7" rx="3.5" fill="${stripe}" opacity=".85"/>
      <rect x="24" y="6" width="${len - 54}" height="7" rx="3.5" fill="#fff" opacity=".55"/>
      <ellipse cx="${len}" cy="23" rx="16" ry="23" fill="#fbfaf4" stroke="#a9bcbf" stroke-width="1.4"/>
      <ellipse cx="${len}" cy="23" rx="10" ry="16" fill="#7f9b9f"/>
      <ellipse cx="${len}" cy="23" rx="5" ry="9" fill="#3f595d"/>
      <rect x="${len - 44}" y="0" width="7" height="46" fill="#fff" opacity=".45"/>
      <text x="70" y="29" font-family="${FONT}" font-size="12" font-weight="800" fill="#5b767a" letter-spacing="1">${cpvc ? 'CPVC 1 in' : 'PVC 4 in'}</text>
    </g>`;
  }).join('');

  const body = `<g filter="url(#soft)">${pipes}</g>
  <g opacity=".5"><circle cx="528" cy="122" r="5" fill="#fff"/><circle cx="554" cy="140" r="3" fill="#fff"/><circle cx="512" cy="104" r="3" fill="#fff"/></g>`;
  const defs = `<linearGradient id="pipeBody" x1="0" y1="0" x2="0" y2="1">
    <stop offset="0" stop-color="#ffffff"/><stop offset=".45" stop-color="#edf1ef"/><stop offset="1" stop-color="#d7e0df"/>
  </linearGradient>`;

  return { defs, body };
}

/* ------------------------------------------------------------------ */
/* Tiles                                                               */
/* ------------------------------------------------------------------ */

function tileScene(m, p, spec) {
  const body = `<g filter="url(#soft)">
    <g transform="rotate(-11 260 220)">
      <rect x="156" y="116" width="236" height="224" rx="8" fill="url(#tileBack)" stroke="#bcb0d4"/>
    </g>
    <g transform="rotate(9 392 220)">
      <rect x="300" y="108" width="230" height="220" rx="8" fill="url(#tileBack)" stroke="#bcb0d4"/>
    </g>
    <g transform="rotate(-3 318 218)">
      <rect x="196" y="96" width="244" height="236" rx="8" fill="url(#tileFace)" stroke="#b7a9d2" stroke-width="1.6"/>
      <path d="M210 302 L326 108 L392 108 L268 318 Z" fill="#fff" opacity=".3"/>
      <path d="M238 120 C 280 160 252 214 310 250 M286 110 C 330 154 300 206 344 250" stroke="#fff" stroke-opacity=".55" stroke-width="3" fill="none"/>
      <path d="M222 268 C 266 240 310 292 356 252" stroke="#8e7cae" stroke-opacity=".25" stroke-width="2" fill="none"/>
      <rect x="196" y="316" width="244" height="10" rx="4" fill="#9d8eb9" opacity=".55"/>
    </g>
  </g>
  <g fill="#fff">
    <path d="M480 128l5 12 12 5-12 5-5 12-5-12-12-5 12-5z" opacity=".8"/>
    <path d="M508 178l3.5 9 9 3.5-9 3.5-3.5 9-3.5-9-9-3.5 9-3.5z" opacity=".6"/>
  </g>`;
  const defs = `<linearGradient id="tileFace" x1="0" y1="0" x2="1" y2="1">
    <stop offset="0" stop-color="#ffffff"/><stop offset=".55" stop-color="#eee9f7"/><stop offset="1" stop-color="#d8cfeb"/>
  </linearGradient>
  <linearGradient id="tileBack" x1="0" y1="0" x2="1" y2="1">
    <stop offset="0" stop-color="#e3dcf2"/><stop offset="1" stop-color="#c8bcdd"/>
  </linearGradient>`;

  return { defs, body };
}

/* ------------------------------------------------------------------ */
/* Paint, putty, adhesive, waterproofing                               */
/* ------------------------------------------------------------------ */

function trowel(x, y, rot = 0) {
  return `<g transform="translate(${x} ${y}) rotate(${rot})">
    <rect x="0" y="0" width="128" height="52" rx="5" fill="#cfd5da" stroke="#8e979f"/>
    <path d="M0 52 l10 12 h10 l-4-12 h10 l10 12 h10 l-4-12 h10 l10 12 h10 l-4-12 h10 l10 12 h10 l-4-12 h10 l10 12 h10 l-4-12 h10" fill="#cfd5da" stroke="#8e979f"/>
    <rect x="-42" y="14" width="48" height="22" rx="10" fill="#8a5a34"/>
    <rect x="-34" y="18" width="34" height="14" rx="6" fill="#a97445"/>
  </g>`;
}

function paintScene(m, p, spec, slug) {
  if (/putty|adhesive/.test(slug)) {
    const putty = /putty/.test(slug);
    const band = putty ? '#2f6f9e' : '#c96a3b';
    const body = `<g filter="url(#soft)">
      <g transform="rotate(-4 300 210)">
        <rect x="180" y="104" width="242" height="196" rx="12" fill="url(#sack)" stroke="#c7b18a"/>
        <path d="M194 118 H408" stroke="#c7b18a" stroke-width="2"/>
        <path d="M196 124 H406" stroke="#fff" stroke-opacity=".6"/>
        <rect x="202" y="160" width="198" height="66" rx="6" fill="${band}"/>
        <text x="301" y="188" text-anchor="middle" font-family="${FONT}" font-size="17" font-weight="800" fill="#fff">${putty ? 'WALL PUTTY' : 'TILE ADHESIVE'}</text>
        <text x="301" y="209" text-anchor="middle" font-family="${FONT}" font-size="10" font-weight="700" fill="#fff" opacity=".9" letter-spacing="1.2">${esc(m.unitNote)}</text>
        <text x="301" y="252" text-anchor="middle" font-family="${FONT}" font-size="11" font-weight="700" fill="#8d7752" letter-spacing="1.4">${putty ? 'WHITE CEMENT BASED' : 'C2TE · INTERIOR / EXTERIOR'}</text>
      </g>
      ${trowel(388, 278, -8)}
    </g>`;
    const defs = `<linearGradient id="sack" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="#fdf8ec"/><stop offset="1" stop-color="#e4d4b8"/>
    </linearGradient>`;
    return { defs, body };
  }

  const water = /waterproof/.test(slug);
  const band = water ? '#2f6f86' : '#c96a61';
  const body = `<g filter="url(#soft)">
    <path d="M204 152 h190 l-14 158 a14 14 0 0 1-14 12 h-134 a14 14 0 0 1-14-12 Z" fill="url(#bucketBody)" stroke="#b9bfc1" stroke-width="1.6"/>
    <ellipse cx="299" cy="152" rx="95" ry="19" fill="#d7dcde" stroke="#aeb5b8"/>
    <ellipse cx="299" cy="149" rx="75" ry="12" fill="#eef1f1"/>
    <path d="M208 150 C 220 88 380 88 391 150" fill="none" stroke="#9aa3a7" stroke-width="6"/>
    <rect x="222" y="204" width="154" height="64" rx="7" fill="${band}"/>
    <text x="299" y="232" text-anchor="middle" font-family="${FONT}" font-size="17" font-weight="800" fill="#fff">${water ? 'WATERPROOF' : 'EMULSION'}</text>
    <text x="299" y="252" text-anchor="middle" font-family="${FONT}" font-size="10" font-weight="700" fill="#fff" opacity=".9" letter-spacing="1.4">${esc(spec)} · LOW VOC</text>
    <path d="M338 152 q6 34-8 54 q-4 8 4 10 q10 2 12-10 q2-24 14-54 Z" fill="${band}" opacity=".85"/>
    <path d="M240 176 q4 52-2 78" stroke="#fff" stroke-opacity=".45" stroke-width="4" fill="none"/>
  </g>
  <g transform="translate(452 176) rotate(14)">
    <rect width="14" height="116" rx="7" fill="#9a6136"/>
    <rect x="-2" y="108" width="18" height="26" rx="4" fill="#c9ced2"/>
    <path d="M-2 134 h18 l-3 40 q-6 16-12 0 Z" fill="#e8d6b4"/>
    <path d="M-2 146 h18 M-2 158 h18" stroke="#c0a883" stroke-width="2"/>
  </g>
  <g opacity=".55" fill="#fff"><circle cx="500" cy="108" r="4"/><circle cx="524" cy="128" r="2.5"/></g>`;

  const defs = `<linearGradient id="bucketBody" x1="0" y1="0" x2="0" y2="1">
    <stop offset="0" stop-color="#fbfbf8"/><stop offset="1" stop-color="#dfe3e2"/>
  </linearGradient>`;

  return { defs, body };
}

/* ------------------------------------------------------------------ */
/* Wood & plywood                                                      */
/* ------------------------------------------------------------------ */

function woodScene(m, p, spec, slug) {
  const film = /shuttering/.test(slug);
  const grain = Array.from({ length: 9 }, (_, k) => {
    const y = 118 + k * 22;
    return `<path d="M${220 + (k % 3) * 8} ${y} C ${270 + k * 2} ${y - 12}, ${330 + k * 3} ${y + 14}, ${402} ${y - 2}" stroke="${film ? '#5b3b20' : '#9a6a34'}" stroke-width="2" fill="none" opacity="${0.18 + (k % 4) * 0.06}"/>`;
  }).join('');

  const body = `<g filter="url(#soft)">
    <g transform="rotate(-9 280 218)">
      <rect x="160" y="96" width="252" height="228" rx="6" fill="url(#woodBack)" stroke="#a57c4c"/>
      <path d="M398 96 h12 v228 h-12" fill="#8b6136" opacity=".7"/>
    </g>
    <g transform="rotate(5 356 220)">
      <rect x="250" y="88" width="250" height="232" rx="6" fill="url(#woodFace)" stroke="#a57c4c"/>
      <g>${grain}</g>
      <path d="M486 88 h14 v232 h-14" fill="#7d552e" opacity=".65"/>
      <path d="M486 88 h14 M486 108 h14 M486 128 h14 M486 148 h14 M486 168 h14 M486 188 h14 M486 208 h14 M486 228 h14 M486 248 h14 M486 268 h14 M486 288 h14 M486 308 h14" stroke="#5f3f22" stroke-opacity=".55" stroke-width="2"/>
      <rect x="270" y="252" width="112" height="46" rx="3" fill="#fffdf8" opacity=".82"/>
      <text x="326" y="271" text-anchor="middle" font-family="${FONT}" font-size="11" font-weight="800" fill="#7c5a33" letter-spacing="1.2">${film ? 'FILM FACED' : 'BWP GRADE'}</text>
      <text x="326" y="288" text-anchor="middle" font-family="${FONT}" font-size="10" font-weight="700" fill="#9a7a52">${esc(spec)}</text>
    </g>
  </g>
  <g opacity=".45" fill="#fff"><circle cx="512" cy="112" r="4"/><circle cx="536" cy="132" r="2.5"/></g>`;

  const defs = `<linearGradient id="woodFace" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stop-color="${film ? '#8d5f36' : '#e7bd83'}"/>
      <stop offset=".55" stop-color="${film ? '#744a29' : '#d3a268'}"/>
      <stop offset="1" stop-color="${film ? '#5f3b20' : '#bd8a4f'}"/>
    </linearGradient>
    <linearGradient id="woodBack" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stop-color="${film ? '#7d522e' : '#d9ad75'}"/>
      <stop offset="1" stop-color="${film ? '#5a381e' : '#b98750'}"/>
    </linearGradient>`;

  return { defs, body };
}

/* ------------------------------------------------------------------ */
/* Scene selection                                                     */
/* ------------------------------------------------------------------ */

function buildScene(m, slug, p, spec, index) {
  switch (m.accent) {
    case 'cement':
      return cementScene(m, p, spec);
    case 'steel':
      if (/binding-wire/.test(slug)) return coilScene(m, p, spec);
      if (/square-pipe/.test(slug)) return squareTubeScene(m, p, spec);
      return rebarScene(m, p, spec, index);
    case 'brick':
      return brickScene(m, p, spec, slug);
    case 'sand':
      return sandScene(m, p, spec, slug);
    case 'concrete':
      return concreteScene(m, p, spec, index);
    case 'pipe':
      return pipeScene(m, p, spec, slug);
    case 'tile':
      return tileScene(m, p, spec);
    case 'paint':
      return paintScene(m, p, spec, slug);
    case 'wood':
      return woodScene(m, p, spec, slug);
    default:
      return cementScene(m, p, spec);
  }
}

await mkdir(OUT_DIR, { recursive: true });

const entries = [];
for (const [index, m] of MATERIALS.entries()) {
  const slug = slugify(m.name);
  const p = PALETTES[m.accent] || PALETTES.cement;
  const spec = SHORT_SPEC[slug] || m.spec || m.category;
  const { defs, body } = buildScene(m, slug, p, spec, index);
  await writeFile(path.join(OUT_DIR, `${slug}.svg`), frame(p, spec, body, defs), 'utf8');
  entries.push([slug, `/materials/${slug}.svg`]);
}

entries.sort((a, b) => a[0].localeCompare(b[0]));
const map = `// AUTO-GENERATED by client/scripts/generate-material-images.mjs — do not edit by hand.
export const MATERIAL_IMAGES = {
${entries.map(([slug, src]) => `  '${slug}': '${src}',`).join('\n')}
};

/** Public path for a material's product image, or null when none exists. */
export function materialImage(slug) {
  return MATERIAL_IMAGES[slug] || null;
}
`;
await writeFile(MAP_FILE, map, 'utf8');

console.log(`Generated ${entries.length} material images in client/public/materials and ${path.basename(MAP_FILE)}.`);
