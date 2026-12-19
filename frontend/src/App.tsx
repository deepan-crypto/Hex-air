import { useEffect, useState } from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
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
    <BrowserRouter>
      <AppShell persona={persona} onPersonaChange={setPersona}>
        <Routes>
          <Route
            path="/"
            element={
              <LandingPage
                persona={persona}
                selectedGroundId={selectedGroundId}
                onSelectGround={setSelectedGroundId}
                onOfflineChange={noopOffline}
              />
            }
          />
          <Route
            path="/advisor"
            element={
              <AdvisorPage
                persona={persona}
                selectedGroundId={selectedGroundId}
                onSelectGround={setSelectedGroundId}
                onOfflineChange={noopOffline}
              />
            }
          />
          <Route
            path="/map"
            element={
              <MapPage
                persona={persona}
                selectedGroundId={selectedGroundId}
                onSelectGround={setSelectedGroundId}
                onOfflineChange={noopOffline}
              />
            }
          />
          <Route
            path="/pipeline"
            element={<PipelinePage onOfflineChange={noopOffline} />}
          />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </AppShell>
    </BrowserRouter>
  );
}
