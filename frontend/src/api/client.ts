import {
  FALLBACK_METRICS,
  FALLBACK_SQL,
  getFallbackGraph,
  getFallbackGrounds,
  getFallbackRecommend,
  getFallbackWindows,
} from '../data/fallbackData';
import {
  fetchExploreDirectOrFallback,
  searchCitiesBrowserFallback,
} from '../utils/cityExploreFallback';
import type {
  AthenaSqlResponse,
  CitySearchResult,
  ExploreResponse,
  GraphResponse,
  GroundAssessment,
  Persona,
  PipelineMetricsResponse,
  RecommendResponse,
  SqlQueryId,
  WindowsResponse,
} from '../types/hexair';

const API_BASE = ((import.meta.env.VITE_API_BASE_URL as string | undefined) || '').replace(/\/+$/, '');

export interface ApiResult<T> {
  data: T;
  offline: boolean;
  error?: string;
}

// Mutable demo state so Inject Chaos Batch, Fix Unit Parser & Replay, and Run Query reflect real state transitions offline
const demoState: PipelineMetricsResponse = {
  metrics: {
    ...FALLBACK_METRICS.metrics,
    quarantine_breakdown: { ...(FALLBACK_METRICS.metrics.quarantine_breakdown || {}) },
  },
  recent_runs: [...FALLBACK_METRICS.recent_runs],
};

function makeUuidLike(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `q-${Date.now().toString(16)}-${Math.random().toString(16).slice(2, 10)}`;
}

async function fetchJson<T>(path: string, init?: RequestInit): Promise<T> {
  if (!API_BASE) {
    throw new Error('VITE_API_BASE_URL not configured');
  }
  const res = await fetch(`${API_BASE}${path}`, {
    ...init,
    headers: {
      'Content-Type': 'application/json',
      ...(init?.headers || {}),
    },
  });
  if (!res.ok) {
    let detail = `HTTP ${res.status}`;
    try {
      const errBody = (await res.json()) as { error?: string };
      if (errBody?.error) detail = `${detail}: ${errBody.error}`;
    } catch {
      // ignore non-json error body
    }
    throw new Error(detail);
  }
  return (await res.json()) as T;
}

export async function fetchGrounds(persona: Persona): Promise<ApiResult<GroundAssessment[]>> {
  try {
    const resp = await fetchJson<{ grounds: GroundAssessment[] }>(`/grounds?persona=${encodeURIComponent(persona)}`);
    if (!resp.grounds || resp.grounds.length === 0) {
      throw new Error('Empty grounds snapshot');
    }
    return { data: resp.grounds, offline: false };
  } catch {
    return { data: getFallbackGrounds(persona), offline: true };
  }
}

export async function fetchRecommend(
  groundId: string,
  persona: Persona,
  maxKm?: number,
): Promise<ApiResult<RecommendResponse>> {
  try {
    const qs = new URLSearchParams({ ground_id: groundId, persona });
    if (maxKm !== undefined) qs.set('max_km', String(maxKm));
    const data = await fetchJson<RecommendResponse>(`/recommend?${qs.toString()}`);
    return { data, offline: false };
  } catch {
    return { data: getFallbackRecommend(groundId, persona, maxKm), offline: true };
  }
}

export async function fetchGraph(groundId: string): Promise<ApiResult<GraphResponse>> {
  try {
    const data = await fetchJson<GraphResponse>(`/graph/ground/${encodeURIComponent(groundId)}`);
    return { data, offline: false };
  } catch {
    return { data: getFallbackGraph(groundId), offline: true };
  }
}

export async function fetchWindows(groundId: string, persona: Persona): Promise<ApiResult<WindowsResponse>> {
  try {
    const data = await fetchJson<WindowsResponse>(
      `/windows/${encodeURIComponent(groundId)}?persona=${encodeURIComponent(persona)}`,
    );
    return { data, offline: false };
  } catch {
    return { data: getFallbackWindows(groundId, persona), offline: true };
  }
}

export async function fetchPipelineMetrics(): Promise<ApiResult<PipelineMetricsResponse>> {
  try {
    const data = await fetchJson<PipelineMetricsResponse>('/pipeline/metrics');
    return { data, offline: false };
  } catch {
    return {
      data: {
        metrics: {
          ...demoState.metrics,
          quarantine_breakdown: { ...(demoState.metrics.quarantine_breakdown || {}) },
        },
        recent_runs: [...demoState.recent_runs],
      },
      offline: true,
    };
  }
}

export async function triggerIngest(injectFaults: boolean): Promise<ApiResult<{ status: string; run_id: string }>> {
  try {
    const data = await fetchJson<{ status: string; run_id: string }>('/pipeline/ingest', {
      method: 'POST',
      body: JSON.stringify({ inject_faults: injectFaults }),
    });
    return { data, offline: false };
  } catch {
    await new Promise((r) => setTimeout(r, 450));
    const runId = `chaos-${new Date().toISOString().slice(11, 19).replace(/:/g, '')}`;
    const qMap = { ...(demoState.metrics.quarantine_breakdown || {}) };
    if (injectFaults) {
      qMap.BAD_UNIT_FORMAT = (qMap.BAD_UNIT_FORMAT || 0) + 3;
      qMap.UNSUPPORTED_AQI_SCALE = (qMap.UNSUPPORTED_AQI_SCALE || 0) + 2;
      qMap.NEGATIVE_CONCENTRATION = (qMap.NEGATIVE_CONCENTRATION || 0) + 1;
      qMap.MISSING_COORDS = (qMap.MISSING_COORDS || 0) + 1;
      qMap.UNKNOWN_STATION = (qMap.UNKNOWN_STATION || 0) + 1;
    }
    const addedQ = injectFaults ? 8 : 0;
    demoState.metrics = {
      ...demoState.metrics,
      run_id: runId,
      updated_at: new Date().toISOString(),
      enable_unit_coercion: false,
      bronze_count: (demoState.metrics.bronze_count || 0) + 14,
      quarantine_count: (demoState.metrics.quarantine_count || 0) + addedQ,
      quarantine_breakdown: qMap,
    };
    demoState.recent_runs = [
      {
        run_id: runId,
        trigger: injectFaults ? 'chaos_batch' : 'manual',
        enable_unit_coercion: false,
        status: injectFaults ? 'QUARANTINED' : 'SUCCEEDED',
      },
      ...demoState.recent_runs,
    ].slice(0, 8);
    return {
      data: { status: 'INGEST_DISPATCHED (DEMO)', run_id: runId },
      offline: true,
    };
  }
}

export async function triggerReplay(enableUnitCoercion: boolean): Promise<ApiResult<{ status: string; run_id: string }>> {
  try {
    const data = await fetchJson<{ status: string; run_id: string }>('/pipeline/replay', {
      method: 'POST',
      body: JSON.stringify({ enable_unit_coercion: enableUnitCoercion }),
    });
    return { data, offline: false };
  } catch {
    await new Promise((r) => setTimeout(r, 600));
    const runId = `replay-${new Date().toISOString().slice(11, 19).replace(/:/g, '')}`;
    const qMap = { ...(demoState.metrics.quarantine_breakdown || {}) };
    const recoveredNow = enableUnitCoercion ? qMap.BAD_UNIT_FORMAT || 0 : 0;
    if (enableUnitCoercion && recoveredNow > 0) {
      qMap.BAD_UNIT_FORMAT = 0;
    }
    const remainingQ = Object.values(qMap).reduce((acc, v) => acc + Number(v), 0);
    demoState.metrics = {
      ...demoState.metrics,
      run_id: runId,
      updated_at: new Date().toISOString(),
      enable_unit_coercion: enableUnitCoercion,
      recovered_count: (demoState.metrics.recovered_count || 0) + recoveredNow,
      quarantine_count: remainingQ,
      silver_count: (demoState.metrics.silver_count || 0) + recoveredNow,
      gold_count: 24,
      quarantine_breakdown: qMap,
    };
    demoState.recent_runs = [
      {
        run_id: runId,
        trigger: 'replay',
        enable_unit_coercion: enableUnitCoercion,
        status: 'SUCCEEDED',
      },
      ...demoState.recent_runs,
    ].slice(0, 8);
    return {
      data: { status: 'REPLAY_SUCCEEDED (DEMO)', run_id: runId },
      offline: true,
    };
  }
}

export async function runPresetSql(queryId: SqlQueryId): Promise<ApiResult<AthenaSqlResponse>> {
  try {
    const data = await fetchJson<AthenaSqlResponse>(`/pipeline/sql/${encodeURIComponent(queryId)}`);
    return { data, offline: false };
  } catch (err) {
    await new Promise((r) => setTimeout(r, 320));
    const today = new Date().toISOString().slice(0, 10);
    const freshQid = makeUuidLike();

    if (queryId === 'quarantine_breakdown') {
      const entries = Object.entries(demoState.metrics.quarantine_breakdown || {}).sort(
        ([, a], [, b]) => Number(b) - Number(a),
      );
      return {
        data: {
          query_id: 'quarantine_breakdown',
          QueryExecutionId: freshQid,
          status: 'SUCCEEDED',
          bytes_scanned: 41200 + entries.length * 1024,
          columns: ['reason', 'dt', 'event_count'],
          rows: entries.map(([reason, cnt]) => ({
            reason,
            dt: today,
            event_count: String(cnt),
          })),
        },
        offline: true,
        error: API_BASE ? String(err instanceof Error ? err.message : err) : undefined,
      };
    }

    if (queryId === 'freshness_lag_p95') {
      return {
        data: {
          ...FALLBACK_SQL.freshness_lag_p95,
          QueryExecutionId: freshQid,
          bytes_scanned: 118400 + (demoState.metrics.silver_count || 0) * 16,
          rows: [
            {
              data_source_type: 'LIVE',
              obs_count: String(Math.max(180, (demoState.metrics.silver_count || 389) - 144)),
              p95_lag_minutes: '34.0',
              late_count: '11',
            },
            {
              data_source_type: 'MODEL_ESTIMATE',
              obs_count: '144',
              p95_lag_minutes: '180.0',
              late_count: '0',
            },
          ],
        },
        offline: true,
        error: API_BASE ? String(err instanceof Error ? err.message : err) : undefined,
      };
    }

    return {
      data: {
        ...FALLBACK_SQL.zone_exposure_rank,
        QueryExecutionId: freshQid,
      },
      offline: true,
      error: API_BASE ? String(err instanceof Error ? err.message : err) : undefined,
    };
  }
}

export async function searchCities(q: string): Promise<CitySearchResult[]> {
  try {
    const resp = await fetchJson<{ results: CitySearchResult[] }>(
      `/cities/search?q=${encodeURIComponent(q.trim())}`,
    );
    return resp.results || [];
  } catch {
    return searchCitiesBrowserFallback(q);
  }
}

export interface ExploreLookupParams {
  city?: string;
  lat?: number;
  lon?: number;
  label?: string;
  admin1?: string | null;
  country?: string | null;
  timezone?: string;
  persona: Persona;
}

export async function fetchExploreCity(params: ExploreLookupParams): Promise<ExploreResponse> {
  const qs = new URLSearchParams({ persona: params.persona });
  if (params.lat !== undefined && params.lon !== undefined) {
    qs.set('lat', String(params.lat));
    qs.set('lon', String(params.lon));
    if (params.label) qs.set('label', params.label);
    if (params.admin1) qs.set('admin1', params.admin1);
    if (params.country) qs.set('country', params.country);
    if (params.timezone) qs.set('timezone', params.timezone);
  } else if (params.city) {
    qs.set('city', params.city.trim());
  }
  try {
    return await fetchJson<ExploreResponse>(`/explore?${qs.toString()}`);
  } catch {
    return fetchExploreDirectOrFallback(params);
  }
}
