import { materialImage } from '../lib/materialImages';

const ART = {
  cement: (
    <g fill="currentColor">
      <rect x="26" y="46" width="46" height="24" rx="3" opacity="0.95" />
      <rect x="30" y="24" width="46" height="24" rx="3" opacity="0.65" transform="rotate(-8 30 24)" />
      <rect x="70" y="34" width="46" height="24" rx="3" opacity="0.8" transform="rotate(6 70 34)" />
      <path d="M36 56h26M36 62h18" stroke="#fff" strokeOpacity="0.5" strokeWidth="1.6" strokeLinecap="round" />
      <path d="M80 44h26M80 50h18" stroke="#fff" strokeOpacity="0.45" strokeWidth="1.6" strokeLinecap="round" />
    </g>
  ),
  steel: (
    <g stroke="currentColor" strokeWidth="4" strokeLinecap="round" fill="none">
      {[0, 1, 2, 3].map((i) => (
        <g key={i} opacity={0.55 + i * 0.12}>
          <path d={`M${28 + i * 9} 80 L${78 + i * 9} 18`} />
          <path d={`M${40 + i * 9} 56 l7 6 M${52 + i * 9} 41 l7 6 M${64 + i * 9} 26 l7 6`} strokeWidth="2.4" />
        </g>
      ))}
    </g>
  ),
  brick: (
    <g fill="currentColor">
      <rect x="22" y="26" width="34" height="15" rx="2" opacity="0.9" />
      <rect x="60" y="26" width="34" height="15" rx="2" opacity="0.6" />
      <rect x="98" y="26" width="34" height="15" rx="2" opacity="0.8" />
      <rect x="40" y="45" width="34" height="15" rx="2" opacity="0.7" />
      <rect x="78" y="45" width="34" height="15" rx="2" opacity="0.95" />
      <rect x="116" y="45" width="22" height="15" rx="2" opacity="0.5" />
      <rect x="22" y="64" width="34" height="15" rx="2" opacity="0.55" />
      <rect x="60" y="64" width="34" height="15" rx="2" opacity="0.85" />
      <rect x="98" y="64" width="34" height="15" rx="2" opacity="0.65" />
    </g>
  ),
  sand: (
    <g fill="currentColor">
      <path d="M22 80 L66 32 L110 80 Z" opacity="0.85" />
      <path d="M76 80 L108 44 L140 80 Z" opacity="0.55" />
      <circle cx="56" cy="24" r="2.4" opacity="0.6" />
      <circle cx="72" cy="18" r="1.8" opacity="0.45" />
      <circle cx="120" cy="28" r="2.2" opacity="0.5" />
      <circle cx="134" cy="20" r="1.6" opacity="0.4" />
      <path d="M36 74h96" stroke="#fff" strokeOpacity="0.25" strokeWidth="1.5" />
    </g>
  ),
  concrete: (
    <g fill="currentColor">
      <rect x="26" y="36" width="108" height="34" rx="17" opacity="0.9" />
      <rect x="38" y="44" width="10" height="18" rx="3" opacity="0.45" />
      <rect x="56" y="44" width="10" height="18" rx="3" opacity="0.45" />
      <rect x="74" y="44" width="10" height="18" rx="3" opacity="0.45" />
      <circle cx="44" cy="76" r="7" opacity="0.8" />
      <circle cx="112" cy="76" r="7" opacity="0.8" />
      <path d="M98 30h26l10 14" stroke="currentColor" strokeWidth="3" fill="none" opacity="0.6" strokeLinecap="round" />
    </g>
  ),
  pipe: (
    <g fill="currentColor">
      <rect x="22" y="30" width="116" height="16" rx="8" opacity="0.9" />
      <ellipse cx="138" cy="38" rx="7" ry="8" opacity="0.35" />
      <rect x="22" y="54" width="116" height="16" rx="8" opacity="0.65" />
      <ellipse cx="138" cy="62" rx="7" ry="8" opacity="0.28" />
      <path d="M30 38h20M30 62h20" stroke="#fff" strokeOpacity="0.35" strokeWidth="2" strokeLinecap="round" />
    </g>
  ),
  tile: (
    <g fill="currentColor">
      <rect x="28" y="20" width="32" height="32" rx="3" opacity="0.55" />
      <rect x="66" y="20" width="32" height="32" rx="3" opacity="0.85" />
      <rect x="104" y="20" width="28" height="32" rx="3" opacity="0.5" />
      <rect x="28" y="58" width="32" height="26" rx="3" opacity="0.7" />
      <rect x="66" y="58" width="32" height="26" rx="3" opacity="0.45" />
      <rect x="104" y="58" width="28" height="26" rx="3" opacity="0.8" />
      <path d="M73 26v20M73 64v14" stroke="#fff" strokeOpacity="0.4" strokeWidth="1.4" />
    </g>
  ),
  paint: (
    <g fill="currentColor">
      <path d="M42 34h64l-6 48H48Z" opacity="0.9" />
      <ellipse cx="74" cy="34" rx="32" ry="7" opacity="0.55" />
      <path d="M58 34V24a8 8 0 0 1 8-8h16a8 8 0 0 1 8 8v10" opacity="0.5" fill="none" stroke="currentColor" strokeWidth="3" />
      <path d="M118 44c6 8 9 13 9 18a9 9 0 0 1-18 0c0-5 3-10 9-18Z" opacity="0.7" />
      <path d="M55 50h44" stroke="#fff" strokeOpacity="0.4" strokeWidth="1.6" />
    </g>
  ),
  wood: (
    <g fill="currentColor">
      <rect x="20" y="28" width="120" height="15" rx="3" opacity="0.85" />
      <rect x="20" y="48" width="120" height="15" rx="3" opacity="0.6" />
      <rect x="20" y="68" width="120" height="12" rx="3" opacity="0.75" />
      <path d="M32 35c14 3 28-3 44 0M92 35c12 2 22-2 34 0" stroke="#fff" strokeOpacity="0.3" strokeWidth="1.2" fill="none" />
      <path d="M32 55c16 3 26-3 42 0M92 55c10 2 20-2 36 0" stroke="#fff" strokeOpacity="0.25" strokeWidth="1.2" fill="none" />
    </g>
  ),
};

export default function MaterialArt({ accent = 'cement', slug, className = '', label }) {
  const image = slug ? materialImage(slug) : null;

  if (image) {
    return (
      <div className={`art art--${accent} art--photo ${className}`}>
        <img
          className="art__img"
          src={image}
          alt={label || ''}
          loading="lazy"
          decoding="async"
        />
        <span className="art__sheen" aria-hidden="true" />
      </div>
    );
  }

  return (
    <div className={`art art--${accent} ${className}`} role="img" aria-label={label ? `${label} illustration` : undefined}>
      <svg viewBox="0 0 160 96" className="art__svg" aria-hidden="true">
        {ART[accent] || ART.cement}
      </svg>
      <span className="art__grid" aria-hidden="true" />
    </div>
  );
}
