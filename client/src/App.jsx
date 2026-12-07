import { useEffect } from 'react';
import { Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { useAuth } from './context/AuthContext';
import Layout from './components/Layout';
import { Spinner } from './components/ui';

import Landing from './pages/Landing';
import Materials from './pages/Materials';
import Compare from './pages/Compare';
import SupplierProfile from './pages/SupplierProfile';
import Suppliers from './pages/Suppliers';
import Login from './pages/Login';
import Register from './pages/Register';
import AuthCallback from './pages/AuthCallback';
import Dashboard from './pages/Dashboard';
import Inquiries from './pages/Inquiries';
import SupplierStudio from './pages/SupplierStudio';
import Admin from './pages/Admin';
import Account from './pages/Account';
import NotFound from './pages/NotFound';

function ScrollToTop() {
  const { pathname, hash } = useLocation();
  useEffect(() => {
    if (hash) {
      let attempts = 0;
      let timer;
      // Sections such as #saved and #catalogue render only after their API
      // data arrives, so retry briefly instead of scrolling to the top.
      const scrollToHash = () => {
        const el = document.getElementById(decodeURIComponent(hash.slice(1)));
        if (el) {
          el.scrollIntoView({ behavior: 'smooth', block: 'start' });
          return;
        }
        if (attempts < 20) {
          attempts += 1;
          timer = window.setTimeout(scrollToHash, 100);
        }
      };
      scrollToHash();
      return () => window.clearTimeout(timer);
    }
    window.scrollTo({ top: 0, behavior: 'instant' in window ? 'instant' : 'auto' });
    return undefined;
  }, [pathname, hash]);
  return null;
}

function Protected({ roles, children }) {
  const { user, loading } = useAuth();
  const location = useLocation();

  if (loading) {
    return (
      <div className="page-loader">
        <Spinner label="Checking your session" />
        <p>Loading your workspace…</p>
      </div>
    );
  }

  if (!user) {
    return <Navigate to="/login" replace state={{ from: location.pathname + location.search + location.hash }} />;
  }

  // A bootstrapped admin receives a one-time password. Keep them on the account
  // page until it has been replaced; the API blocks admin routes as well.
  if (user.mustChangePassword && location.pathname !== '/account') {
    return <Navigate to="/account" replace />;
  }

  if (roles && !roles.includes(user.role)) {
    return <Navigate to={user.role === 'supplier' ? '/supplier' : user.role === 'admin' ? '/admin' : '/dashboard'} replace />;
  }

  return children;
}

export default function App() {
  return (
    <>
      <ScrollToTop />
      <Routes>
        <Route element={<Layout />}>
          <Route index element={<Landing />} />
          <Route path="materials" element={<Materials />} />
          <Route path="materials/:slug" element={<Compare />} />
          <Route path="suppliers" element={<Suppliers />} />
          <Route path="suppliers/:id" element={<SupplierProfile />} />
          <Route path="login" element={<Login />} />
          <Route path="register" element={<Register />} />
          <Route path="auth/callback" element={<AuthCallback />} />
          <Route
            path="dashboard"
            element={
              <Protected roles={['contractor']}>
                <Dashboard />
              </Protected>
            }
          />
          <Route
            path="inquiries"
            element={
              <Protected roles={['contractor', 'supplier', 'admin']}>
                <Inquiries />
              </Protected>
            }
          />
          <Route
            path="supplier"
            element={
              <Protected roles={['supplier']}>
                <SupplierStudio />
              </Protected>
            }
          />
          <Route
            path="admin"
            element={
              <Protected roles={['admin']}>
                <Admin />
              </Protected>
            }
          />
          <Route
            path="account"
            element={
              <Protected roles={['contractor', 'supplier', 'admin']}>
                <Account />
              </Protected>
            }
          />
          <Route path="*" element={<NotFound />} />
        </Route>
      </Routes>
    </>
  );
}
