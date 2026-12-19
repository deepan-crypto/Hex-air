import React from 'react';
import { Link, useLocation } from 'react-router-dom';
import type { Persona } from '../types/hexair';

export type UiTheme = 'light' | 'slate' | 'dark';

interface AppShellProps {
  persona: Persona;
  onPersonaChange: (p: Persona) => void;
  theme: UiTheme;
  onThemeChange: (t: UiTheme) => void;
  offline: boolean;
  children: React.ReactNode;
}

const NAV_ITEMS = [
  { to: '/advisor', label: 'Advisor' },
  { to: '/map', label: 'Map & Graph' },
  { to: '/pipeline', label: 'Pipeline' },
];

const THEME_OPTIONS: { id: UiTheme; label: string }[] = [
  { id: 'light', label: 'Light' },
  { id: 'slate', label: 'Slate' },
  { id: 'dark', label: 'Dark' },
];

export default function AppShell({
  persona,
  onPersonaChange,
  theme,
  onThemeChange,
  offline,
  children,
}: AppShellProps) {
  const { pathname } = useLocation();
  const isElder = persona === 'elder';

  return (
    <div className="min-h-screen flex flex-col max-w-[1440px] mx-auto bg-surface border-x border-outline transition-colors duration-200">
      {/* Subtle 2px top atmospheric gradient bar */}
      <div
        className="h-[2px] w-full bg-gradient-to-r from-[#1F7A5A] via-[#38BDF8] to-[#8E2F3B]"
        aria-hidden="true"
      />

      {/* 1. TOP BAR (52px min-height, 1px bottom border) */}
      <header className="min-h-[52px] bg-surface border-b border-outline px-xl flex flex-wrap items-center justify-between gap-lg transition-colors duration-200">
        {/* Left: Minimalist hexagon outline mark + HEXAIR + DELHI NCR */}
        <div className="flex items-center gap-md">
          <Link to="/" className="flex items-center gap-sm text-on-surface group">
            <svg
              width="20"
              height="20"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.75"
              aria-hidden="true"
              className="text-on-surface shrink-0 transition-transform duration-200 group-hover:rotate-30"
            >
              <polygon points="12 2 21 7 21 17 12 22 3 17 3 7 12 2" />
            </svg>
            <span className="font-headline text-headline-md tracking-tight text-on-surface">HEXAIR</span>
          </Link>
          <span className="inline-flex items-center gap-xs font-mono text-mono-sm tabular-nums text-ink-muted border border-outline px-xs py-xs bg-canvas">
            <span className="relative flex h-2 w-2">
              <span className="animate-beacon absolute inline-flex h-full w-full rounded-full bg-cpcb-good opacity-75" />
              <span className="relative inline-flex rounded-full h-2 w-2 bg-cpcb-good" />
            </span>
            DELHI NCR
          </span>
        </div>

        {/* Center: Plain underline nav tabs */}
        <nav aria-label="Primary sections" className="flex items-stretch self-stretch">
          <div role="tablist" aria-label="HexAir views" className="flex items-stretch gap-xl">
            {NAV_ITEMS.map((item) => {
              const active = pathname === item.to;
              return (
                <Link
                  key={item.to}
                  role="tab"
                  to={item.to}
                  aria-selected={active}
                  className={
                    active
                      ? 'px-xs py-md border-b-2 border-primary text-on-surface font-title text-title-sm flex items-center transition-colors duration-150'
                      : 'px-xs py-md border-b-2 border-transparent text-ink-muted hover:text-on-surface font-title text-title-sm flex items-center transition-colors duration-150'
                  }
                >
                  <span>{item.label}</span>
                </Link>
              );
            })}
          </div>
        </nav>

        {/* Right: Theme Switcher + Segmented Persona Toggle + Overview link */}
        <div className="flex flex-wrap items-center gap-md py-xs">
          <div role="group" aria-label="Theme selector" className="inline-flex border border-outline rounded-sm overflow-hidden">
            {THEME_OPTIONS.map((t, idx) => {
              const active = theme === t.id;
              return (
                <button
                  key={t.id}
                  type="button"
                  aria-pressed={active}
                  onClick={() => onThemeChange(t.id)}
                  className={`px-sm py-xs font-mono text-mono-sm transition-colors duration-150 cursor-pointer ${
                    idx > 0 ? 'border-l border-outline' : ''
                  } ${
                    active
                      ? 'bg-surface-subtle text-on-surface font-semibold'
                      : 'bg-surface text-ink-muted hover:text-on-surface'
                  }`}
                >
                  {t.label}
                </button>
              );
            })}
          </div>

          <div role="group" aria-label="Activity profile" className="inline-flex border border-outline rounded-sm overflow-hidden">
            <button
              id="btn-elder"
              type="button"
              aria-pressed={isElder}
              onClick={() => onPersonaChange('elder')}
              className={
                isElder
                  ? 'px-md py-xs bg-primary text-on-primary font-label text-label-xs transition-all duration-150 cursor-pointer'
                  : 'px-md py-xs bg-surface text-on-surface font-label text-label-xs hover:bg-surface-subtle transition-all duration-150 cursor-pointer'
              }
            >
              Elder Walk
            </button>
            <button
              id="btn-cricket"
              type="button"
              aria-pressed={!isElder}
              onClick={() => onPersonaChange('cricket')}
              className={
                !isElder
                  ? 'px-md py-xs bg-primary text-on-primary border-l border-outline font-label text-label-xs transition-all duration-150 cursor-pointer'
                  : 'px-md py-xs bg-surface text-on-surface border-l border-outline font-label text-label-xs hover:bg-surface-subtle transition-all duration-150 cursor-pointer'
              }
            >
              Cricket Team
            </button>
          </div>

          <Link
            to="/"
            className="font-body text-body-md text-ink-muted hover:text-on-surface transition-colors duration-150"
          >
            ← Overview
          </Link>
        </div>
      </header>

      {/* Visible API_OFFLINE_DEMO banner only when live API is unreachable */}
      {offline && (
        <div
          role="status"
          className="bg-pipeline-gradient border-b border-outline px-xl py-xs flex flex-wrap items-center justify-between gap-sm font-mono text-mono-sm text-on-surface"
        >
          <span>
            <strong>API_OFFLINE_DEMO</strong> · Live API unreachable or <code className="px-xs bg-surface border border-outline">VITE_API_BASE_URL</code> unset — interactive demo mode active.
          </span>
          <span className="text-ink-muted">Decision-support prototype — not medical advice.</span>
        </div>
      )}

      {children}

      {/* Minimal 32px Footer */}
      <footer className="min-h-[32px] border-t border-outline bg-canvas px-xl py-sm flex flex-wrap items-center justify-between gap-md transition-colors duration-200">
        <p className="font-mono text-mono-sm tabular-nums text-ink-muted">
          Data: OpenAQ v3 · Weather &amp; AQ: Open-Meteo.com (CC BY 4.0) &amp; Copernicus CAMS · Grounds: SIMULATED_CURATED · Distances: straight-line estimate
        </p>
        <p className="font-mono text-mono-sm text-ink-muted">
          Decision-support prototype, not medical advice.
        </p>
      </footer>
    </div>
  );
}
