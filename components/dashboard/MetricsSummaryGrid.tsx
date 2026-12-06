"use client";

import React from "react";
import {
  DollarSign,
  Cpu,
  Activity,
  Zap,
  ShieldCheck,
  Send,
  Copy,
  CheckCircle2,
  AlertCircle,
} from "lucide-react";
import type {
  MetricsData,
  CachingMetrics,
  EnvironmentBreakdownItem,
  AgentBreakdownItem,
} from "@/components/dashboard/types";

interface MetricsSummaryGridProps {
  metrics: MetricsData;
  cachingMetrics: CachingMetrics;
  environmentBreakdown: EnvironmentBreakdownItem[];
  agentBreakdown: AgentBreakdownItem[];
  isLoadingMetrics: boolean;
  metricsError: string | null;
  copiedCurl: boolean;
  onCopyCurl: () => void;
}

export function MetricsSummaryGrid({
  metrics,
  cachingMetrics,
  environmentBreakdown,
  agentBreakdown,
  isLoadingMetrics,
  metricsError,
  copiedCurl,
  onCopyCurl,
}: MetricsSummaryGridProps) {
  const hasDashboardData = metrics.totalRequests > 0;

  return (
    <>
      {metricsError && (
        <div className="flex items-center gap-2.5 p-3 rounded-xl bg-rose-500/10 border border-rose-500/20 text-rose-400 text-xs">
          <AlertCircle className="h-4 w-4 shrink-0" />
          <span>{metricsError}</span>
        </div>
      )}

      {/* ── Metric Cards Row ───────────────────────────────── */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 w-full">
        {/* Total Spend */}
        <div className="bento-card bento-card-hover p-5 w-full border border-zinc-800/80 bg-zinc-900/90 hover:border-zinc-700 transition-all duration-200">
          <div className="flex items-center justify-between">
            <span className="text-xs font-mono font-medium text-zinc-400 uppercase tracking-wider">
              Total Spend
            </span>
            <div
              className={`p-2 rounded-lg bg-zinc-950 border border-zinc-800 ${
                hasDashboardData ? "text-indigo-400" : "text-zinc-600"
              }`}
            >
              <DollarSign className="h-4 w-4" />
            </div>
          </div>
          <div className="mt-4 flex items-baseline justify-between">
            {isLoadingMetrics && !hasDashboardData ? (
              <span className="text-xl font-mono text-zinc-600 animate-pulse">Loading…</span>
            ) : hasDashboardData ? (
              <>
                <span className="text-2xl sm:text-3xl font-bold font-mono text-zinc-50 tracking-tight">
                  ${metrics.totalSpend.toFixed(4)}
                </span>
                <span className="text-xs font-mono font-medium text-indigo-400 flex items-center gap-0.5">
                  USD
                </span>
              </>
            ) : (
              <>
                <span className="text-2xl sm:text-3xl font-bold font-mono text-zinc-600 tracking-tight">
                  --
                </span>
                <span className="text-[11px] font-mono text-zinc-500 bg-zinc-950 px-1.5 py-0.5 rounded border border-zinc-800">
                  No Data
                </span>
              </>
            )}
          </div>
          <p className="mt-1 text-xs text-zinc-500 font-sans">Real-time aggregate LLM cost</p>
        </div>

        {/* Total Tokens */}
        <div className="bento-card bento-card-hover p-5 w-full border border-zinc-800/80 bg-zinc-900/90 hover:border-zinc-700 transition-all duration-200">
          <div className="flex items-center justify-between">
            <span className="text-xs font-mono font-medium text-zinc-400 uppercase tracking-wider">
              Total Tokens
            </span>
            <div
              className={`p-2 rounded-lg bg-zinc-950 border border-zinc-800 ${
                hasDashboardData ? "text-sky-400" : "text-zinc-600"
              }`}
            >
              <Cpu className="h-4 w-4" />
            </div>
          </div>
          <div className="mt-4 flex items-baseline justify-between">
            {hasDashboardData ? (
              <>
                <span className="text-2xl sm:text-3xl font-bold font-mono text-zinc-50 tracking-tight">
                  {metrics.totalTokens.toLocaleString()}
                </span>
                <span className="text-xs font-mono font-medium text-sky-400">Tokens</span>
              </>
            ) : (
              <>
                <span className="text-2xl sm:text-3xl font-bold font-mono text-zinc-600 tracking-tight">
                  --
                </span>
                <span className="text-[11px] font-mono text-zinc-500 bg-zinc-950 px-1.5 py-0.5 rounded border border-zinc-800">
                  No Data
                </span>
              </>
            )}
          </div>
          <p className="mt-1 text-xs text-zinc-500 font-sans">Prompt + completion tokens</p>
        </div>

        {/* API Ingestions */}
        <div className="bento-card bento-card-hover p-5 w-full border border-zinc-800/80 bg-zinc-900/90 hover:border-zinc-700 transition-all duration-200">
          <div className="flex items-center justify-between">
            <span className="text-xs font-mono font-medium text-zinc-400 uppercase tracking-wider">
              API Ingestions
            </span>
            <div
              className={`p-2 rounded-lg bg-zinc-950 border border-zinc-800 ${
                hasDashboardData ? "text-violet-400" : "text-zinc-600"
              }`}
            >
              <Activity className="h-4 w-4" />
            </div>
          </div>
          <div className="mt-4 flex items-baseline justify-between">
            {hasDashboardData ? (
              <>
                <span className="text-2xl sm:text-3xl font-bold font-mono text-zinc-50 tracking-tight">
                  {metrics.totalRequests}
                </span>
                <span className="text-xs font-mono font-medium text-violet-400">Logs</span>
              </>
            ) : (
              <>
                <span className="text-2xl sm:text-3xl font-bold font-mono text-zinc-600 tracking-tight">
                  --
                </span>
                <span className="text-[11px] font-mono text-zinc-500 bg-zinc-950 px-1.5 py-0.5 rounded border border-zinc-800">
                  No Data
                </span>
              </>
            )}
          </div>
          <p className="mt-1 text-xs text-zinc-500 font-sans">Recorded telemetry logs</p>
        </div>

        {/* Top Model */}
        <div className="bento-card bento-card-hover p-5 w-full border border-zinc-800/80 bg-zinc-900/90 hover:border-zinc-700 transition-all duration-200">
          <div className="flex items-center justify-between">
            <span className="text-xs font-mono font-medium text-zinc-400 uppercase tracking-wider">
              Top Model
            </span>
            <div
              className={`p-2 rounded-lg bg-zinc-950 border border-zinc-800 ${
                hasDashboardData ? "text-amber-400" : "text-zinc-600"
              }`}
            >
              <Zap className="h-4 w-4" />
            </div>
          </div>
          <div className="mt-4 flex items-baseline justify-between">
            {hasDashboardData ? (
              <span className="text-lg sm:text-xl font-bold font-mono text-zinc-50 truncate break-all block">
                {metrics.topModel}
              </span>
            ) : (
              <>
                <span className="text-2xl sm:text-3xl font-bold font-mono text-zinc-600 tracking-tight">
                  --
                </span>
                <span className="text-[11px] font-mono text-zinc-500 bg-zinc-950 px-1.5 py-0.5 rounded border border-zinc-800">
                  No Data
                </span>
              </>
            )}
          </div>
          <p className="mt-2 text-xs text-zinc-500 font-sans">
            {hasDashboardData ? "Highest spend model" : "No telemetry logs recorded yet"}
          </p>
        </div>
      </div>

      {/* ── Prompt Caching Intelligence Banner ────────────────── */}
      <div className="bento-card p-5 border border-indigo-900/50 bg-gradient-to-r from-indigo-950/40 via-zinc-900/90 to-zinc-900/90 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <div className="p-2.5 rounded-xl bg-indigo-500/10 border border-indigo-500/20 text-indigo-400 shrink-0">
            <Zap className="h-5 w-5" />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <h4 className="text-sm font-semibold text-zinc-100 font-sans">
                Prompt Caching Intelligence
              </h4>
              {hasDashboardData ? (
                <span className="px-2 py-0.5 rounded text-[10px] font-bold font-mono bg-indigo-500/20 text-indigo-300 border border-indigo-500/30">
                  {cachingMetrics.cacheHitRate}% CACHE HIT RATE
                </span>
              ) : (
                <span className="px-2 py-0.5 rounded text-[10px] font-bold font-mono bg-zinc-800 text-zinc-500 border border-zinc-700/60">
                  NO DATA
                </span>
              )}
            </div>
            {cachingMetrics.totalCachedTokens > 0 ? (
              <p className="text-xs text-zinc-400 mt-0.5 font-sans">
                Automatic prompt caching discounts applied to repetitive system prompts &amp; context headers
              </p>
            ) : (
              <p className="text-xs text-indigo-300/70 mt-0.5 font-sans">
                No cached tokens yet. Send{" "}
                <code className="text-[10px] bg-indigo-900/30 px-1 rounded border border-indigo-500/20">
                  cached_tokens
                </code>{" "}
                in your telemetry payload to start tracking savings here.
              </p>
            )}
          </div>
        </div>
        <div className="flex items-center gap-6 font-mono text-xs shrink-0 self-end sm:self-auto">
          <div>
            <span className="text-zinc-500 block text-[10px] uppercase">Cached Tokens</span>
            <span className={hasDashboardData ? "text-zinc-100 font-bold" : "text-zinc-600 font-bold"}>
              {hasDashboardData ? cachingMetrics.totalCachedTokens.toLocaleString() : "--"}
            </span>
          </div>
          <div>
            <span className="text-zinc-500 block text-[10px] uppercase">Cache Savings</span>
            <span className={hasDashboardData ? "text-indigo-400 font-bold" : "text-zinc-600 font-bold"}>
              {hasDashboardData ? `$${cachingMetrics.totalSavingsUSD.toFixed(4)}` : "--"}
            </span>
          </div>
        </div>
      </div>

      {/* ── Metadata & Environment Analytics Bento Section ────────────────── */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 w-full">
        {/* Environment Distribution */}
        <div className="bento-card p-5 border border-zinc-800/80 bg-zinc-900/90 flex flex-col justify-between">
          <div>
            <div className="flex items-center justify-between mb-3">
              <h3 className="text-sm font-semibold text-zinc-50 flex items-center gap-2 font-sans tracking-tight">
                <ShieldCheck className="h-4 w-4 text-indigo-400" />
                Environment Breakdown
              </h3>
              <span className="text-xs font-mono text-zinc-500">By Deployment Tag</span>
            </div>
            <p className="text-xs text-zinc-400 mb-4 font-sans">
              Cost distribution across production, staging, and development environments.
            </p>
          </div>
          <div className="space-y-3 font-mono text-xs">
            {environmentBreakdown.length === 0 ? (
              <div className="py-8 flex flex-col items-center gap-4 text-center">
                <div className="h-12 w-12 rounded-xl bg-indigo-500/10 border border-indigo-500/20 flex items-center justify-center">
                  <ShieldCheck className="h-6 w-6 text-indigo-400" />
                </div>
                <div className="space-y-1">
                  <p className="text-xs font-semibold text-zinc-300 font-sans">
                    No environment data yet
                  </p>
                  <p className="text-[11px] text-zinc-600 font-sans max-w-[200px] leading-relaxed">
                    Tag your API calls with an{" "}
                    <code className="text-indigo-400 font-mono text-[10px]">environment</code> field
                    to track cost by deployment.
                  </p>
                </div>
                <button
                  id="env-empty-send-test-btn"
                  onClick={() => {
                    const el = document.getElementById("ingestion-api-tester-section");
                    if (el) el.scrollIntoView({ behavior: "smooth", block: "start" });
                  }}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-indigo-600/80 hover:bg-indigo-500 text-white text-[11px] font-semibold font-sans transition-all duration-200 hover:scale-[1.02] active:scale-[0.98] shadow-sm shadow-indigo-900/30"
                >
                  <Send className="h-3 w-3" />
                  Send Test Event
                </button>
              </div>
            ) : (
              environmentBreakdown.map((env) => (
                <div key={env.name} className="space-y-1">
                  <div className="flex items-center justify-between text-zinc-300">
                    <span className="capitalize font-medium flex items-center gap-2">
                      <span
                        className={`h-2 w-2 rounded-full ${
                          env.name === "production"
                            ? "bg-indigo-400"
                            : env.name === "staging"
                            ? "bg-sky-400"
                            : "bg-zinc-500"
                        }`}
                      />
                      {env.name}
                    </span>
                    <div className="flex items-center gap-2">
                      <span className="text-zinc-500 font-sans">{env.requests} reqs</span>
                      <span className="font-semibold text-zinc-100">
                        ${env.spend.toFixed(4)} ({env.percentage}%)
                      </span>
                    </div>
                  </div>
                  <div className="w-full bg-zinc-950 rounded-full h-1.5 overflow-hidden border border-zinc-800/60">
                    <div
                      className={`h-full rounded-full transition-all ${
                        env.name === "production"
                          ? "bg-indigo-500"
                          : env.name === "staging"
                          ? "bg-sky-500"
                          : "bg-zinc-600"
                      }`}
                      style={{ width: `${Math.min(env.percentage, 100)}%` }}
                    />
                  </div>
                </div>
              ))
            )}
          </div>
        </div>

        {/* Agent Intelligence Breakdown */}
        <div className="bento-card p-5 border border-zinc-800/80 bg-zinc-900/90 flex flex-col justify-between">
          <div>
            <div className="flex items-center justify-between mb-3">
              <h3 className="text-sm font-semibold text-zinc-50 flex items-center gap-2 font-sans tracking-tight">
                <Cpu className="h-4 w-4 text-indigo-400" />
                Top AI Agents Breakdown
              </h3>
              <span className="text-xs font-mono text-zinc-500">By Agent Identifier</span>
            </div>
            <p className="text-xs text-zinc-400 mb-4 font-sans">
              Granular cost, model assignment, and execution counts per AI Agent.
            </p>
          </div>
          <div className="space-y-2.5 font-mono text-xs">
            {agentBreakdown.length === 0 ? (
              <div className="py-8 flex flex-col items-center gap-4 text-center">
                <div className="h-12 w-12 rounded-xl bg-violet-500/10 border border-violet-500/20 flex items-center justify-center">
                  <Cpu className="h-6 w-6 text-violet-400" />
                </div>
                <div className="space-y-1">
                  <p className="text-xs font-semibold text-zinc-300 font-sans">No agents tracked yet</p>
                  <p className="text-[11px] text-zinc-600 font-sans max-w-[200px] leading-relaxed">
                    Pass an{" "}
                    <code className="text-violet-400 font-mono text-[10px]">agent_name</code> field in
                    telemetry to see cost per agent.
                  </p>
                </div>
                <button
                  id="agent-empty-copy-curl-btn"
                  onClick={onCopyCurl}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-violet-700/80 hover:bg-violet-600 text-white text-[11px] font-semibold font-sans transition-all duration-200 hover:scale-[1.02] active:scale-[0.98] shadow-sm shadow-violet-900/30"
                >
                  {copiedCurl ? (
                    <>
                      <CheckCircle2 className="h-3 w-3 text-white" /> Copied!
                    </>
                  ) : (
                    <>
                      <Copy className="h-3 w-3" /> Copy cURL Snippet
                    </>
                  )}
                </button>
              </div>
            ) : (
              agentBreakdown.map((agent) => {
                const topModelName = agent.top_model || agent.model || "gpt-4o";
                const distinctCount = agent.distinct_models ?? 1;
                const extraCount =
                  agent.extra_models_count ?? (distinctCount > 1 ? distinctCount - 1 : 0);

                return (
                  <div
                    key={agent.name}
                    className="flex items-center justify-between p-2.5 rounded-lg bg-zinc-950/60 border border-zinc-800/60 text-zinc-300"
                  >
                    <div className="min-w-0 pr-2">
                      <p className="font-semibold text-zinc-200 truncate">{agent.name}</p>
                      <div className="flex items-center gap-1.5 mt-0.5 font-sans">
                        <span className="text-[11px] text-zinc-400 font-mono bg-zinc-900 border border-zinc-800 px-1.5 py-0.5 rounded">
                          {topModelName}
                        </span>
                        {extraCount > 0 && (
                          <span className="text-[10px] font-semibold text-indigo-300 bg-indigo-500/10 border border-indigo-500/20 px-1.5 py-0.5 rounded-full">
                            +{extraCount} more
                          </span>
                        )}
                        <span className="text-[10px] text-zinc-500">• {agent.requests} requests</span>
                      </div>
                    </div>
                    <div className="text-right shrink-0 font-mono">
                      <span className="font-bold text-indigo-400">${agent.spend.toFixed(4)}</span>
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </div>
      </div>
    </>
  );
}
