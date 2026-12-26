import { useEffect } from 'react';
import { Navigate, Outlet, Route, Routes, useLocation } from 'react-router-dom';
import { AppShell } from '@/components/layout/AppShell';
import { useAuth } from '@/state/AuthStore';
import LoginPage from '@/pages/LoginPage';
import OverviewPage from '@/pages/OverviewPage';
import ReplayPage from '@/pages/ReplayPage';
import SearchPage from '@/pages/SearchPage';
import CluesPage from '@/pages/CluesPage';
import LedgerPage from '@/pages/LedgerPage';

function ScrollToTop() {
  const { pathname } = useLocation();
  useEffect(() => {
    window.scrollTo({ top: 0, behavior: 'auto' });
  }, [pathname]);
  return null;
}

function RequireAuth() {
  const { status, session } = useAuth();
  const location = useLocation();
  if (status === 'loading') {
    return (
      <div className="app-boot" role="status" aria-live="polite">
        <span className="request-spinner" aria-hidden="true" />
        <span>正在验证登录状态…</span>
      </div>
    );
  }
  if (!session) {
    const from = `${location.pathname}${location.search}${location.hash}`;
    return <Navigate to="/login" replace state={{ from }} />;
  }
  return <Outlet />;
}

export default function App() {
  return (
    <>
      <ScrollToTop />
      <Routes>
        <Route path="/login" element={<LoginPage />} />
        <Route element={<RequireAuth />}>
          <Route element={<AppShell />}>
            <Route path="/" element={<OverviewPage />} />
            <Route path="/replay" element={<ReplayPage />} />
            <Route path="/replay/:clipId" element={<ReplayPage />} />
            <Route path="/search" element={<SearchPage />} />
            <Route path="/clues" element={<CluesPage />} />
            <Route path="/ledger" element={<LedgerPage />} />
          </Route>
        </Route>
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </>
  );
}
