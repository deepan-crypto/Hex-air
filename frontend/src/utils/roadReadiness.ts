import type { ExposureBand } from '../types/hexair';

export type ImdFogTier =
  | 'VERY_DENSE_FOG'
  | 'DENSE_FOG'
  | 'MODERATE_FOG'
  | 'SHALLOW_FOG'
  | 'CLEAR'
  | 'UNKNOWN';

export type RoadReadinessCode =
  | 'GO_LOW_HAZARD'
  | 'CAUTION_MASK_OR_SLOW'
  | 'DELAY_OR_REROUTE'
  | 'AVOID_ROAD_NOW'
  | 'INSUFFICIENT_DATA';

export interface ImdFogResult {
  tier: ImdFogTier;
  label: string;
  visibilityM: number | null;
  hex: string;
  barClass: string;
  textClass: string;
  borderLeftClass: string;
  fogFlags: string[];
}

export interface RoadReadinessResult {
  shortBadge: 'GO' | 'CAUTION' | 'DELAY' | 'AVOID' | 'UNAVAILABLE';
  code: RoadReadinessCode;
  label: string;
  summary: string;
  hex: string;
  barClass: string;
  textClass: string;
  bannerClasses: string;
  fog: ImdFogResult;
}

export const ROAD_READINESS_HONESTY_NOTE =
  'Pollution uses OpenAQ v3 / CAMS AQI data; fog uses Open-Meteo visibility, humidity & WMO codes (45/48). AQI alone does not calculate fog.';

export const DELHI_CORRIDOR_SCOPE_NOTE =
  'Currently implemented for Delhi NCR · SIMULATED_CURATED corridor labels';

export function parseVisibilityFromFlags(flags?: string[]): number | null {
  if (!flags || flags.length === 0) return null;
  for (const f of flags) {
    const match = f.match(/LOW_VISIBILITY_FOG\s*\((\d+(?:\.\d+)?)\s*m\)/i);
    if (match) return Number(match[1]);
  }
  return null;
}

export function classifyImdFog(
  visibilityMeters?: number | null,
  relativeHumidity?: number | null,
  weatherCode?: number | null,
): ImdFogResult {
  const fogFlags: string[] = [];
  if (weatherCode === 45 || weatherCode === 48) {
    fogFlags.push('WMO_FOG_45_48');
  }
  if (
    relativeHumidity !== null &&
    relativeHumidity !== undefined &&
    relativeHumidity >= 75 &&
    visibilityMeters !== null &&
    visibilityMeters !== undefined &&
    visibilityMeters < 1000
  ) {
    fogFlags.push('HIGH_HUMIDITY_FOG_RISK');
  }

  if (visibilityMeters === null || visibilityMeters === undefined || Number.isNaN(visibilityMeters)) {
    return {
      tier: 'UNKNOWN',
      label: 'UNKNOWN',
      visibilityM: null,
      hex: '#7A828B',
      barClass: 'bg-cpcb-insufficient',
      textClass: 'text-cpcb-insufficient',
      borderLeftClass: 'border-l-cpcb-insufficient',
      fogFlags,
    };
  }

  const vis = Math.max(0, Math.round(visibilityMeters));
  if (vis < 50) {
    return {
      tier: 'VERY_DENSE_FOG',
      label: 'VERY DENSE FOG',
      visibilityM: vis,
      hex: '#4E1A2C',
      barClass: 'bg-cpcb-severe',
      textClass: 'text-cpcb-severe',
      borderLeftClass: 'border-l-cpcb-severe',
      fogFlags,
    };
  }
  if (vis < 200) {
    return {
      tier: 'DENSE_FOG',
      label: 'DENSE FOG',
      visibilityM: vis,
      hex: '#8E2F3B',
      barClass: 'bg-cpcb-very-poor',
      textClass: 'text-cpcb-very-poor',
      borderLeftClass: 'border-l-cpcb-very-poor',
      fogFlags,
    };
  }
  if (vis < 500) {
    return {
      tier: 'MODERATE_FOG',
      label: 'MODERATE FOG',
      visibilityM: vis,
      hex: '#B87A14',
      barClass: 'bg-cpcb-moderate',
      textClass: 'text-cpcb-moderate',
      borderLeftClass: 'border-l-cpcb-moderate',
      fogFlags,
    };
  }
  if (vis < 1000) {
    return {
      tier: 'SHALLOW_FOG',
      label: 'SHALLOW FOG',
      visibilityM: vis,
      hex: '#6E8F2E',
      barClass: 'bg-cpcb-satisfactory',
      textClass: 'text-cpcb-satisfactory',
      borderLeftClass: 'border-l-cpcb-satisfactory',
      fogFlags,
    };
  }
  return {
    tier: 'CLEAR',
    label: 'CLEAR',
    visibilityM: vis,
    hex: '#1F7A5A',
    barClass: 'bg-cpcb-good',
    textClass: 'text-cpcb-good',
    borderLeftClass: 'border-l-cpcb-good',
    fogFlags,
  };
}

export function evaluateRoadReadiness(input: {
  exposureBand?: ExposureBand | null;
  visibility?: number | null;
  relativeHumidity?: number | null;
  weatherCode?: number | null;
  flags?: string[];
}): RoadReadinessResult {
  const effectiveVis =
    input.visibility !== undefined && input.visibility !== null
      ? input.visibility
      : parseVisibilityFromFlags(input.flags);
  const fog = classifyImdFog(effectiveVis, input.relativeHumidity, input.weatherCode);
  const band = input.exposureBand || null;

  const missingPollution = !band || band === 'INSUFFICIENT_DATA';
  const missingFog = fog.tier === 'UNKNOWN';

  if (missingPollution && missingFog) {
    return {
      shortBadge: 'UNAVAILABLE',
      code: 'INSUFFICIENT_DATA',
      label: 'Check unavailable',
      summary: 'Both pollution observations and visibility readings are unavailable.',
      hex: '#7A828B',
      barClass: 'bg-cpcb-insufficient',
      textClass: 'text-cpcb-insufficient',
      bannerClasses: 'bg-canvas border-[#7A828B] text-on-surface',
      fog,
    };
  }

  if (fog.tier === 'VERY_DENSE_FOG' || band === 'VERY_POOR' || band === 'SEVERE') {
    return {
      shortBadge: 'AVOID',
      code: 'AVOID_ROAD_NOW',
      label: 'Avoid this road now',
      summary:
        fog.tier === 'VERY_DENSE_FOG'
          ? 'Visibility < 50 m (IMD Very Dense Fog) or severe pollution stress.'
          : 'Severe/Very Poor air pollution or extreme fog hazard along corridor.',
      hex: '#8E2F3B',
      barClass: 'bg-cpcb-very-poor',
      textClass: 'text-cpcb-very-poor',
      bannerClasses: 'bg-[#F9EDEE] border-[#8E2F3B] text-[#6B1F29]',
      fog,
    };
  }

  if (fog.tier === 'DENSE_FOG' || band === 'POOR') {
    return {
      shortBadge: 'DELAY',
      code: 'DELAY_OR_REROUTE',
      label: 'Delay or take alternate road',
      summary:
        fog.tier === 'DENSE_FOG'
          ? 'Visibility 50–199 m (IMD Dense Fog) combined with corridor exposure.'
          : 'Poor AQI band or dense fog advises delaying travel or picking an alternate corridor.',
      hex: '#C4532D',
      barClass: 'bg-cpcb-poor',
      textClass: 'text-cpcb-poor',
      bannerClasses: 'bg-[#FDF0EA] border-[#C4532D] text-[#7D2B12]',
      fog,
    };
  }

  if (fog.tier === 'MODERATE_FOG' || band === 'MODERATE') {
    return {
      shortBadge: 'CAUTION',
      code: 'CAUTION_MASK_OR_SLOW',
      label: 'Go only with caution / mask',
      summary:
        'Moderate AQI (101–200) or IMD Moderate Fog (200–499 m); reduce speed and use respiratory protection.',
      hex: '#B87A14',
      barClass: 'bg-cpcb-moderate',
      textClass: 'text-cpcb-moderate',
      bannerClasses: 'bg-[#FDF5E6] border-[#B87A14] text-[#7A4E08]',
      fog,
    };
  }

  return {
    shortBadge: 'GO',
    code: 'GO_LOW_HAZARD',
    label: 'Lower-hazard window',
    summary:
      'Lower-hazard window based on Good/Satisfactory pollution and Shallow/Clear IMD visibility.',
    hex: '#1F7A5A',
    barClass: 'bg-cpcb-good',
    textClass: 'text-cpcb-good',
    bannerClasses: 'bg-[#EAF4EF] border-[#1F7A5A] text-[#14553E]',
    fog,
  };
}
