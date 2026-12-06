"use client";

import React, { useState, useMemo } from "react";
import {
  Terminal,
  Copy,
  CheckCircle2,
  Loader2,
  Send,
  Clock,
  Filter,
  Activity,
  Key,
  ArrowRight,
  ChevronRight,
  AlertCircle,
} from "lucide-react";
import { supabase } from "@/lib/supabase";
import type { ApiKeyItem, ModelPricingItem, UsageLog } from "@/components/dashboard/types";

function modelBadgeClass(model: string) {
  if (model === "gpt-4o")
    return "bg-emerald-500/10 text-emerald-400 border border-emerald-500/20";
  if (model === "gpt-4o-mini")
    return "bg-sky-500/10 text-sky-400 border border-sky-500/20";
  if (model === "gemini-1.5-pro" || model === "gemini-2.0-flash")
    return "bg-blue-500/10 text-blue-400 border border-blue-500/20";
  if (model === "gemini-1.5-flash")
    return "bg-pink-500/10 text-pink-400 border border-pink-500/20";
  return "bg-violet-500/10 text-violet-400 border border-violet-500/20";
}

interface TelemetryPlaygroundAndLogsProps {
  userId: string | null;
  apiKeys: ApiKeyItem[];
  inMemorySecrets: Record<string, string>;
  testApiKey: string;
  setTestApiKey: (val: string) => void;
  pricingModels: ModelPricingItem[];
  isLoadingModels: boolean;
  testModel: string;
  setTestModel: (val: string) => void;
  logs: UsageLog[];
  setLogs: React.Dispatch<React.SetStateAction<UsageLog[]>>;
  isLoadingLogs: boolean;
  logsError: string | null;
  copiedCurl: boolean;
  onCopyCurl: () => void;
  onAfterIngest: () => Promise<void>;
}

export function TelemetryPlaygroundAndLogs({
  userId,
  apiKeys,
  inMemorySecrets,
  testApiKey,
  setTestApiKey,
  pricingModels,
  isLoadingModels,
  testModel,
  setTestModel,
  logs,
  setLogs,
  isLoadingLogs,
  logsError,
  copiedCurl,
  onCopyCurl,
  onAfterIngest,
}: TelemetryPlaygroundAndLogsProps) {
  const [testPromptTokens, setTestPromptTokens] = useState<number>(1500);
  const [testCompletionTokens, setTestCompletionTokens] = useState<number>(450);
  const [isSendingTest, setIsSendingTest] = useState(false);
  const [testResult, setTestResult] = useState<any>(null);
  const [selectedFilterModel, setSelectedFilterModel] = useState<string>("all");
  const [selectedFilterEnv, setSelectedFilterEnv] = useState<string>("all");

  const filteredLogs = useMemo(() => {
    return logs.filter((log) => {
      const matchesModel =
        selectedFilterModel === "all" ||
        log.model.toLowerCase() === selectedFilterModel.toLowerCase();
      const logEnv = (log.environment || log.metadata?.environment || "production").toLowerCase();
      const matchesEnv =
        selectedFilterEnv === "all" || logEnv === selectedFilterEnv.toLowerCase();
      return matchesModel && matchesEnv;
    });
  }, [logs, selectedFilterModel, selectedFilterEnv]);

  const uniqueModels = useMemo(() => {
    const seen = new Set<string>();
    pricingModels.forEach((m) => {
      if (m.model_name) seen.add(m.model_name);
    });
    logs.forEach((log) => {
      if (log.model) seen.add(log.model);
    });
    return Array.from(seen).sort((a, b) => a.localeCompare(b));
  }, [pricingModels, logs]);

  const handleSendTestTelemetry = async () => {
    const selectedKeyObj = apiKeys.find((k) => k.id === testApiKey || k.key === testApiKey);
    const keyId = selectedKeyObj?.id || testApiKey;
    const memorySecret =
      inMemorySecrets[keyId] ||
      selectedKeyObj?.fullKey ||
      (!testApiKey.includes("...") && testApiKey.startsWith("mx_") ? testApiKey : undefined);

    setIsSendingTest(true);
    setTestResult(null);
    try {
      const headers: Record<string, string> = {
        "Content-Type": "application/json",
        "x-internal-test": "true",
      };

      if (memorySecret && !memorySecret.includes("...")) {
        headers["x-api-key"] = memorySecret;
        headers["Authorization"] = `Bearer ${memorySecret}`;
      } else {
        const sessionRes = await supabase.auth.getSession();
        const token = sessionRes.data.session?.access_token;
        if (token) {
          headers["Authorization"] = `Bearer ${token}`;
        }
      }

      const res = await fetch("/api/v1/telemetry", {
        method: "POST",
        headers,
        body: JSON.stringify({
          key_id: keyId,
          model: testModel,
          prompt_tokens: testPromptTokens,
          completion_tokens: testCompletionTokens,
          metadata: { source: "Dashboard Playground", agent: "InteractiveTester" },
        }),
      });

      const data = await res.json();
      setTestResult(data);

      if (res.ok && data.success && data.log_id) {
        const optimisticLogItem: UsageLog = {
          id: data.log_id,
          created_at: data.timestamp || new Date().toISOString(),
          model: data.model || testModel,
          prompt_tokens: Number(data.prompt_tokens ?? testPromptTokens),
          completion_tokens: Number(data.completion_tokens ?? testCompletionTokens),
          total_tokens: Number(data.total_tokens ?? testPromptTokens + testCompletionTokens),
          cost: Number(data.calculated_cost ?? 0),
          total_cost_usd: Number(data.calculated_cost ?? 0),
          is_estimated: Boolean(data.is_estimated),
          environment: data.environment || "production",
          agent_name: data.agent_name || "default-agent",
          user_id: userId || undefined,
        };

        setLogs((prevLogs) => {
          if (prevLogs.some((l) => l.id === optimisticLogItem.id)) return prevLogs;
          return [optimisticLogItem, ...prevLogs];
        });

        await onAfterIngest();
      }
    } catch (err: any) {
      console.error("[tester-ui] Test telemetry request failed:", err);
      setTestResult({ error: "Request Failed", details: err.message });
    } finally {
      setIsSendingTest(false);
    }
  };

  return (
    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 w-full">
      {/* API Tester */}
      <div
        id="ingestion-api-tester-section"
        className="bento-card p-6 space-y-4 sm:col-span-2 lg:col-span-1 w-full border border-zinc-800/80 bg-zinc-900/90"
      >
        <div className="flex items-center justify-between gap-2 flex-wrap">
          <h3 className="text-sm font-semibold text-zinc-50 flex items-center gap-2 font-sans tracking-tight">
            <Terminal className="h-4 w-4 text-indigo-400" />
            Ingestion API Tester
          </h3>
          <div className="flex items-center gap-2">
            <span className="text-[10px] font-mono px-2 py-0.5 rounded-md bg-zinc-950 text-zinc-400 border border-zinc-800">
              POST /api/v1/telemetry
            </span>
            <button
              id="copy-curl-btn"
              type="button"
              onClick={onCopyCurl}
              title="Copy cURL command to clipboard"
              className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-[10px] font-mono font-medium border transition-all duration-150 bg-zinc-900 border-zinc-700 text-zinc-400 hover:border-indigo-500/60 hover:text-indigo-300 hover:bg-indigo-950/40 active:scale-95"
            >
              {copiedCurl ? (
                <>
                  <CheckCircle2 className="h-3 w-3 text-indigo-400" />
                  Copied!
                </>
              ) : (
                <>
                  <Copy className="h-3 w-3" />
                  Copy cURL
                </>
              )}
            </button>
          </div>
        </div>

        <p className="text-xs text-zinc-500">
          Send test telemetry payload using your API key to verify pricing and live database insertion.
        </p>

        <div className="space-y-3 font-mono text-xs">
          <div>
            <label className="block text-zinc-500 mb-1 font-sans">API Key Selection</label>
            <select
              value={testApiKey}
              onChange={(e) => setTestApiKey(e.target.value)}
              className="w-full bg-zinc-950 border border-zinc-800 rounded-lg p-2.5 text-zinc-200 focus:outline-none focus:border-indigo-500/60 transition-colors text-xs font-mono"
            >
              {apiKeys.length === 0 ? (
                <option value="">No keys available — Generate key above</option>
              ) : (
                apiKeys.map((k) => {
                  const prefix =
                    k.display_prefix ||
                    (k.key && !k.key.includes("...") ? k.key.slice(0, 12) : "mx_live_");
                  const suffix =
                    k.display_suffix ||
                    (k.key && !k.key.includes("...") ? k.key.slice(-4) : "");
                  const maskedDisplay = `${prefix}...${suffix}`;
                  const hasSecret = Boolean(inMemorySecrets[k.id] || k.fullKey);
                  return (
                    <option key={k.id} value={k.id}>
                      {k.name} ({maskedDisplay}) {hasSecret ? "✓ In Memory" : ""}
                    </option>
                  );
                })
              )}
            </select>
          </div>

          <div>
            <label className="block text-zinc-500 mb-1 flex items-center gap-1.5">
              Target Model
              {isLoadingModels && <Loader2 className="h-3 w-3 animate-spin text-zinc-600" />}
            </label>
            <select
              value={testModel}
              onChange={(e) => setTestModel(e.target.value)}
              disabled={isLoadingModels}
              className="w-full bg-zinc-900 border border-zinc-800 rounded-lg p-2.5 text-zinc-200 focus:outline-none focus:border-zinc-600 transition-colors disabled:opacity-50"
            >
              {pricingModels.length === 0 ? (
                isLoadingModels ? (
                  <option value="">Loading models…</option>
                ) : (
                  <option value="gpt-4o">gpt-4o (fallback — no models loaded)</option>
                )
              ) : (
                pricingModels.map((m) => (
                  <option key={m.model_name} value={m.model_name}>
                    {m.model_name} (${m.input_price_per_million.toFixed(2)} / $
                    {m.output_price_per_million.toFixed(2)} per 1M)
                  </option>
                ))
              )}
            </select>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 w-full">
            <div>
              <label className="block text-zinc-500 mb-1">Prompt Tokens</label>
              <input
                type="number"
                value={testPromptTokens}
                onChange={(e) => setTestPromptTokens(Number(e.target.value))}
                className="w-full bg-zinc-900 border border-zinc-800 rounded-lg p-2 text-zinc-200 focus:outline-none focus:border-zinc-600 transition-colors"
              />
            </div>
            <div>
              <label className="block text-zinc-500 mb-1">Completion Tokens</label>
              <input
                type="number"
                value={testCompletionTokens}
                onChange={(e) => setTestCompletionTokens(Number(e.target.value))}
                className="w-full bg-zinc-900 border border-zinc-800 rounded-lg p-2 text-zinc-200 focus:outline-none focus:border-zinc-600 transition-colors"
              />
            </div>
          </div>

          <button
            onClick={handleSendTestTelemetry}
            disabled={isSendingTest || !testApiKey}
            className="w-full py-2.5 px-4 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white font-medium text-xs flex items-center justify-center gap-2 transition-all shadow-sm disabled:opacity-40"
          >
            {isSendingTest ? (
              <>
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                <span>Sending…</span>
              </>
            ) : (
              <>
                <Send className="h-3.5 w-3.5" />
                <span>Send Telemetry</span>
              </>
            )}
          </button>
        </div>

        {testResult && (
          <div className="p-3 rounded-lg bg-[#0c0d0e] border border-zinc-800 text-[11px] font-mono space-y-1 w-full">
            <div className="flex items-center justify-between text-zinc-500">
              <span>API Response:</span>
              <div className="flex items-center gap-2">
                <span className={testResult.success ? "text-indigo-400" : "text-rose-400"}>
                  {testResult.success ? "200 OK" : "Error"}
                </span>
                <button
                  type="button"
                  onClick={onCopyCurl}
                  title="Copy cURL command"
                  className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-mono border transition-all duration-150 bg-zinc-900 border-zinc-800 text-zinc-500 hover:border-indigo-500/50 hover:text-indigo-300 hover:bg-indigo-950/30 active:scale-95"
                >
                  {copiedCurl ? (
                    <>
                      <CheckCircle2 className="h-2.5 w-2.5 text-indigo-400" />
                      Copied!
                    </>
                  ) : (
                    <>
                      <Copy className="h-2.5 w-2.5" />
                      cURL
                    </>
                  )}
                </button>
              </div>
            </div>
            <div className="w-full max-w-full overflow-x-auto">
              <pre className="text-zinc-300 p-1 max-h-32">
                {JSON.stringify(testResult, null, 2)}
              </pre>
            </div>
          </div>
        )}
      </div>

      {/* Telemetry Table */}
      <div className="sm:col-span-2 lg:col-span-3 bento-card p-6 space-y-4 flex flex-col w-full border border-zinc-800/80 bg-zinc-900/90">
        <div className="flex flex-col sm:flex-row gap-3 items-start sm:items-center justify-between">
          <div>
            <h3 className="text-sm font-semibold text-zinc-50 flex items-center gap-2 font-sans tracking-tight">
              <Clock className="h-4 w-4 text-indigo-400" />
              Live Telemetry Activity Log
            </h3>
            <p className="text-xs text-zinc-500 mt-0.5 font-sans">
              Recent API logs ingested into Supabase usage_logs
            </p>
          </div>

          <div className="flex items-center gap-2">
            <Filter className="h-3.5 w-3.5 text-zinc-500" />
            <select
              value={selectedFilterEnv}
              onChange={(e) => setSelectedFilterEnv(e.target.value)}
              className="bg-zinc-950 border border-zinc-800 text-xs rounded-lg px-2.5 py-1.5 text-zinc-300 focus:outline-none focus:border-indigo-500/60 font-mono transition-colors"
            >
              <option value="all">All Envs</option>
              <option value="production">production</option>
              <option value="staging">staging</option>
              <option value="development">development</option>
            </select>
            <select
              value={selectedFilterModel}
              onChange={(e) => setSelectedFilterModel(e.target.value)}
              className="bg-zinc-950 border border-zinc-800 text-xs rounded-lg px-2.5 py-1.5 text-zinc-300 focus:outline-none focus:border-indigo-500/60 font-mono transition-colors"
            >
              <option value="all">All Models</option>
              {uniqueModels.map((m) => (
                <option key={m} value={m}>
                  {m}
                </option>
              ))}
            </select>
          </div>
        </div>

        {logsError && (
          <div className="flex items-center gap-2 p-3 rounded-lg bg-rose-500/10 border border-rose-500/20 text-rose-400 text-xs">
            <AlertCircle className="h-4 w-4 shrink-0" />
            <span>{logsError}</span>
          </div>
        )}

        <div className="w-full max-w-full overflow-x-auto rounded-xl border border-zinc-800 bg-zinc-900">
          <table className="w-full text-left text-xs font-mono">
            <thead className="bg-zinc-900/50 text-zinc-400 uppercase tracking-wider text-[10px] border-b border-zinc-800">
              <tr>
                <th className="py-3 px-4 whitespace-nowrap">Time</th>
                <th className="py-3 px-4 min-w-[10rem] whitespace-nowrap">Model</th>
                <th className="py-3 px-4 whitespace-nowrap">Prompt</th>
                <th className="py-3 px-4 whitespace-nowrap">Completion</th>
                <th className="py-3 px-4 whitespace-nowrap">Total Tokens</th>
                <th className="py-3 px-4 text-right whitespace-nowrap">Cost (USD)</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-800/60 text-zinc-300">
              {isLoadingLogs ? (
                <tr>
                  <td colSpan={6} className="py-6 text-center text-zinc-500">
                    <Loader2 className="h-4 w-4 animate-spin inline mr-2 text-indigo-400" />
                    Loading telemetry logs…
                  </td>
                </tr>
              ) : filteredLogs.length === 0 ? (
                <tr>
                  <td colSpan={6} className="py-0">
                    <div className="flex flex-col items-center justify-center gap-5 px-6 py-12 text-center">
                      <div className="relative">
                        <div className="h-16 w-16 rounded-2xl bg-gradient-to-br from-indigo-500/20 to-violet-500/10 border border-indigo-500/20 flex items-center justify-center">
                          <Activity className="h-8 w-8 text-indigo-400" />
                        </div>
                        <div className="absolute -top-1 -right-1 h-5 w-5 rounded-full bg-zinc-950 border border-zinc-800 flex items-center justify-center">
                          <span className="block h-2 w-2 rounded-full bg-indigo-400 animate-pulse" />
                        </div>
                      </div>

                      <div className="space-y-1.5 max-w-xs">
                        <h3 className="text-sm font-semibold text-zinc-100 font-sans">
                          Waiting for your first event
                        </h3>
                        <p className="text-xs text-zinc-500 font-sans leading-relaxed">
                          Generate an API key and send a telemetry payload. Logs appear here in real-time via Supabase Realtime.
                        </p>
                      </div>

                      <div className="flex flex-col sm:flex-row items-center gap-2 text-[11px] font-mono text-zinc-500">
                        <div className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-zinc-900 border border-zinc-800">
                          <span className="text-indigo-400 font-bold">1</span>
                          <Key className="h-3 w-3 text-zinc-500" />
                          <span>Create API Key</span>
                        </div>
                        <ArrowRight className="h-3 w-3 text-zinc-700 hidden sm:block" />
                        <div className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-zinc-900 border border-zinc-800">
                          <span className="text-indigo-400 font-bold">2</span>
                          <Send className="h-3 w-3 text-zinc-500" />
                          <span>Send Test Event</span>
                        </div>
                        <ArrowRight className="h-3 w-3 text-zinc-700 hidden sm:block" />
                        <div className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-zinc-900 border border-zinc-800">
                          <span className="text-indigo-400 font-bold">3</span>
                          <Activity className="h-3 w-3 text-zinc-500" />
                          <span>Logs appear live</span>
                        </div>
                      </div>

                      <div className="flex flex-col sm:flex-row items-center gap-2.5">
                        <button
                          id="telemetry-empty-generate-key-btn"
                          onClick={() => {
                            const el = document.getElementById("api-key-management-section");
                            if (el) el.scrollIntoView({ behavior: "smooth", block: "start" });
                          }}
                          className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-semibold font-sans transition-all duration-200 shadow-md shadow-indigo-900/40 hover:scale-[1.02] active:scale-[0.98]"
                        >
                          <Key className="h-3.5 w-3.5" />
                          Generate API Key
                          <ChevronRight className="h-3.5 w-3.5 opacity-70" />
                        </button>
                        <button
                          id="telemetry-empty-copy-curl-btn"
                          onClick={onCopyCurl}
                          className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg bg-zinc-900 hover:bg-zinc-800 border border-zinc-700 hover:border-zinc-600 text-zinc-300 text-xs font-semibold font-sans transition-all duration-200 hover:scale-[1.02] active:scale-[0.98]"
                        >
                          {copiedCurl ? (
                            <>
                              <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400" />
                              <span className="text-emerald-400">cURL Copied!</span>
                            </>
                          ) : (
                            <>
                              <Copy className="h-3.5 w-3.5" />
                              Copy cURL Command
                            </>
                          )}
                        </button>
                      </div>
                    </div>
                  </td>
                </tr>
              ) : (
                filteredLogs.slice(0, 15).map((log) => (
                  <tr key={log.id} className="hover:bg-zinc-900/40 transition-colors">
                    <td className="py-3 px-4 text-zinc-500 whitespace-nowrap" suppressHydrationWarning>
                      {new Date(log.created_at || log.timestamp || Date.now()).toLocaleTimeString([], {
                        hour: "2-digit",
                        minute: "2-digit",
                        second: "2-digit",
                      })}
                    </td>
                    <td className="py-3 px-4 whitespace-nowrap">
                      <div className="flex items-center gap-2">
                        <span
                          className={`inline-flex items-center whitespace-nowrap shrink-0 max-w-full px-2.5 py-1 rounded-full text-[10px] font-semibold truncate break-all ${modelBadgeClass(
                            log.model
                          )}`}
                        >
                          {log.model}
                        </span>
                        {log.is_estimated && (
                          <span className="inline-flex items-center px-1.5 py-0.5 rounded text-[9px] font-medium bg-amber-950/70 text-amber-400 border border-amber-800/60 font-sans tracking-wide">
                            Estimated
                          </span>
                        )}
                      </div>
                    </td>
                    <td className="py-3 px-4 text-zinc-500">
                      {(log.prompt_tokens ?? log.input_tokens ?? 0).toLocaleString()}
                    </td>
                    <td className="py-3 px-4 text-zinc-500">
                      {(log.completion_tokens ?? log.output_tokens ?? 0).toLocaleString()}
                    </td>
                    <td className="py-3 px-4 font-semibold text-zinc-200">
                      {(
                        log.total_tokens ??
                        (log.prompt_tokens ?? log.input_tokens ?? 0) +
                          (log.completion_tokens ?? log.output_tokens ?? 0)
                      ).toLocaleString()}
                    </td>
                    <td className="py-3 px-4 text-right text-indigo-400 font-semibold font-mono">
                      ${Number(log.cost ?? log.total_cost_usd ?? 0).toFixed(6)}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
