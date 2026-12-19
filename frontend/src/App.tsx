import { useCallback, useEffect, useState } from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { MotionConfig } from 'motion/react';
import AppShell from './components/AppShell';
import { FloatingToastBar, type ToastNotice } from './components/ui/ActionFeedback';
import LandingPage from './pages/LandingPage';
import AdvisorPage from './pages/AdvisorPage';
import ExplorePage from './pages/ExplorePage';
import MapPage from './pages/MapPage';
import PipelinePage from './pages/PipelinePage';
import type { Persona } from './types/hexair';

const noopOffline = () => {};

export default function App() {
  const [persona, setPersona] = useState<Persona>('elder');
  const [selectedGroundId, setSelectedGroundId] = useState<string>('lodhi_gardens');
  const [toastNotice, setToastNotice] = useState<ToastNotice | null>(null);

  const handleNotify = useCallback((notice: ToastNotice) => {
    setToastNotice(notice);
  }, []);

  useEffect(() => {
    document.documentElement.dataset.theme = 'slate';
  }, []);

  useEffect(() => {
    if (!toastNotice) return;
    const timer = window.setTimeout(() => {
      setToastNotice((prev) => (prev?.id === toastNotice.id ? null : prev));
    }, 5000);
    return () => window.clearTimeout(timer);
  }, [toastNotice]);

  return (
    <MotionConfig reducedMotion="user">
      <BrowserRouter>
        <Routes>
          <Route
            path="/"
            element={
              <LandingPage
                persona={persona}
                onPersonaChange={setPersona}
                selectedGroundId={selectedGroundId}
                onSelectGround={setSelectedGroundId}
                onOfflineChange={noopOffline}
                onNotify={handleNotify}
              />
            }
          />
          <Route
            path="/advisor"
            element={
              <AppShell persona={persona} onPersonaChange={setPersona}>
                <AdvisorPage
                  persona={persona}
                  selectedGroundId={selectedGroundId}
                  onSelectGround={setSelectedGroundId}
                  onOfflineChange={noopOffline}
                  onNotify={handleNotify}
                />
              </AppShell>
            }
          />
          <Route
            path="/explore"
            element={
              <AppShell persona={persona} onPersonaChange={setPersona}>
                <ExplorePage persona={persona} onNotify={handleNotify} />
              </AppShell>
            }
          />
          <Route
            path="/map"
            element={
              <AppShell persona={persona} onPersonaChange={setPersona}>
                <MapPage
                  persona={persona}
                  selectedGroundId={selectedGroundId}
                  onSelectGround={setSelectedGroundId}
                  onOfflineChange={noopOffline}
                  onNotify={handleNotify}
                />
              </AppShell>
            }
          />
          <Route
            path="/pipeline"
            element={
              <AppShell persona={persona} onPersonaChange={setPersona}>
                <PipelinePage onOfflineChange={noopOffline} onNotify={handleNotify} />
              </AppShell>
            }
          />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
        <FloatingToastBar notice={toastNotice} onClose={() => setToastNotice(null)} />
      </BrowserRouter>
    </MotionConfig>
  );
}
