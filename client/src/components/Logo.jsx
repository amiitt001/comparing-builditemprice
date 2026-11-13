import { Link } from 'react-router-dom';

export default function Logo({ to = '/', variant = 'dark', compact = false }) {
  return (
    <Link to={to} className={`logo logo--${variant}`} aria-label="BuildPrice home">
      <svg className="logo__mark" viewBox="0 0 40 40" aria-hidden="true">
        <rect width="40" height="40" rx="10" className="logo__plate" />
        <path d="M8 28V17l8-5v16H8Z" className="logo__bar logo__bar--amber" />
        <path d="M19 28V12l8-5v21h-8Z" className="logo__bar logo__bar--light" />
        <path d="M30 28v-6l3-2v8h-3Z" className="logo__bar logo__bar--muted" />
      </svg>
      {!compact && (
        <span className="logo__text">
          Build<span>Price</span>
        </span>
      )}
    </Link>
  );
}
