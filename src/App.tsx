import { useEffect } from 'react';
import { Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { AppShell } from '@/components/layout/AppShell';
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

export default function App() {
  return (
    <>
      <ScrollToTop />
      <Routes>
        <Route element={<AppShell />}>
          <Route path="/" element={<OverviewPage />} />
          <Route path="/replay" element={<ReplayPage />} />
          <Route path="/replay/:clipId" element={<ReplayPage />} />
          <Route path="/search" element={<SearchPage />} />
          <Route path="/clues" element={<CluesPage />} />
          <Route path="/ledger" element={<LedgerPage />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Route>
      </Routes>
    </>
  );
}
