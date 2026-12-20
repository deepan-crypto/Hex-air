import React from 'react';
import { Link, useLocation } from 'react-router-dom';
import { getPersonaUiMeta } from '../data/roadCorridors';
import type { Persona } from '../types/hexair';

interface AppShellProps {
  persona: Persona;
  onPersonaChange: (p: Persona) => void;
  children: React.ReactNode;
}

const NAV_ITEMS = [
  { to: '/advisor', label: 'Road Advisor' },
  { to: '/explore', label: 'Explore City' },
  { to: '/map', label: 'Map & Graph' },
  { to: '/pipeline', label: 'Pipeline' },
];

export default function AppShell({
  persona,
  onPersonaChange,
  children,
}: AppShellProps) {
  const { pathname } = useLocation();
  const isElder = persona === 'elder';
  const walkMeta = getPersonaUiMeta('elder');
  const carMeta = getPersonaUiMeta('cricket');

  return (
    <div className="min-h-screen flex flex-col max-w-[1440px] mx-auto bg-surface border-x border-outline transition-colors duration-200">
      {/* Crisp 2px top structural hairline */}
      <div className="h-[2px] w-full bg-primary" aria-hidden="true" />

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
            <span className="font-headline text-headline-md tracking-tight text-on-surface">hex-air-lane</span>
          </Link>
          <span className="inline-flex items-center gap-xs font-mono text-mono-sm tabular-nums text-ink-muted border border-outline px-xs py-xs bg-canvas">
            <span className="relative flex h-2 w-2">
              <span className="animate-beacon absolute inline-flex h-full w-full rounded-full bg-cpcb-good opacity-75" />
              <span className="relative inline-flex rounded-full h-2 w-2 bg-cpcb-good" />
            </span>
            DELHI WINTER ROAD ADVISOR · AWS: hexair
          </span>
        </div>

        {/* Center: Plain underline nav tabs */}
        <nav aria-label="Primary sections" className="flex items-stretch self-stretch">
          <div role="tablist" aria-label="hex-air-lane views" className="flex items-stretch gap-xl">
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
                      ? 'px-md py-md border-b-2 border-primary bg-canvas text-on-surface font-title text-title-sm font-semibold flex items-center gap-xs transition-colors duration-150'
                      : 'px-xs py-md border-b-2 border-transparent text-ink-muted hover:text-on-surface font-title text-title-sm flex items-center transition-colors duration-150'
                  }
                >
                  {active && <span className="h-1.5 w-1.5 bg-primary inline-block" aria-hidden="true" />}
                  <span>{item.label}</span>
                </Link>
              );
            })}
          </div>
        </nav>

        {/* Right: Segmented Persona Toggle + Overview link */}
        <div className="flex flex-wrap items-center gap-md py-xs">
          <div role="group" aria-label="Activity profile" className="inline-flex border border-outline rounded-sm overflow-hidden">
            <button
              id="btn-elder"
              type="button"
              aria-pressed={isElder}
              onClick={() => onPersonaChange('elder')}
              className={
                isElder
                  ? 'px-md py-xs bg-primary text-on-primary font-label text-label-xs transition-all duration-150 cursor-pointer inline-flex items-center gap-xs'
                  : 'px-md py-xs bg-surface text-on-surface font-label text-label-xs hover:bg-surface-subtle transition-all duration-150 cursor-pointer'
              }
            >
              {isElder && <span aria-hidden="true">●</span>}
              <span>{walkMeta.label}</span>
            </button>
            <button
              id="btn-cricket"
              type="button"
              aria-pressed={!isElder}
              onClick={() => onPersonaChange('cricket')}
              className={
                !isElder
                  ? 'px-md py-xs bg-primary text-on-primary border-l border-outline font-label text-label-xs transition-all duration-150 cursor-pointer inline-flex items-center gap-xs'
                  : 'px-md py-xs bg-surface text-on-surface border-l border-outline font-label text-label-xs hover:bg-surface-subtle transition-all duration-150 cursor-pointer'
              }
            >
              {!isElder && <span aria-hidden="true">●</span>}
              <span>{carMeta.label}</span>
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

      {children}

      {/* Minimal 32px Footer */}
      <footer className="min-h-[32px] border-t border-outline bg-canvas px-xl py-sm flex flex-wrap items-center justify-between gap-md transition-colors duration-200">
        <p className="font-mono text-mono-sm tabular-nums text-ink-muted">
          Live AQI: OpenAQ v3 · Model AQ &amp; Visibility: Open-Meteo.com (CC BY 4.0) &amp; Copernicus CAMS · Corridors: SIMULATED_CURATED
        </p>
        <p className="font-mono text-mono-sm text-ink-muted">
          Decision-support prototype — not medical, traffic-safety, or live navigation advice.
        </p>
      </footer>
    </div>
  );
}
