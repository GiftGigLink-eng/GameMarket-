/**
 * Original SVG artwork. No third-party images, characters or logos are used, and no photos of
 * people are shown anywhere (listing images need Firebase Storage, which is a paid feature).
 */
import React, { useId } from 'react';
import type { ListingCategory } from '../types.js';

const uid = (raw: string) => raw.replace(/[^a-zA-Z0-9]/g, '');

/** Controller with a shopping-bag handle: the GameMarket mark. */
export const Logo: React.FC<{ className?: string; title?: string }> = ({ className, title = 'GameMarket' }) => {
  const g = uid(useId());
  return (
    <svg className={className} viewBox="0 0 120 104" role="img" aria-label={title}>
      <defs>
        <linearGradient id={`${g}a`} x1="0" y1="0" x2="1" y2="1"><stop offset="0" stopColor="#8b5cf6" /><stop offset="1" stopColor="#5b21b6" /></linearGradient>
      </defs>
      <path d="M36 44V32a24 24 0 0 1 48 0v12" fill="none" stroke={`url(#${g}a)`} strokeWidth="9" strokeLinecap="round" />
      <path d="M26 44h68a16 16 0 0 1 15.4 20.3l-6.2 22A11 11 0 0 1 82 90l-9-11H47l-9 11a11 11 0 0 1-17.2-3.7l-6.2-22A16 16 0 0 1 26 44z" fill="#f5f3ff" />
      <path d="M26 44h68a16 16 0 0 1 12 5.4C103 56 96 60 60 60S17 56 14 49.4A16 16 0 0 1 26 44z" fill={`url(#${g}a)`} opacity=".9" />
      <g fill="#6d28d9"><rect x="31" y="57" width="16" height="5" rx="2.5" /><rect x="36.5" y="51.5" width="5" height="16" rx="2.5" /></g>
      <circle cx="83" cy="55" r="3.6" fill="#8b5cf6" /><circle cx="93" cy="62" r="3.6" fill="#8b5cf6" /><circle cx="73" cy="62" r="3.6" fill="#a78bfa" /><circle cx="83" cy="69" r="3.6" fill="#7c3aed" />
    </svg>
  );
};

export const Brand: React.FC = () => (
  <span className="brand"><Logo /><span>Game<i>Market</i></span></span>
);

/* -------- category glyphs -------- */
export const CategoryIcon: React.FC<{ category: ListingCategory | 'all'; size?: number }> = ({ category, size = 40 }) => {
  const g = uid(useId());
  const grad = <defs><linearGradient id={`${g}c`} x1="0" y1="0" x2="1" y2="1"><stop offset="0" stopColor="#c4b5fd" /><stop offset="1" stopColor="#7c3aed" /></linearGradient></defs>;
  const fill = `url(#${g}c)`;
  let body: React.ReactNode;
  switch (category) {
    case 'coaching':
      body = <><path d="M12 19h24a6 6 0 0 1 5.8 7.5l-2.2 8A4.5 4.5 0 0 1 31 36l-4-4.5H21L17 36a4.5 4.5 0 0 1-6.6-1.5l-2.2-8A6 6 0 0 1 12 19z" fill={fill} /><g fill="#0d0b1c"><rect x="14" y="24.5" width="9" height="3" rx="1.5" /><rect x="17" y="21.5" width="3" height="9" rx="1.5" /><circle cx="30" cy="24" r="2" /><circle cx="35" cy="28" r="2" /></g></>;
      break;
    case 'graphics_design':
      body = <><path d="M24 6C13 6 6 14 6 23c0 9 7 18 17 18 3 0 4-2 3-4-1-3 1-5 4-5h6c4 0 6-3 6-6C42 14 34 6 24 6z" fill={fill} /><g><circle cx="15" cy="22" r="3" fill="#fbbf24" /><circle cx="22" cy="14" r="3" fill="#f472b6" /><circle cx="32" cy="15" r="3" fill="#34d399" /></g></>;
      break;
    case 'video_editing':
      body = <><rect x="6" y="9" width="36" height="30" rx="7" fill={fill} /><path d="M20 17.5v13l11-6.5z" fill="#0d0b1c" /></>;
      break;
    case 'tournaments_events':
      body = <><path d="M14 8h20v10a10 10 0 0 1-20 0V8z" fill="#fbbf24" /><path d="M14 11H7c0 7 3 11 8 12M34 11h7c0 7-3 11-8 12" fill="none" stroke="#f59e0b" strokeWidth="3" /><rect x="21.5" y="27" width="5" height="8" fill="#f59e0b" /><rect x="15" y="35" width="18" height="5" rx="2" fill={fill} /></>;
      break;
    case 'community':
      body = <><circle cx="24" cy="16" r="7" fill={fill} /><path d="M10 40c0-8 6-13 14-13s14 5 14 13z" fill={fill} /><circle cx="10" cy="22" r="4.5" fill="#8b5cf6" opacity=".75" /><circle cx="38" cy="22" r="4.5" fill="#8b5cf6" opacity=".75" /></>;
      break;
    default:
      body = <><rect x="7" y="7" width="15" height="15" rx="4" fill={fill} /><rect x="26" y="7" width="15" height="15" rx="4" fill="#8b5cf6" opacity=".7" /><rect x="7" y="26" width="15" height="15" rx="4" fill="#8b5cf6" opacity=".7" /><rect x="26" y="26" width="15" height="15" rx="4" fill={fill} /></>;
  }
  return <svg viewBox="0 0 48 48" width={size} height={size} aria-hidden="true">{grad}{body}</svg>;
};

/** Stable small hash for choosing artwork variants. */
export function hashOf(text: string): number {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) { h ^= text.charCodeAt(i); h = Math.imul(h, 16777619); }
  return Math.abs(h);
}

const PALETTES: [string, string, string][] = [
  ['#1e1b4b', '#6d28d9', '#c4b5fd'], ['#0f172a', '#4338ca', '#a5b4fc'], ['#2e1065', '#9333ea', '#e9d5ff'],
  ['#172554', '#2563eb', '#93c5fd'], ['#3b0764', '#c026d3', '#f5d0fe'], ['#042f2e', '#7c3aed', '#99f6e4']
];

/** Listing artwork: a category glyph over a geometric gradient (varies by `seed`). */
export const ServiceArt: React.FC<{ category: ListingCategory | 'all'; seed: string }> = ({ category, seed }) => {
  const g = uid(useId());
  const h = hashOf(seed);
  const [a, b, c] = PALETTES[h % PALETTES.length];
  const angle = (h >> 3) % 60;
  return (
    <svg viewBox="0 0 200 200" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
      <defs>
        <linearGradient id={`${g}b`} x1="0" y1="0" x2="1" y2="1"><stop offset="0" stopColor={a} /><stop offset="1" stopColor={b} /></linearGradient>
        <radialGradient id={`${g}r`} cx=".7" cy=".25" r=".7"><stop offset="0" stopColor={c} stopOpacity=".55" /><stop offset="1" stopColor={c} stopOpacity="0" /></radialGradient>
      </defs>
      <rect width="200" height="200" fill={`url(#${g}b)`} />
      <rect width="200" height="200" fill={`url(#${g}r)`} />
      <g transform={`rotate(${angle} 100 100)`} opacity=".22" stroke={c} strokeWidth="1.2" fill="none">
        <path d="M-20 60 120 -40M-20 100 160 -30M-20 140 200 0M0 200 200 40" />
        <circle cx="150" cy="150" r="44" /><circle cx="150" cy="150" r="70" />
      </g>
      <g transform="translate(46 46) scale(2.3)"><CategoryIcon category={category} size={48} /></g>
    </svg>
  );
};

/* -------- hero & welcome backdrops -------- */
const Headset: React.FC<{ x: number; y: number; s: number; id: string }> = ({ x, y, s, id }) => (
  <g transform={`translate(${x} ${y}) scale(${s})`}>
    <path d="M-70 10C-70-70 70-70 70 10" fill="none" stroke={`url(#${id}h)`} strokeWidth="14" strokeLinecap="round" />
    <rect x="-86" y="-4" width="34" height="62" rx="16" fill={`url(#${id}h)`} /><rect x="52" y="-4" width="34" height="62" rx="16" fill={`url(#${id}h)`} />
    <path d="M-58 52C-50 84-20 92 6 90" fill="none" stroke="#a78bfa" strokeWidth="6" strokeLinecap="round" /><circle cx="12" cy="90" r="9" fill="#c4b5fd" />
  </g>
);

export const HeroArt: React.FC = () => {
  const g = uid(useId());
  return (
    <svg viewBox="0 0 600 300" preserveAspectRatio="xMaxYMid slice" aria-hidden="true">
      <defs>
        <linearGradient id={`${g}bg`} x1="0" y1="0" x2="1" y2="1"><stop offset="0" stopColor="#0b0920" /><stop offset=".55" stopColor="#2a1470" /><stop offset="1" stopColor="#5b21b6" /></linearGradient>
        <linearGradient id={`${g}h`} x1="0" y1="0" x2="1" y2="1"><stop offset="0" stopColor="#1f1a4a" /><stop offset="1" stopColor="#6d28d9" /></linearGradient>
        <radialGradient id={`${g}glow`} cx=".78" cy=".45" r=".5"><stop offset="0" stopColor="#a78bfa" stopOpacity=".7" /><stop offset="1" stopColor="#a78bfa" stopOpacity="0" /></radialGradient>
        <linearGradient id={`${g}fade`} x1="0" y1="0" x2="1" y2="0"><stop offset="0" stopColor="#0b0920" stopOpacity=".92" /><stop offset=".55" stopColor="#0b0920" stopOpacity=".25" /><stop offset="1" stopColor="#0b0920" stopOpacity="0" /></linearGradient>
      </defs>
      <rect width="600" height="300" fill={`url(#${g}bg)`} />
      <rect width="600" height="300" fill={`url(#${g}glow)`} />
      <g stroke="#a78bfa" strokeOpacity=".16" fill="none"><path d="M300 300 450 150 600 300M200 300 400 100 600 300M380 0 600 220M450 0 600 150" /><circle cx="470" cy="150" r="90" /><circle cx="470" cy="150" r="140" /></g>
      <Headset x={470} y={120} s={1.45} id={g} />
      <g fill="#c4b5fd" opacity=".8"><circle cx="330" cy="60" r="3" /><circle cx="560" cy="40" r="2" /><circle cx="390" cy="250" r="2.5" /><circle cx="570" cy="260" r="3" /></g>
      <rect width="600" height="300" fill={`url(#${g}fade)`} />
    </svg>
  );
};

export const WelcomeArt: React.FC = () => {
  const g = uid(useId());
  return (
    <svg viewBox="0 0 400 800" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
      <defs>
        <linearGradient id={`${g}bg`} x1="0" y1="0" x2="1" y2="1"><stop offset="0" stopColor="#0a0820" /><stop offset=".5" stopColor="#1a1050" /><stop offset="1" stopColor="#07060f" /></linearGradient>
        <linearGradient id={`${g}h`} x1="0" y1="0" x2="1" y2="1"><stop offset="0" stopColor="#1f1a4a" /><stop offset="1" stopColor="#7c3aed" /></linearGradient>
        <linearGradient id={`${g}band`} x1="0" y1="0" x2="1" y2="1"><stop offset="0" stopColor="#6d28d9" stopOpacity=".55" /><stop offset="1" stopColor="#6d28d9" stopOpacity="0" /></linearGradient>
        <radialGradient id={`${g}glow`} cx=".5" cy=".18" r=".6"><stop offset="0" stopColor="#7c3aed" stopOpacity=".55" /><stop offset="1" stopColor="#7c3aed" stopOpacity="0" /></radialGradient>
      </defs>
      <rect width="400" height="800" fill={`url(#${g}bg)`} />
      <path d="M-40 120 440 -40 440 60 -40 240z" fill={`url(#${g}band)`} /><path d="M-40 420 440 260 440 330 -40 500z" fill={`url(#${g}band)`} opacity=".6" />
      <rect width="400" height="800" fill={`url(#${g}glow)`} />
      <g stroke="#8b5cf6" strokeOpacity=".18" fill="none"><path d="M0 800 200 560 400 800M-100 800 200 500 500 800" />{[0, 1, 2, 3].map(i => <path key={i} d={`M0 ${640 + i * 40}H400`} />)}</g>
      <g opacity=".9"><Headset x={200} y={640} s={1.7} id={g} /></g>
      <rect y="520" width="400" height="280" fill="#07060f" opacity=".35" />
    </svg>
  );
};
