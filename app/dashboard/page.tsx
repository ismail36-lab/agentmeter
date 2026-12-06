"use client";

export const dynamic = "force-dynamic";

import React, { useState, useCallback } from "react";
import Link from "next/link";
import dynamicImport from "next/dynamic";
import { Zap, RefreshCw, LogOut, User, BookOpen } from "lucide-react";
import { ApiKeyManagement } from "@/components/ApiKeyManagement";
import { SessionRollups } from "@/components/SessionRollups";
import { WebhookManagement } from "@/components/WebhookManagement";
import { ProjectRetentionSettings } from "@/components/ProjectRetentionSettings";
import { DashboardHeader } from "@/components/DashboardHeader";
import { SubscriptionUsageCard } from "@/components/dashboard/SubscriptionUsageCard";
import { MetricsSummaryGrid } from "@/components/dashboard/MetricsSummaryGrid";
import { TelemetryPlaygroundAndLogs } from "@/components/dashboard/TelemetryPlaygroundAndLogs";
import { useDashboardData } from "@/hooks/useDashboardData";

const UsageTrendChart = dynamicImport(
  () => import("@/components/charts/UsageTrendChart").then((m) => m.UsageTrendChart),
  {
    ssr: false,
    loading: () => (
      <div className="bento-card h-[320px] p-5 border border-zinc-800/80 bg-zinc-900/90 animate-pulse flex items-center justify-center text-xs font-mono text-zinc-500">
        Loading usage trend chart…
      </div>
    ),
  }
);

const ModelDistributionChart = dynamicImport(
  () =>
    import("@/components/charts/ModelDistributionChart").then(
      (m) => m.ModelDistributionChart
    ),
  {
    ssr: false,
    loading: () => (
      <div className="bento-card h-[320px] p-5 border border-zinc-800/80 bg-zinc-900/90 animate-pulse flex items-center justify-center text-xs font-mono text-zinc-500">
        Loading model distribution…
      </div>
    ),
  }
);

export default function Dashboard() {
  const {
    userId,
    userEmail,
    userRole,
    projectId,
    isLoadingLogs,
    isLoadingMetrics,
    isLoadingKeys,
    isLoadingModels,
    logsError,
    metricsError,
    metrics,
    dailyTrend,
    modelBreakdown,
    logs,
    setLogs,
    cachingMetrics,
    environmentBreakdown,
    agentBreakdown,
    apiKeys,
    setApiKeys,
    inMemorySecrets,
    setInMemorySecrets,
    testApiKey,
    setTestApiKey,
    pricingModels,
    testModel,
    setTestModel,
    planDetails,
    isSwitchingPlan,
    isLoadingPortal,
    fetchApiKeys,
    fetchMetrics,
    fetchPlanDetails,
    handleUpgradeToPro,
    handleManageBilling,
    handleSignOut,
    refreshAll,
  } = useDashboardData();

  const [copiedCurl, setCopiedCurl] = useState(false);

  const buildCurlCommand = useCallback(() => {
    const selectedKeyObj = apiKeys.find((k) => k.id === testApiKey || k.key === testApiKey);
    const keyId = selectedKeyObj?.id || testApiKey;
    const memSecret = inMemorySecrets[keyId] || selectedKeyObj?.fullKey;
    const secret = memSecret || "<YOUR_SECRET_KEY>";
    const origin =
      typeof window !== "undefined"
        ? window.location.origin
        : (process.env.NEXT_PUBLIC_APP_URL ?? "");
    const bodyObj = {
      model: testModel,
      prompt_tokens: 1500,
      completion_tokens: 450,
      metadata: { source: "Dashboard Playground", agent: "InteractiveTester" },
    };
    const bodyStr = JSON.stringify(bodyObj);
    return (
      "curl -X POST " +
      origin +
      "/api/v1/telemetry \\\n" +
      '  -H "Content-Type: application/json" \\\n' +
      '  -H "x-api-key: ' +
      secret +
      '" \\\n' +
      "  -d '" +
      bodyStr.replace(/'/g, "'\\''") +
      "'"
    );
  }, [apiKeys, inMemorySecrets, testApiKey, testModel]);

  const handleCopyCurl = useCallback(() => {
    navigator.clipboard.writeText(buildCurlCommand());
    setCopiedCurl(true);
    setTimeout(() => setCopiedCurl(false), 2000);
  }, [buildCurlCommand]);

  const handleAfterIngest = useCallback(async () => {
    await Promise.all([fetchMetrics(), fetchPlanDetails()]);
  }, [fetchMetrics, fetchPlanDetails]);

  const isGlobalLoading = isLoadingLogs || isLoadingMetrics;

  return (
    <div className="min-h-screen bg-[#09090b] text-zinc-50 flex flex-col font-sans selection:bg-indigo-500/20 w-full max-w-full overflow-x-hidden">
      {/* ── Navbar ─────────────────────────────────────────────── */}
      <header className="sticky top-0 z-50 border-b border-zinc-800/80 bg-[#09090b]/80 backdrop-blur-md">
        <div className="max-w-7xl w-full mx-auto px-4 sm:px-6 py-3 sm:py-0 sm:h-16 flex flex-col sm:flex-row gap-3 items-start sm:items-center justify-between">
          <div className="flex items-center space-x-3">
            <div className="h-9 w-9 rounded-xl bg-zinc-900 border border-zinc-800 flex items-center justify-center">
              <Zap className="h-4.5 w-4.5 text-indigo-400" />
            </div>
            <div className="flex items-center gap-2">
              <span className="text-lg font-semibold tracking-tight text-zinc-50 font-sans">
                Meterix
              </span>
              <span className="text-[10px] font-mono px-1.5 py-0.5 rounded-md bg-zinc-800 text-zinc-400 border border-zinc-700/60">
                v1.0.0
              </span>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 sm:gap-3">
            <div className="flex items-center gap-2 px-3 py-1.5 rounded-lg bg-zinc-900 border border-zinc-800 text-xs text-zinc-400">
              <span className="h-1.5 w-1.5 rounded-full bg-indigo-400 animate-pulse" />
              <span className="font-mono">Ingestion API Active</span>
            </div>

            <button
              onClick={refreshAll}
              disabled={isGlobalLoading}
              className="p-2 rounded-lg bg-zinc-900 hover:bg-zinc-800 border border-zinc-800 text-zinc-400 hover:text-zinc-50 transition-colors"
              title="Refresh All Data"
            >
              <RefreshCw
                className={`h-4 w-4 ${isGlobalLoading ? "animate-spin text-indigo-400" : ""}`}
              />
            </button>

            <Link
              href="/docs"
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-zinc-900 hover:bg-zinc-800 border border-zinc-800 hover:border-zinc-700 text-xs text-zinc-300 hover:text-zinc-50 transition-colors"
              title="Developer Documentation"
            >
              <BookOpen className="h-3.5 w-3.5 text-indigo-400" />
              <span className="hidden sm:inline font-medium">Docs</span>
            </Link>

            {userEmail && (
              <div className="hidden sm:flex items-center gap-2 px-2.5 py-1.5 rounded-lg bg-zinc-900 border border-zinc-800 text-xs text-zinc-400">
                <User className="h-3.5 w-3.5 text-zinc-500" />
                <span className="font-mono max-w-[140px] sm:max-w-[200px] truncate break-all">
                  {userEmail}
                </span>
                <span
                  className={`ml-1 inline-flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-semibold font-mono border ${
                    planDetails.plan === "pro"
                      ? "bg-indigo-950/80 text-indigo-400 border-indigo-800/80 shadow-sm"
                      : "bg-zinc-800 text-zinc-400 border-zinc-700/60"
                  }`}
                >
                  {planDetails.plan === "pro" ? "PRO TIER" : "FREE SANDBOX"}
                </span>
              </div>
            )}

            <button
              id="sign-out-btn"
              onClick={handleSignOut}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-zinc-900 hover:bg-zinc-800 border border-zinc-800 hover:border-zinc-700 text-xs text-zinc-400 hover:text-zinc-50 transition-colors"
              title="Sign Out"
            >
              <LogOut className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">Sign Out</span>
            </button>
          </div>
        </div>
      </header>

      {/* ── Main ───────────────────────────────────────────────── */}
      <main className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 py-6 space-y-6 overflow-x-hidden">
        <DashboardHeader activeKeyCount={apiKeys.length} />

        <SubscriptionUsageCard
          planDetails={planDetails}
          isLoadingPortal={isLoadingPortal}
          isSwitchingPlan={isSwitchingPlan}
          onManageBilling={handleManageBilling}
          onUpgradeToPro={handleUpgradeToPro}
        />

        <MetricsSummaryGrid
          metrics={metrics}
          cachingMetrics={cachingMetrics}
          environmentBreakdown={environmentBreakdown}
          agentBreakdown={agentBreakdown}
          isLoadingMetrics={isLoadingMetrics}
          metricsError={metricsError}
          copiedCurl={copiedCurl}
          onCopyCurl={handleCopyCurl}
        />

        {/* ── Visual Charts Row (lazy-loaded) ─────────────────── */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 w-full">
          <div className="sm:col-span-2 lg:col-span-3 w-full">
            <UsageTrendChart data={dailyTrend} />
          </div>
          <div className="sm:col-span-2 lg:col-span-1 w-full">
            <ModelDistributionChart
              data={modelBreakdown}
              totalSpend={metrics.totalSpend}
              totalRecords={metrics.totalRequests}
            />
          </div>
        </div>

        <WebhookManagement />

        {projectId && (
          <ProjectRetentionSettings
            projectId={projectId}
            userRole={userRole}
            userPlan={planDetails.plan}
          />
        )}

        <SessionRollups />

        <div id="api-key-management-section">
          <ApiKeyManagement
            apiKeys={apiKeys}
            isLoading={isLoadingKeys}
            onRefresh={fetchApiKeys}
            onKeyCreated={(newKey) => {
              setApiKeys((prev) => [newKey, ...prev]);
              const rawSecretKey = newKey.fullKey || newKey.key;
              if (rawSecretKey && !rawSecretKey.includes("...")) {
                setInMemorySecrets((prev) => ({ ...prev, [newKey.id]: rawSecretKey }));
              }
              setTestApiKey(newKey.id);
            }}
            onKeyRevoked={(keyId) => {
              setApiKeys((prev) => prev.filter((k) => k.id !== keyId));
              if (testApiKey === keyId) {
                const remaining = apiKeys.filter((k) => k.id !== keyId);
                setTestApiKey(remaining.length > 0 ? remaining[0].id : "");
              }
            }}
          />
        </div>

        <TelemetryPlaygroundAndLogs
          userId={userId}
          apiKeys={apiKeys}
          inMemorySecrets={inMemorySecrets}
          testApiKey={testApiKey}
          setTestApiKey={setTestApiKey}
          pricingModels={pricingModels}
          isLoadingModels={isLoadingModels}
          testModel={testModel}
          setTestModel={setTestModel}
          logs={logs}
          setLogs={setLogs}
          isLoadingLogs={isLoadingLogs}
          logsError={logsError}
          copiedCurl={copiedCurl}
          onCopyCurl={handleCopyCurl}
          onAfterIngest={handleAfterIngest}
        />
      </main>

      <footer className="border-t border-zinc-900 py-5 text-center text-xs text-zinc-600 font-mono">
        Meterix Telemetry Infrastructure
      </footer>
    </div>
  );
}
