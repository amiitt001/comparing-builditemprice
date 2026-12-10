import { useEffect, useRef, useState } from 'react';
import { Link, NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import { useLocation as useGeoLocation } from '../context/LocationContext';
import Logo from './Logo';
import CitySelect from './CitySelect';
import { Avatar } from './ui';
import { roleLabel } from '../lib/format';
import {
  BookmarkIcon,
  ChevronDown,
  LogoutIcon,
  MailIcon,
  MenuIcon,
  CloseIcon,
  ShieldIcon,
  ChartIcon,
  UserIcon,
  BuildingIcon,
  LocateIcon,
} from './Icons';

function navFor(role) {
  if (role === 'supplier') {
    return [
      { to: '/supplier', label: 'Supplier studio' },
      { to: '/materials', label: 'Materials' },
      { to: '/inquiries', label: 'Inquiries' },
    ];
  }
  if (role === 'admin') {
    return [
      { to: '/admin', label: 'Admin panel' },
      { to: '/materials', label: 'Materials' },
      { to: '/suppliers', label: 'Suppliers' },
      { to: '/inquiries', label: 'Inquiries' },
    ];
  }
  if (role === 'contractor') {
    return [
      { to: '/dashboard', label: 'Dashboard' },
      { to: '/materials', label: 'Materials' },
      { to: '/suppliers', label: 'Suppliers' },
      { to: '/inquiries', label: 'Inquiries' },
    ];
  }
  return [
    { to: '/materials', label: 'Materials' },
    { to: '/suppliers', label: 'Suppliers' },
    { to: '/#how-it-works', label: 'How it works' },
  ];
}

export default function Layout() {
  const { user, logout } = useAuth();
  const { toast } = useToast();
  const navigate = useNavigate();
  const location = useLocation();
  const { detect: detectLocation, active: locationActive } = useGeoLocation();
  const [menuOpen, setMenuOpen] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const menuRef = useRef(null);

  useEffect(() => {
    setMenuOpen(false);
    setMobileOpen(false);
  }, [location.pathname, location.search, location.hash]);

  useEffect(() => {
    const onClick = (e) => {
      if (menuOpen && menuRef.current && !menuRef.current.contains(e.target)) setMenuOpen(false);
    };
    document.addEventListener('mousedown', onClick);
    return () => document.removeEventListener('mousedown', onClick);
  }, [menuOpen]);

  const links = navFor(user?.role);

  const handleLogout = async () => {
    await logout();
    toast('Signed out. See you soon.', 'info');
    navigate('/');
  };

  // Ask for the location only in response to this click, then open the nearby
  // view. If detection fails the page shows the error and manual fallbacks.
  const handleNearby = () => {
    if (!locationActive) detectLocation();
    setMobileOpen(false);
    navigate('/suppliers?nearby=1');
  };

  // The header picker is a global filter. On catalogue pages the URL is the
  // source of truth, so mirror the choice there instead of leaving a stale
  // ?city= value overriding the shared city state.
  const handleHeaderCity = (next) => {
    const path = location.pathname;
    const isCatalogue =
      path === '/materials' || path === '/suppliers' || path.startsWith('/materials/');
    if (!isCatalogue) return;
    const params = new URLSearchParams(location.search);
    if (next) params.set('city', next);
    else params.delete('city');
    const search = params.toString();
    navigate(
      { pathname: path, search: search ? `?${search}` : '', hash: location.hash },
      { replace: true },
    );
  };

  return (
    <div className="app-shell">
      <a href="#main-content" className="skip-link">
        Skip to main content
      </a>
      <header className="site-head">
        <div className="container site-head__inner">
          <Logo />

          <nav className="site-nav" aria-label="Primary">
            {links.map((l) =>
              l.to.includes('#') ? (
                <a key={l.to} href={l.to} className="site-nav__link">
                  {l.label}
                </a>
              ) : (
                <NavLink
                  key={l.to}
                  to={l.to}
                  className={({ isActive }) => `site-nav__link${isActive ? ' is-active' : ''}`}
                >
                  {l.label}
                </NavLink>
              ),
            )}
          </nav>

          <div className="site-head__actions">
            <button
              type="button"
              className={`nearby-btn nearby-btn--head${locationActive ? ' is-active' : ''}`}
              onClick={handleNearby}
              title="Find suppliers near me"
            >
              <LocateIcon size={15} />
              <span className="nearby-btn__label">Nearby</span>
            </button>

            <CitySelect
              id="header-city"
              className="city-select--head"
              onChange={handleHeaderCity}
            />

            {user ? (
              <div className="user-menu" ref={menuRef}>
                <button
                  type="button"
                  className="user-menu__trigger"
                  onClick={() => setMenuOpen((v) => !v)}
                  aria-expanded={menuOpen}
                  aria-haspopup="menu"
                >
                  <Avatar name={user.name} size={34} />
                  <span className="user-menu__name">{user.name.split(' ')[0]}</span>
                  <ChevronDown size={14} />
                </button>
                {menuOpen && (
                  <div className="user-menu__panel" role="menu">
                    <div className="user-menu__head">
                      <strong>{user.name}</strong>
                      <span>{roleLabel[user.role]}</span>
                      <span className="user-menu__email">{user.email}</span>
                    </div>
                    {user.role === 'contractor' && (
                      <>
                        <Link to="/dashboard" role="menuitem">
                          <ChartIcon size={16} /> Dashboard
                        </Link>
                        <Link to="/inquiries" role="menuitem">
                          <MailIcon size={16} /> My inquiries
                        </Link>
                        <Link to="/dashboard#saved" role="menuitem">
                          <BookmarkIcon size={16} /> Saved suppliers
                        </Link>
                      </>
                    )}
                    {user.role === 'supplier' && (
                      <>
                        <Link to="/supplier" role="menuitem">
                          <BuildingIcon size={16} /> Supplier studio
                        </Link>
                        <Link to="/inquiries" role="menuitem">
                          <MailIcon size={16} /> Inquiries
                        </Link>
                      </>
                    )}
                    {user.role === 'admin' && (
                      <Link to="/admin" role="menuitem">
                        <ShieldIcon size={16} /> Admin panel
                      </Link>
                    )}
                    <Link to="/account" role="menuitem">
                      <UserIcon size={16} /> Account settings
                    </Link>
                    <button type="button" role="menuitem" onClick={handleLogout}>
                      <LogoutIcon size={16} /> Sign out
                    </button>
                  </div>
                )}
              </div>
            ) : (
              <div className="site-head__auth">
                <Link to="/login" className="btn btn--ghost btn--sm">
                  Sign in
                </Link>
                <Link to="/register" className="btn btn--primary btn--sm">
                  Get started
                </Link>
              </div>
            )}

            <button
              type="button"
              className="icon-btn site-head__burger"
              onClick={() => setMobileOpen((v) => !v)}
              aria-label="Toggle navigation"
              aria-expanded={mobileOpen}
            >
              {mobileOpen ? <CloseIcon size={20} /> : <MenuIcon size={20} />}
            </button>
          </div>
        </div>

        {mobileOpen && (
          <div className="mobile-nav">
            <div className="container">
              <CitySelect id="mobile-city" className="city-select--mobile" onChange={handleHeaderCity} />
              <button
                type="button"
                className={`nearby-btn nearby-btn--mobile${locationActive ? ' is-active' : ''}`}
                onClick={handleNearby}
              >
                <LocateIcon size={16} />
                {locationActive ? 'Nearby suppliers' : 'Find suppliers near me'}
              </button>
              {links.map((l) => (
                <NavLink key={l.to} to={l.to} className="mobile-nav__link">
                  {l.label}
                </NavLink>
              ))}
              {!user && (
                <div className="mobile-nav__auth">
                  <Link to="/login" className="btn btn--secondary btn--md">
                    Sign in
                  </Link>
                  <Link to="/register" className="btn btn--primary btn--md">
                    Create account
                  </Link>
                </div>
              )}
            </div>
          </div>
        )}
      </header>

      <main className="site-main" id="main-content" tabIndex={-1}>
        <Outlet />
      </main>

      <footer className="site-foot">
        <div className="container">
          <div className="site-foot__grid">
            <div className="site-foot__brand">
              <Logo />
              <p>
                A procurement workspace for Indian construction. Compare live material rates from
                verified local suppliers before you commit.
              </p>
              <span className="site-foot__note">Prices are indicative and updated by suppliers.</span>
            </div>
            <div>
              <h4>Browse</h4>
              <Link to="/materials">All materials</Link>
              <Link to="/materials?category=Cement">Cement</Link>
              <Link to="/materials?category=Steel%20%26%20TMT">TMT steel</Link>
              <Link to="/materials?category=Sand%20%26%20Aggregates">Sand &amp; aggregates</Link>
            </div>
            <div>
              <h4>Suppliers</h4>
              <Link to="/suppliers">Supplier directory</Link>
              <Link to="/register?role=supplier">List your business</Link>
              <Link to="/supplier">Supplier studio</Link>
              <Link to="/login">Supplier sign in</Link>
            </div>
            <div>
              <h4>Platform</h4>
              <Link to="/dashboard">Contractor dashboard</Link>
              <Link to="/inquiries">Inquiries</Link>
              <Link to="/admin">Admin panel</Link>
              <Link to="/register">Create account</Link>
            </div>
          </div>
          <div className="site-foot__bottom">
            <span>© {new Date().getFullYear()} BuildPrice · Unified Mentor capstone project</span>
            <span>Built for contractors, builders and material suppliers across India.</span>
          </div>
        </div>
      </footer>
    </div>
  );
}
