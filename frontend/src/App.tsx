import { useEffect, useState } from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { MotionConfig } from 'motion/react';
import AppShell from './components/AppShell';
import LandingPage from './pages/LandingPage';
import AdvisorPage from './pages/AdvisorPage';
import MapPage from './pages/MapPage';
import PipelinePage from './pages/PipelinePage';
import type { Persona } from './types/hexair';

const noopOffline = () => {};

export default function App() {
  const [persona, setPersona] = useState<Persona>('elder');
  const [selectedGroundId, setSelectedGroundId] = useState<string>('lodhi_gardens');

  useEffect(() => {
    document.documentElement.dataset.theme = 'slate';
  }, []);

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
                />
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
                />
              </AppShell>
            }
          />
          <Route
            path="/pipeline"
            element={
              <AppShell persona={persona} onPersonaChange={setPersona}>
                <PipelinePage onOfflineChange={noopOffline} />
              </AppShell>
            }
          />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </BrowserRouter>
    </MotionConfig>
  );
}
