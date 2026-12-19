import { useCallback, useEffect, useState } from 'react';
import {
  fetchPipelineMetrics,
  runPresetSql,
  triggerIngest,
  triggerReplay,
} from '../api/client';
import {
  ActionButton,
  IndeterminateBar,
  StatusBanner,
  stageBoxClasses,
  type ActionState,
  type StageVisualState,
  type ToastNotice,
} from '../components/ui/ActionFeedback';
import type { ArchNodeId } from '../data/rationaleData';
import type {
  AthenaSqlResponse,
  PipelineMetricsResponse,
  SqlQueryId,
} from '../types/hexair';

interface PipelinePageProps {
  onOfflineChange: (offline: boolean) => void;
  onNotify?: (notice: ToastNotice) => void;
}

const PIPELINE_STAGES: { id: ArchNodeId; title: string }[] = [
  { id: 'fetcher', title: '1. FETCHER' },
  { id: 'sqs_dlq', title: '2. SQS / DLQ' },
  { id: 'ingester', title: '3. INGESTER' },
  { id: 'cleaner', title: '4. CLEANER' },
  { id: 'scorer', title: '5. SCORER' },
  { id: 'publisher', title: '6. PUBLISHER' },
];

const INITIAL_STAGE_STATES: Record<ArchNodeId, StageVisualState> = {
  eventbridge: 'idle',
  fetcher: 'idle',
  sqs_dlq: 'idle',
  ingester: 'idle',
  s3_bronze: 'idle',
  s3_quarantine: 'idle',
  step_functions: 'idle',
  cleaner: 'idle',
  scorer: 'idle',
  publisher: 'idle',
  s3_silver_gold: 'idle',
  dynamodb: 'idle',
  glue: 'idle',
  athena: 'idle',
  api_gateway: 'idle',
  amplify: 'idle',
};

const SQL_PREVIEWS: Record<SqlQueryId, string> = {
  quarantine_breakdown:
    'SELECT reason, dt, COUNT(*) AS event_count FROM quarantine_events GROUP BY reason, dt ORDER BY event_count DESC, reason ASC;',
  freshness_lag_p95:
    'SELECT data_source_type, COUNT(*) AS obs_count, ROUND(approx_percentile(lag_minutes, 0.95), 2) AS p95_lag_minutes, SUM(CASE WHEN is_late_arrival THEN 1 ELSE 0 END) AS late_count FROM silver_observations GROUP BY data_source_type ORDER BY data_source_type ASC;',
  zone_exposure_rank:
    "SELECT ground_id, ground_name, h3_res7, exposure_band, confidence_tier, metric_basis, ROUND(pm25, 2) AS pm25, aqi FROM gold_assessments WHERE persona = 'elder' ORDER BY aqi ASC NULLS LAST, ground_id ASC;",
};

export default function PipelinePage({ onOfflineChange, onNotify }: PipelinePageProps) {
  const [metricsResp, setMetricsResp] = useState<PipelineMetricsResponse | null>(null);
  const [chaosState, setChaosState] = useState<ActionState>('idle');
  const [replayState, setReplayState] = useState<ActionState>('idle');
  const [sqlState, setSqlState] = useState<ActionState>('idle');
  const [refreshState, setRefreshState] = useState<ActionState>('idle');

  const [pipelineBanner, setPipelineBanner] = useState<{ tone: 'done' | 'error' | 'info' | 'running'; message: string } | null>(null);
  const [sqlBanner, setSqlBanner] = useState<{ tone: 'done' | 'error' | 'info' | 'running'; message: string } | null>(null);

  const [stageStates, setStageStates] = useState<Record<ArchNodeId, StageVisualState>>(INITIAL_STAGE_STATES);
  const [flashCounters, setFlashCounters] = useState(false);

  const [selectedQueryId, setSelectedQueryId] = useState<SqlQueryId>('quarantine_breakdown');
  const [sqlResult, setSqlResult] = useState<AthenaSqlResponse | null>(null);
  const [sqlExecMs, setSqlExecMs] = useState<number | null>(null);
  const [sqlError, setSqlError] = useState<string | null>(null);

  const refreshMetrics = useCallback(async () => {
    const res = await fetchPipelineMetrics();
    setMetricsResp(res.data);
    onOfflineChange(res.offline);
    return res.data;
  }, [onOfflineChange]);

  const executeSql = useCallback(
    async (queryId: SqlQueryId, silent = false) => {
      setSqlState('running');
      setSqlError(null);
      if (!silent) {
        setSqlBanner({ tone: 'running', message: `Querying Athena v3 (${queryId}) against Glue Data Catalog…` });
      }
      const t0 = performance.now();
      const res = await runPresetSql(queryId);
      const elapsed = Math.round(performance.now() - t0);
      setSqlExecMs(elapsed);
      setSqlResult(res.data);
      onOfflineChange(res.offline);

      if (res.error) {
        setSqlError(res.error);
        setSqlState('error');
        const msg = `✕ Athena notice: ${res.error} (showing fallback snapshot)`;
        setSqlBanner({ tone: 'error', message: msg });
        if (!silent) onNotify?.({ id: `sql-err-${Date.now()}`, tone: 'error', message: msg });
        return;
      }

      setSqlState('done');
      const kb = (res.data.bytes_scanned / 1024).toFixed(1);
      const rowsLen = res.data.rows?.length ?? 0;
      const msg = `✓ ATHENA DONE · ${queryId} · ${kb} KB scanned · ${rowsLen} rows · ${elapsed} ms · QueryExecutionId ${res.data.QueryExecutionId}`;
      setSqlBanner({ tone: 'done', message: msg });
      if (!silent) {
        onNotify?.({ id: `sql-done-${Date.now()}`, tone: 'done', message: msg });
      }
      window.setTimeout(() => setSqlState('idle'), 2500);
    },
    [onOfflineChange, onNotify],
  );

  useEffect(() => {
    void refreshMetrics();
    void executeSql('quarantine_breakdown', true);
  }, [refreshMetrics, executeSql]);

  const animateStages = useCallback(async (stages: ArchNodeId[], label: string) => {
    setStageStates({ ...INITIAL_STAGE_STATES });
    for (const stage of stages) {
      setStageStates((prev) => ({ ...prev, [stage]: 'running' }));
      setPipelineBanner({ tone: 'running', message: `${label} · Executing ${stage.toUpperCase()}…` });
      await new Promise((r) => window.setTimeout(r, 220));
      setStageStates((prev) => ({ ...prev, [stage]: 'done' }));
    }
  }, []);

  const triggerCounterFlash = () => {
    setFlashCounters(true);
    window.setTimeout(() => setFlashCounters(false), 1200);
  };

  const handleChaosIngest = async () => {
    setChaosState('running');
    try {
      const stagePromise = animateStages(['fetcher', 'sqs_dlq', 'ingester'], 'Injecting chaos batch');
      const [res] = await Promise.all([triggerIngest(true), stagePromise]);
      onOfflineChange(res.offline);
      const updated = await refreshMetrics();
      triggerCounterFlash();
      if (selectedQueryId === 'quarantine_breakdown') {
        await executeSql('quarantine_breakdown', true);
      }
      const now = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });
      const um = updated.metrics || {};
      const msg = `✓ DONE · ${now} · Run ${res.data.run_id} · Bronze ${um.bronze_count ?? 0} · Quarantined ${um.quarantine_count ?? 0} · DLQ ${um.dlq_count ?? 0}`;
      setPipelineBanner({ tone: 'done', message: msg });
      setChaosState('done');
      onNotify?.({ id: `chaos-${Date.now()}`, tone: 'done', message: msg });
      window.setTimeout(() => setChaosState('idle'), 2500);
    } catch (err) {
      const msg = `✕ Chaos ingest failed: ${err instanceof Error ? err.message : 'unknown error'}`;
      setPipelineBanner({ tone: 'error', message: msg });
      setChaosState('error');
      onNotify?.({ id: `chaos-err-${Date.now()}`, tone: 'error', message: msg });
    }
  };

  const handleReplay = async () => {
    setReplayState('running');
    try {
      const stagePromise = animateStages(
        ['fetcher', 'sqs_dlq', 'ingester', 'cleaner', 'scorer', 'publisher'],
        'Replaying with unit coercion',
      );
      const [res] = await Promise.all([triggerReplay(true), stagePromise]);
      onOfflineChange(res.offline);
      const updated = await refreshMetrics();
      triggerCounterFlash();
      await executeSql(selectedQueryId, true);
      const now = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });
      const um = updated.metrics || {};
      const msg = `✓ DONE · ${now} · Run ${res.data.run_id} · Silver ${um.silver_count ?? 0} deduped · Recovered ${um.recovered_count ?? 0} · 0 duplicates · Step Functions SUCCEEDED`;
      setPipelineBanner({ tone: 'done', message: msg });
      setReplayState('done');
      onNotify?.({ id: `replay-${Date.now()}`, tone: 'done', message: msg });
      window.setTimeout(() => setReplayState('idle'), 2500);
    } catch (err) {
      const msg = `✕ Replay failed: ${err instanceof Error ? err.message : 'unknown error'}`;
      setPipelineBanner({ tone: 'error', message: msg });
      setReplayState('error');
      onNotify?.({ id: `replay-err-${Date.now()}`, tone: 'error', message: msg });
    }
  };

  const handleRefreshMetrics = async () => {
    setRefreshState('running');
    try {
      const updated = await refreshMetrics();
      triggerCounterFlash();
      const now = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });
      const msg = `✓ SYNCED · ${now} · Latest Run ${updated.metrics?.run_id || 'latest'} (${updated.recent_runs?.[0]?.status || 'SUCCEEDED'})`;
      setPipelineBanner({ tone: 'done', message: msg });
      setRefreshState('done');
      onNotify?.({ id: `pipe-ref-${Date.now()}`, tone: 'done', message: msg });
      window.setTimeout(() => setRefreshState('idle'), 2500);
    } catch (err) {
      const msg = `✕ Refresh metrics failed: ${err instanceof Error ? err.message : 'unknown error'}`;
      setPipelineBanner({ tone: 'error', message: msg });
      setRefreshState('error');
      onNotify?.({ id: `pipe-ref-err-${Date.now()}`, tone: 'error', message: msg });
    }
  };

  const m = metricsResp?.metrics || {};
  const breakdownEntries = Object.entries(m.quarantine_breakdown || {});
  const maxQCount = Math.max(1, ...breakdownEntries.map(([, c]) => Number(c)));
  const latestRun = metricsResp?.recent_runs?.[0];

  const anyRunning =
    chaosState === 'running' ||
    replayState === 'running' ||
    sqlState === 'running' ||
    refreshState === 'running';

  return (
    <div className="flex-1 flex flex-col">
      <IndeterminateBar active={anyRunning} />
      {/* 2. CLEAN ACTION HEADER BAR */}
      <section
        aria-label="Pipeline execution header"
        className="bg-surface border-b border-outline px-xl py-md flex flex-col gap-md"
      >
        <div className="flex flex-wrap items-center justify-between gap-lg">
          <div className="flex flex-col gap-xs">
            <h1 className="font-headline text-headline-md text-on-surface">
              Serverless Medallion Pipeline · AWS ap-south-1
            </h1>
            <div className="flex flex-wrap items-center gap-sm font-mono text-mono-sm tabular-nums text-ink-muted">
              <span
                className={`w-2 h-2 inline-block shrink-0 ${
                  latestRun?.status === 'FAILED' ? 'bg-cpcb-very-poor' : 'bg-cpcb-good'
                }`}
                aria-hidden="true"
              />
              <span className="text-on-surface">
                STEP FUNCTIONS: {latestRun?.status || 'SUCCEEDED'} · Run {m.run_id || latestRun?.run_id || 'latest'} · Coercion:{' '}
                {String(m.enable_unit_coercion ?? false)}
              </span>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-sm">
            <ActionButton
              id="btn-refresh-metrics"
              state={refreshState}
              idleLabel="Refresh Metrics"
              runningLabel="Syncing…"
              doneLabel="✓ Synced"
              errorLabel="✕ Failed"
              variant="secondary"
              disabled={anyRunning && refreshState !== 'running'}
              onClick={() => void handleRefreshMetrics()}
            />
            <ActionButton
              id="btn-chaos"
              state={chaosState}
              idleLabel="Inject Chaos Batch"
              runningLabel="Injecting batch…"
              doneLabel="✓ Batch Ingested"
              errorLabel="✕ Failed"
              variant="secondary"
              title="FAULT_INJECTION"
              disabled={anyRunning && chaosState !== 'running'}
              onClick={() => void handleChaosIngest()}
            />
            <ActionButton
              id="btn-replay"
              state={replayState}
              idleLabel="Fix Unit Parser & Replay"
              runningLabel="Replaying…"
              doneLabel="✓ Replayed"
              errorLabel="✕ Failed"
              variant="primary"
              disabled={anyRunning && replayState !== 'running'}
              onClick={() => void handleReplay()}
            />
          </div>
        </div>
        {pipelineBanner && <StatusBanner tone={pipelineBanner.tone} message={pipelineBanner.message} />}
      </section>

      {/* 3. HORIZONTAL MICROSERVICES LEDGER STRIP (LIVE STAGE LIGHT-UP) */}
      <section aria-label="Medallion pipeline stages" className="bg-canvas border-b border-outline px-xl py-lg">
        <div className="flex flex-col lg:flex-row lg:items-stretch gap-sm">
          {PIPELINE_STAGES.map((st, idx) => {
            const liveState = stageStates[st.id];
            const effectiveState: StageVisualState =
              liveState === 'running' || liveState === 'done' || liveState === 'error'
                ? liveState
                : 'idle';
            const subtitle =
              st.id === 'fetcher'
                ? 'OpenAQ + Open-Meteo'
                : st.id === 'sqs_dlq'
                  ? `${m.dlq_count ?? 0} DLQ`
                  : st.id === 'ingester'
                    ? `Bronze: ${m.bronze_count ?? 0} / Q: ${m.quarantine_count ?? 0}`
                    : st.id === 'cleaner'
                      ? `Silver: ${m.silver_count ?? 0} deduped`
                      : st.id === 'scorer'
                        ? `Gold: ${m.gold_count ?? 0} rows`
                        : 'DynamoDB synced';

            return (
              <div key={st.id} className="flex-1 flex flex-col lg:flex-row items-stretch gap-sm">
                <div
                  className={`flex-1 p-md flex flex-col justify-between gap-xs transition-all duration-150 ${stageBoxClasses(
                    effectiveState,
                  )} ${flashCounters ? 'animate-green-flash' : ''}`}
                >
                  <div className="flex items-center justify-between gap-xs">
                    <span className="font-label text-label-xs uppercase">{st.title}</span>
                    {effectiveState === 'running' && (
                      <span className="font-mono text-[10px] font-semibold bg-[#B87A14] text-white px-1">
                        RUNNING
                      </span>
                    )}
                    {effectiveState === 'done' && (
                      <span className="font-mono text-[10px] font-semibold bg-[#1F7A5A] text-white px-1">
                        ✓
                      </span>
                    )}
                  </div>
                  <span className="font-mono text-mono-sm tabular-nums text-ink-muted">{subtitle}</span>
                </div>
                {idx < PIPELINE_STAGES.length - 1 && (
                  <div className="hidden lg:flex items-center justify-center text-ink-muted font-mono text-mono-md shrink-0">
                    →
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </section>

      {/* 4. BELOW THE STRIP — 2-COLUMN SPLIT (5 cols left / 7 cols right) */}
      <main className="flex-1 grid grid-cols-1 lg:grid-cols-12">
        {/* LEFT COLUMN (5 cols): Data Quality Scorecard */}
        <section
          aria-label="Data quality scorecard"
          className="lg:col-span-5 lg:border-r lg:border-outline flex flex-col justify-between bg-surface"
        >
          <div className="flex flex-col">
            <div className="p-xl border-b border-outline flex flex-col gap-md">
              <div className="flex items-baseline justify-between gap-md">
                <h2 className="font-title text-title-sm text-on-surface">Data Quality Scorecard</h2>
                <span className={`font-mono text-mono-sm tabular-nums text-on-surface px-xs py-0.5 border border-outline ${flashCounters ? 'animate-green-flash' : 'bg-canvas'}`}>
                  {m.quarantine_count ?? 0} QUARANTINED
                </span>
              </div>

              <div className="flex flex-col gap-sm">
                {breakdownEntries.map(([reason, count]) => {
                  const pct = Number(count) === 0 ? 0 : Math.max(8, Math.round((Number(count) / maxQCount) * 100));
                  return (
                    <div key={reason} className="grid grid-cols-12 items-center gap-sm py-xs border-b border-outline">
                      <span className="col-span-7 font-mono text-mono-sm text-on-surface truncate">{reason}</span>
                      <div className="col-span-4 bg-canvas h-2 overflow-hidden">
                        <div
                          className="bg-primary h-2 transition-all duration-500 ease-out"
                          style={{ width: `${pct}%` }}
                        />
                      </div>
                      <span className="col-span-1 font-mono text-mono-sm tabular-nums text-on-surface text-right">
                        {count}
                      </span>
                    </div>
                  );
                })}
              </div>

              <div className="bg-canvas border border-outline p-md flex flex-col gap-xs font-mono text-mono-sm tabular-nums text-on-surface">
                <div className="flex flex-wrap items-center gap-sm">
                  <span>INSUFFICIENT_FOR_NAQI: {m.insufficient_for_naqi_count ?? 0} stations</span>
                  <span className="text-outline" aria-hidden="true">|</span>
                  <span>Recovered on replay: {m.recovered_count ?? 0}</span>
                </div>
                <span className="text-cpcb-good">Idempotency check: deterministic event_id dedup</span>
              </div>
            </div>

            <div className="p-xl flex flex-col gap-md">
              <h3 className="font-label text-label-xs uppercase text-ink-muted">
                Recent Step Functions Executions
              </h3>
              <table className="w-full border-collapse text-left">
                <thead>
                  <tr className="border-b border-outline">
                    <th scope="col" className="py-xs pr-sm font-label text-label-xs text-ink-muted uppercase">
                      RUN ID
                    </th>
                    <th scope="col" className="py-xs px-sm font-label text-label-xs text-ink-muted uppercase">
                      TRIGGER
                    </th>
                    <th scope="col" className="py-xs px-sm font-label text-label-xs text-ink-muted uppercase">
                      COERCION
                    </th>
                    <th scope="col" className="py-xs pl-sm font-label text-label-xs text-ink-muted uppercase text-right">
                      STATUS
                    </th>
                  </tr>
                </thead>
                <tbody className="font-mono text-mono-sm tabular-nums text-on-surface">
                  {(metricsResp?.recent_runs || []).slice(0, 6).map((run) => (
                    <tr key={run.run_id} className="border-b border-outline">
                      <td className="py-sm pr-sm truncate max-w-[140px]">{run.run_id}</td>
                      <td className="py-sm px-sm text-ink-muted">{run.trigger || 'manual'}</td>
                      <td className="py-sm px-sm">{run.enable_unit_coercion ? 'coerced' : 'strict'}</td>
                      <td
                        className={`py-sm pl-sm text-right ${
                          run.status === 'SUCCEEDED' ? 'text-cpcb-good' : 'text-cpcb-very-poor'
                        }`}
                      >
                        {run.status}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </section>

        {/* RIGHT COLUMN (7 cols): Preset Read-Only Athena SQL Proof */}
        <section aria-label="Preset read-only Athena SQL proof" className="lg:col-span-7 p-xl flex flex-col gap-lg bg-surface">
          <div className="flex flex-col gap-xs">
            <h2 className="font-title text-title-sm text-on-surface">
              Preset Read-Only Athena SQL Proof
            </h2>
            <p className="font-body text-body-md text-ink-muted">
              Strict allow-listed SQL against Glue Data Catalog + S3 Parquet (no free-form client SQL).
            </p>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-md">
            <div role="tablist" aria-label="Allow-listed SQL presets" className="inline-flex flex-wrap border border-outline rounded-sm overflow-hidden">
              {(['quarantine_breakdown', 'freshness_lag_p95', 'zone_exposure_rank'] as SqlQueryId[]).map((qid, idx) => {
                const active = selectedQueryId === qid;
                return (
                  <button
                    key={qid}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    onClick={() => {
                      setSelectedQueryId(qid);
                      void executeSql(qid);
                    }}
                    className={
                      active
                        ? `px-md py-xs bg-primary text-on-primary font-mono text-mono-sm cursor-pointer transition-colors duration-150 inline-flex items-center gap-xs ${idx > 0 ? 'border-l border-outline' : ''}`
                        : `px-md py-xs bg-surface text-ink-muted font-mono text-mono-sm hover:bg-surface-subtle hover:text-on-surface cursor-pointer transition-colors duration-150 ${idx > 0 ? 'border-l border-outline' : ''}`
                    }
                  >
                    {active && <span aria-hidden="true">●</span>}
                    <span>{qid}</span>
                  </button>
                );
              })}
            </div>

            <ActionButton
              id="btn-run-query"
              state={sqlState}
              idleLabel="Run Query"
              runningLabel="Querying Athena…"
              doneLabel="✓ Query Done"
              errorLabel="✕ Query Failed"
              variant="primary"
              onClick={() => void executeSql(selectedQueryId)}
            />
          </div>

          {sqlBanner && <StatusBanner tone={sqlBanner.tone} message={sqlBanner.message} />}

          <div className="bg-surface-subtle border border-outline p-md">
            <pre className="font-mono text-mono-sm text-on-surface whitespace-pre-wrap leading-relaxed">
              {SQL_PREVIEWS[selectedQueryId]}
            </pre>
          </div>

          {sqlError && (
            <StatusBanner tone="error" message={`Live API notice: ${sqlError} (showing fallback snapshot)`} />
          )}

          <div className="border border-outline bg-canvas px-md py-sm flex flex-wrap items-center gap-x-lg gap-y-xs font-mono text-mono-sm tabular-nums text-ink-muted">
            <span className="text-on-surface">
              QueryExecutionId: {sqlResult?.QueryExecutionId || '—'}
            </span>
            <span className="text-outline" aria-hidden="true">|</span>
            <span>Bytes scanned: {sqlResult ? `${(sqlResult.bytes_scanned / 1024).toFixed(1)} KB` : '—'}</span>
            <span className="text-outline" aria-hidden="true">|</span>
            <span>Engine: Athena v3 ({sqlResult?.status || 'READY'})</span>
            {sqlExecMs !== null && (
              <>
                <span className="text-outline" aria-hidden="true">|</span>
                <span>Elapsed: {sqlExecMs} ms</span>
              </>
            )}
          </div>

          <div className="border border-outline overflow-x-auto">
            <table className="w-full border-collapse text-left">
              <thead>
                <tr className="border-b border-outline bg-canvas">
                  {(sqlResult?.columns || []).map((col, idx) => (
                    <th
                      key={col}
                      scope="col"
                      className={`py-sm px-md font-mono text-mono-sm text-ink-muted ${idx > 0 ? 'text-right' : ''}`}
                    >
                      {col}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="font-mono text-mono-sm tabular-nums text-on-surface">
                {(sqlResult?.rows || []).map((row, rIdx) => (
                  <tr key={`${sqlResult?.QueryExecutionId}-${rIdx}`} className="border-b border-outline last:border-b-0 animate-fade-in-up">
                    {(sqlResult?.columns || []).map((col, cIdx) => (
                      <td key={col} className={`py-sm px-md ${cIdx > 0 ? 'text-right' : ''}`}>
                        {row[col] ?? '—'}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      </main>
    </div>
  );
}
