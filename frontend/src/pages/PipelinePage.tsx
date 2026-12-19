import { useCallback, useEffect, useState } from 'react';
import {
  fetchPipelineMetrics,
  runPresetSql,
  triggerIngest,
  triggerReplay,
} from '../api/client';
import type {
  AthenaSqlResponse,
  PipelineMetricsResponse,
  SqlQueryId,
} from '../types/hexair';

interface PipelinePageProps {
  onOfflineChange: (offline: boolean) => void;
}

const SQL_PREVIEWS: Record<SqlQueryId, string> = {
  quarantine_breakdown:
    'SELECT reason, dt, COUNT(*) AS event_count FROM quarantine_events GROUP BY reason, dt ORDER BY event_count DESC, reason ASC;',
  freshness_lag_p95:
    'SELECT data_source_type, COUNT(*) AS obs_count, ROUND(approx_percentile(lag_minutes, 0.95), 2) AS p95_lag_minutes, SUM(CASE WHEN is_late_arrival THEN 1 ELSE 0 END) AS late_count FROM silver_observations GROUP BY data_source_type ORDER BY data_source_type ASC;',
  zone_exposure_rank:
    "SELECT ground_id, ground_name, h3_res7, exposure_band, confidence_tier, metric_basis, ROUND(pm25, 2) AS pm25, aqi FROM gold_assessments WHERE persona = 'elder' ORDER BY aqi ASC NULLS LAST, ground_id ASC;",
};

export default function PipelinePage({ onOfflineChange }: PipelinePageProps) {
  const [metricsResp, setMetricsResp] = useState<PipelineMetricsResponse | null>(null);
  const [actionBanner, setActionBanner] = useState<string | null>(null);
  const [busyAction, setBusyAction] = useState<'ingest' | 'replay' | 'sql' | null>(null);

  const [selectedQueryId, setSelectedQueryId] = useState<SqlQueryId>('quarantine_breakdown');
  const [sqlResult, setSqlResult] = useState<AthenaSqlResponse | null>(null);
  const [sqlExecMs, setSqlExecMs] = useState<number | null>(null);
  const [sqlError, setSqlError] = useState<string | null>(null);

  const refreshMetrics = useCallback(async () => {
    const res = await fetchPipelineMetrics();
    setMetricsResp(res.data);
    onOfflineChange(res.offline);
  }, [onOfflineChange]);

  const executeSql = useCallback(
    async (queryId: SqlQueryId) => {
      setBusyAction('sql');
      setSqlError(null);
      const t0 = performance.now();
      const res = await runPresetSql(queryId);
      setSqlExecMs(Math.round(performance.now() - t0));
      setSqlResult(res.data);
      if (res.error) setSqlError(res.error);
      onOfflineChange(res.offline);
      setBusyAction(null);
    },
    [onOfflineChange],
  );

  useEffect(() => {
    void refreshMetrics();
    void executeSql('quarantine_breakdown');
  }, [refreshMetrics, executeSql]);

  const handleChaosIngest = async () => {
    setBusyAction('ingest');
    const res = await triggerIngest(true);
    setActionBanner(`${res.data.status} · run_id=${res.data.run_id} (inject_faults=true)`);
    onOfflineChange(res.offline);
    await refreshMetrics();
    if (selectedQueryId === 'quarantine_breakdown') {
      await executeSql('quarantine_breakdown');
    }
    setBusyAction(null);
  };

  const handleReplay = async () => {
    setBusyAction('replay');
    const res = await triggerReplay(true);
    setActionBanner(`${res.data.status} · run_id=${res.data.run_id} (enable_unit_coercion=true)`);
    onOfflineChange(res.offline);
    await refreshMetrics();
    await executeSql(selectedQueryId);
    setBusyAction(null);
  };

  const m = metricsResp?.metrics || {};
  const breakdownEntries = Object.entries(m.quarantine_breakdown || {});
  const maxQCount = Math.max(1, ...breakdownEntries.map(([, c]) => Number(c)));
  const latestRun = metricsResp?.recent_runs?.[0];

  const isIngesting = busyAction === 'ingest';
  const isReplaying = busyAction === 'replay';

  return (
    <div className="flex-1 flex flex-col animate-fade-in-up">
      {/* 2. CLEAN ACTION HEADER BAR */}
      <section
        aria-label="Pipeline execution header"
        className="bg-surface border-b border-outline px-xl py-md flex flex-wrap items-center justify-between gap-lg"
      >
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
            {actionBanner && (
              <span className="bg-canvas border border-outline px-xs py-0.5 text-on-surface animate-fade-in-up">
                {actionBanner}
              </span>
            )}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-md">
          <button
            id="btn-chaos"
            type="button"
            disabled={busyAction !== null}
            onClick={() => void handleChaosIngest()}
            title="FAULT_INJECTION"
            className="inline-flex items-center justify-center px-md py-sm bg-surface text-on-surface rounded-sm border border-outline font-label text-label-xs hover:bg-surface-subtle disabled:opacity-60 cursor-pointer transition-all duration-150"
          >
            {isIngesting ? 'Injecting Faults...' : 'Inject Chaos Batch'}
          </button>
          <button
            id="btn-replay"
            type="button"
            disabled={busyAction !== null}
            onClick={() => void handleReplay()}
            className="inline-flex items-center justify-center px-md py-sm bg-gradient-to-r from-[#111315] to-[#1F7A5A] text-white rounded-sm border border-primary font-label text-label-xs hover:opacity-95 disabled:opacity-60 cursor-pointer transition-all duration-150"
          >
            {isReplaying ? 'Replaying DAG...' : 'Fix Unit Parser & Replay'}
          </button>
        </div>
      </section>

      {/* 3. HORIZONTAL MICROSERVICES LEDGER STRIP */}
      <section aria-label="Medallion pipeline stages" className="bg-pipeline-gradient border-b border-outline px-xl py-lg">
        <div className="flex flex-col lg:flex-row lg:items-stretch gap-sm">
          <div className={`flex-1 bg-surface border p-md flex flex-col justify-between gap-xs transition-all duration-200 ${isIngesting ? 'border-cpcb-poor animate-shimmer' : 'border-outline'}`}>
            <span className="font-label text-label-xs uppercase text-on-surface">1. FETCHER</span>
            <span className="font-mono text-mono-sm tabular-nums text-ink-muted">OpenAQ + Open-Meteo</span>
          </div>
          <div className="hidden lg:flex items-center justify-center text-ink-muted font-mono text-mono-md shrink-0 animate-flow-arrow">→</div>
          <div className={`flex-1 bg-surface border p-md flex flex-col justify-between gap-xs transition-all duration-200 ${isIngesting ? 'border-cpcb-poor animate-shimmer' : 'border-outline'}`}>
            <span className="font-label text-label-xs uppercase text-on-surface">2. SQS / DLQ</span>
            <span className="font-mono text-mono-sm tabular-nums text-on-surface">{m.dlq_count ?? 0} DLQ</span>
          </div>
          <div className="hidden lg:flex items-center justify-center text-ink-muted font-mono text-mono-md shrink-0 animate-flow-arrow">→</div>
          <div className={`flex-1 bg-surface border p-md flex flex-col justify-between gap-xs transition-all duration-200 ${isIngesting ? 'border-cpcb-poor animate-shimmer' : 'border-outline'}`}>
            <span className="font-label text-label-xs uppercase text-on-surface">3. INGESTER</span>
            <span className="font-mono text-mono-sm tabular-nums text-ink-muted">
              Bronze: {m.bronze_count ?? 0} / Quarantine: {m.quarantine_count ?? 0}
            </span>
          </div>
          <div className="hidden lg:flex items-center justify-center text-ink-muted font-mono text-mono-md shrink-0 animate-flow-arrow">→</div>
          <div className={`flex-1 bg-surface border p-md flex flex-col justify-between gap-xs transition-all duration-200 ${isReplaying ? 'border-cpcb-good animate-shimmer' : 'border-outline'}`}>
            <span className="font-label text-label-xs uppercase text-on-surface">4. CLEANER</span>
            <span className="font-mono text-mono-sm tabular-nums text-ink-muted">
              Silver: {m.silver_count ?? 0} deduped
            </span>
          </div>
          <div className="hidden lg:flex items-center justify-center text-ink-muted font-mono text-mono-md shrink-0 animate-flow-arrow">→</div>
          <div className={`flex-1 bg-surface border p-md flex flex-col justify-between gap-xs transition-all duration-200 ${isReplaying ? 'border-cpcb-good animate-shimmer' : 'border-outline'}`}>
            <span className="font-label text-label-xs uppercase text-on-surface">5. SCORER</span>
            <span className="font-mono text-mono-sm tabular-nums text-ink-muted">
              Gold: {m.gold_count ?? 0} rows
            </span>
          </div>
          <div className="hidden lg:flex items-center justify-center text-ink-muted font-mono text-mono-md shrink-0 animate-flow-arrow">→</div>
          <div className={`flex-1 bg-surface border p-md flex flex-col justify-between gap-xs transition-all duration-200 ${isReplaying ? 'border-cpcb-good animate-shimmer' : 'border-outline'}`}>
            <span className="font-label text-label-xs uppercase text-on-surface">6. PUBLISHER</span>
            <span className="font-mono text-mono-sm tabular-nums text-on-surface">DynamoDB synced</span>
          </div>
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
                <span className="font-mono text-mono-sm tabular-nums text-ink-muted">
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
                          className="bg-gradient-to-r from-[#111315] to-[#38BDF8] h-2 transition-all duration-500 ease-out"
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
                        ? `px-md py-xs bg-primary text-on-primary font-mono text-mono-sm cursor-pointer transition-colors duration-150 ${idx > 0 ? 'border-l border-outline' : ''}`
                        : `px-md py-xs bg-surface text-on-surface font-mono text-mono-sm hover:bg-surface-subtle cursor-pointer transition-colors duration-150 ${idx > 0 ? 'border-l border-outline' : ''}`
                    }
                  >
                    {qid}
                  </button>
                );
              })}
            </div>

            <button
              id="btn-run-query"
              type="button"
              disabled={busyAction === 'sql'}
              onClick={() => void executeSql(selectedQueryId)}
              className="inline-flex items-center justify-center gap-sm px-md py-xs bg-primary text-on-primary rounded-sm border border-primary font-label text-label-xs hover:opacity-90 disabled:opacity-60 cursor-pointer transition-all duration-150"
            >
              {busyAction === 'sql' ? 'Running Athena v3...' : 'Run Query'}
            </button>
          </div>

          <div className={`bg-surface-subtle border border-outline p-md ${busyAction === 'sql' ? 'animate-shimmer' : ''}`}>
            <pre className="font-mono text-mono-sm text-on-surface whitespace-pre-wrap leading-relaxed">
              {SQL_PREVIEWS[selectedQueryId]}
            </pre>
          </div>

          {sqlError && (
            <div className="border border-cpcb-poor bg-cpcb-poor/10 px-md py-xs font-mono text-mono-sm text-cpcb-poor">
              Live API notice: {sqlError} (showing fallback snapshot)
            </div>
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
