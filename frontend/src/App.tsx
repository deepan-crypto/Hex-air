import { useEffect, useState } from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import AppShell, { type UiTheme } from './components/AppShell';
import LandingPage from './pages/LandingPage';
import AdvisorPage from './pages/AdvisorPage';
import MapPage from './pages/MapPage';
import PipelinePage from './pages/PipelinePage';
import type { Persona } from './types/hexair';

export default function App() {
  const [persona, setPersona] = useState<Persona>('elder');
  const [theme, setTheme] = useState<UiTheme>('slate');
  const [selectedGroundId, setSelectedGroundId] = useState<string>('lodhi_gardens');
  const [offline, setOffline] = useState<boolean>(false);

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
  }, [theme]);

  return (
    <BrowserRouter>
      <AppShell
        persona={persona}
        onPersonaChange={setPersona}
        theme={theme}
        onThemeChange={setTheme}
        offline={offline}
      >
        <Routes>
          <Route
            path="/"
            element={
              <LandingPage
                persona={persona}
                selectedGroundId={selectedGroundId}
                onSelectGround={setSelectedGroundId}
                onOfflineChange={setOffline}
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
                onOfflineChange={setOffline}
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
                onOfflineChange={setOffline}
              />
            }
          />
          <Route
            path="/pipeline"
            element={<PipelinePage onOfflineChange={setOffline} />}
          />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </AppShell>
    </BrowserRouter>
  );
}
