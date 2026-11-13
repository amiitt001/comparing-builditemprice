import { Link } from 'react-router-dom';
import { ArrowRight, SearchIcon, ShieldIcon } from '../components/Icons';

export default function NotFound() {
  return (
    <div className="page notfound">
      <div className="container notfound__inner">
        <p className="eyebrow">404 · Page not found</p>
        <h1>
          This aisle is <em>empty.</em>
        </h1>
        <p>
          The page you were looking for has moved, been renamed, or never made it off the drawing
          board. The rate board is still where you left it.
        </p>
        <div className="notfound__actions">
          <Link to="/materials" className="btn btn--primary">
            <SearchIcon size={16} /> Compare materials
          </Link>
          <Link to="/" className="btn btn--secondary">
            Back to home
          </Link>
        </div>
        <div className="notfound__note">
          <ShieldIcon size={16} />
          <span>Looking for a supplier? The directory is always open.</span>
          <Link to="/suppliers" className="text-link">
            Supplier directory <ArrowRight size={13} />
          </Link>
        </div>
      </div>
    </div>
  );
}
