"use client";

import { useState, useEffect, useCallback } from "react";
import { useRouter } from "next/navigation";
import { supabase } from "@/lib/supabase";
import type {
  ApiKeyItem,
  UsageLog,
  MetricsData,
  DailyTrendItem,
  ModelBreakdownItem,
  ModelPricingItem,
  PlanDetails,
  CachingMetrics,
  EnvironmentBreakdownItem,
  AgentBreakdownItem,
} from "@/components/dashboard/types";

export function useDashboardData() {
  const router = useRouter();

  const [userId, setUserId] = useState<string | null>(null);
  const [userEmail, setUserEmail] = useState<string | null>(null);
  const [userRole] = useState<"owner" | "admin" | "member" | "viewer">("owner");
  const [projectId, setProjectId] = useState<string | null>(null);

  const [isLoadingLogs, setIsLoadingLogs] = useState(false);
  const [isLoadingMetrics, setIsLoadingMetrics] = useState(false);
  const [isLoadingKeys, setIsLoadingKeys] = useState(false);
  const [isLoadingModels, setIsLoadingModels] = useState(false);
  const [logsError, setLogsError] = useState<string | null>(null);
  const [metricsError, setMetricsError] = useState<string | null>(null);

  const [metrics, setMetrics] = useState<MetricsData>({
    totalSpend: 0,
    totalTokens: 0,
    totalRequests: 0,
    topModel: "N/A",
  });
  const [dailyTrend, setDailyTrend] = useState<DailyTrendItem[]>([]);
  const [modelBreakdown, setModelBreakdown] = useState<ModelBreakdownItem[]>([]);
  const [logs, setLogs] = useState<UsageLog[]>([]);
  const [cachingMetrics, setCachingMetrics] = useState<CachingMetrics>({
    totalCachedTokens: 0,
    cacheHitRate: 0,
    totalSavingsUSD: 0,
  });
  const [environmentBreakdown, setEnvironmentBreakdown] = useState<EnvironmentBreakdownItem[]>([]);
  const [agentBreakdown, setAgentBreakdown] = useState<AgentBreakdownItem[]>([]);

  const [apiKeys, setApiKeys] = useState<ApiKeyItem[]>([]);
  const [inMemorySecrets, setInMemorySecrets] = useState<Record<string, string>>({});
  const [testApiKey, setTestApiKey] = useState<string>("");
  const [pricingModels, setPricingModels] = useState<ModelPricingItem[]>([]);
  const [testModel, setTestModel] = useState<string>("gpt-4o");

  const [planDetails, setPlanDetails] = useState<PlanDetails>({
    plan: "free",
    tierName: "Free Sandbox",
    limit: 5000,
    limitLabel: "5,000 logs/mo",
    usage: 0,
    percentage: 0,
    remaining: 5000,
  });
  const [isSwitchingPlan, setIsSwitchingPlan] = useState(false);
  const [isLoadingPortal, setIsLoadingPortal] = useState(false);

  const fetchPlanDetails = useCallback(async () => {
    try {
      const sessionRes = await supabase.auth.getSession();
      const user = sessionRes.data.session?.user;
      const token = sessionRes.data.session?.access_token;

      let profilePlan: string | null = null;
      if (user?.id) {
        const { data: profile } = await supabase
          .from("profiles")
          .select("plan")
          .eq("id", user.id)
          .maybeSingle();

        if (profile?.plan) {
          profilePlan = String(profile.plan).toLowerCase();
        }
      }

      const headers: Record<string, string> = {};
      if (token) headers["Authorization"] = `Bearer ${token}`;

      const res = await fetch("/api/plan", { headers, cache: "no-store" });
      if (res.ok) {
        const data = await res.json();
        if (data.plan) {
          const resolvedPlan = profilePlan || data.plan || "free";
          const limit = resolvedPlan === "pro" ? 500000 : 5000;
          const tierName = resolvedPlan === "pro" ? "Pro Tier" : "Free Sandbox";
          const limitLabel = resolvedPlan === "pro" ? "500,000 logs/mo" : "5,000 logs/mo";
          const usage = data.usage ?? 0;
          const percentage = Math.min(100, Number(((usage / limit) * 100).toFixed(1)));
          const remaining = Math.max(0, limit - usage);

          setPlanDetails({
            plan: resolvedPlan,
            tierName,
            limit,
            limitLabel,
            usage,
            percentage,
            remaining,
          });
        }
      }
    } catch (err) {
      console.warn("Could not fetch plan details:", err);
    }
  }, []);

  const fetchModelPricing = useCallback(async () => {
    setIsLoadingModels(true);
    try {
      const res = await fetch("/api/models", { cache: "no-store" });
      if (!res.ok) return;
      const data = await res.json();
      const models: ModelPricingItem[] = data.models ?? [];
      if (models.length > 0) {
        models.sort((a, b) => a.model_name.localeCompare(b.model_name));
        setPricingModels(models);
        const modelNames = models.map((m) => m.model_name);
        setTestModel((prev) => (modelNames.includes(prev) ? prev : modelNames[0]));
      }
    } catch (err) {
      console.warn("Could not fetch model pricing:", err);
    } finally {
      setIsLoadingModels(false);
    }
  }, []);

  const fetchApiKeys = useCallback(async () => {
    setIsLoadingKeys(true);
    try {
      const sessionRes = await supabase.auth.getSession();
      const token = sessionRes.data.session?.access_token;
      const headers: Record<string, string> = {};
      if (token) headers["Authorization"] = `Bearer ${token}`;

      const res = await fetch("/api/keys", { headers });
      if (res.ok) {
        const data = await res.json();
        const activeKeys = (data.keys || []).filter((k: ApiKeyItem) => k.is_active);
        setApiKeys(activeKeys);
        setTestApiKey((prev) => prev || (activeKeys.length > 0 ? activeKeys[0].id : ""));
      }
    } catch (err) {
      console.warn("Failed to fetch API keys:", err);
    } finally {
      setIsLoadingKeys(false);
    }
  }, []);

  const fetchMetrics = useCallback(async () => {
    setIsLoadingMetrics(true);
    setMetricsError(null);
    try {
      const sessionRes = await supabase.auth.getSession();
      const token = sessionRes.data.session?.access_token;
      const headers: Record<string, string> = {};
      if (token) headers["Authorization"] = `Bearer ${token}`;

      const res = await fetch(`/api/metrics?t=${Date.now()}`, { headers, cache: "no-store" });
      if (!res.ok) {
        setMetricsError(`Failed to load metrics (${res.status})`);
        return;
      }
      const data = await res.json();
      if (data.metrics) setMetrics(data.metrics);
      const trends = data.daily_trends || data.dailyTrend;
      if (trends) setDailyTrend(trends);
      const breakdown = data.model_breakdown || data.modelBreakdown;
      if (breakdown) setModelBreakdown(breakdown);
      if (data.cachingMetrics) setCachingMetrics(data.cachingMetrics);
      if (data.environmentBreakdown) setEnvironmentBreakdown(data.environmentBreakdown);
      if (data.agentBreakdown) setAgentBreakdown(data.agentBreakdown);
    } catch (err: any) {
      console.warn("Failed to fetch metrics:", err);
      setMetricsError(err?.message || "Failed to load metrics");
    } finally {
      setIsLoadingMetrics(false);
    }
  }, []);

  const fetchLogs = useCallback(async (uid?: string | null) => {
    setIsLoadingLogs(true);
    setLogsError(null);
    try {
      const sessionRes = await supabase.auth.getSession();
      const token = sessionRes.data.session?.access_token;
      const headers: Record<string, string> = {};
      if (token) headers["Authorization"] = `Bearer ${token}`;

      const res = await fetch(`/api/logs?t=${Date.now()}`, { headers, cache: "no-store" });
      if (res.ok) {
        const data = await res.json();
        if (data.logs) {
          setLogs(data.logs);
          return;
        }
      }

      const activeUid = uid ?? userId;
      const { data, error } = await supabase
        .from("usage_logs")
        .select("*")
        .order("created_at", { ascending: false })
        .limit(100);

      if (error) {
        console.error("Failed to fetch usage_logs:", error.message);
        setLogsError("Failed to load telemetry logs");
      } else if (data) {
        const filtered = activeUid
          ? data.filter((l: any) => !l.user_id || l.user_id === activeUid)
          : data;
        setLogs(filtered);
      }
    } catch (err: any) {
      console.warn("Could not fetch telemetry logs:", err);
      setLogsError(err?.message || "Could not fetch telemetry logs");
    } finally {
      setIsLoadingLogs(false);
    }
  }, [userId]);

  const handleUpgradeToPro = useCallback(async () => {
    setIsSwitchingPlan(true);
    try {
      const res = await fetch("/api/checkout?plan=pro");
      if (res.ok) {
        const data = await res.json();
        if (data?.url) {
          window.location.href = data.url;
          return;
        }
      }
      window.location.href = "/api/checkout?plan=pro";
    } catch (err) {
      console.warn("Checkout preflight fetch failed, falling back to redirect:", err);
      window.location.href = "/api/checkout?plan=pro";
    } finally {
      setIsSwitchingPlan(false);
    }
  }, []);

  const handleManageBilling = useCallback(async () => {
    setIsLoadingPortal(true);
    try {
      const sessionRes = await supabase.auth.getSession();
      const token = sessionRes.data.session?.access_token;
      const headers: Record<string, string> = { "Content-Type": "application/json" };
      if (token) headers["Authorization"] = `Bearer ${token}`;

      const res = await fetch("/api/billing/portal", { method: "POST", headers });
      const data = await res.json();

      if (res.ok && data.url) {
        window.location.href = data.url;
      } else {
        console.warn("Billing portal error:", data.error);
      }
    } catch (err) {
      console.warn("Could not open billing portal:", err);
    } finally {
      setIsLoadingPortal(false);
    }
  }, []);

  const handleSignOut = useCallback(async () => {
    await supabase.auth.signOut();
    router.push("/login");
  }, [router]);

  useEffect(() => {
    async function initDashboardSession() {
      try {
        const { data: sessionData, error: sessionError } = await supabase.auth.getSession();
        if (sessionError || !sessionData?.session) {
          await supabase.auth.signOut().catch(() => {});
          router.push("/login");
          return;
        }

        const { data: userData, error: userError } = await supabase.auth.getUser();
        if (userError || !userData?.user) {
          await supabase.auth.signOut().catch(() => {});
          router.push("/login");
          return;
        }

        const user = userData.user;
        setUserId(user.id);
        setUserEmail(user.email ?? null);
        setProjectId(user.id);
        fetchApiKeys();
        fetchMetrics();
        fetchLogs(user.id);
        fetchPlanDetails();
      } catch (err) {
        console.warn("Dashboard session initialization error:", err);
        await supabase.auth.signOut().catch(() => {});
        router.push("/login");
      }
    }

    initDashboardSession();
    fetchModelPricing();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const channel = supabase
      .channel("usage_logs_realtime_stream")
      .on(
        "postgres_changes",
        { event: "INSERT", schema: "public", table: "usage_logs" },
        (payload: any) => {
          const newRow = payload.new;
          if (newRow?.id) {
            const pTokens = Number(newRow.prompt_tokens ?? newRow.input_tokens ?? 0);
            const cTokens = Number(newRow.completion_tokens ?? newRow.output_tokens ?? 0);
            const tTokens = Number(newRow.total_tokens ?? pTokens + cTokens);
            const costVal = Number(newRow.total_cost_usd ?? newRow.cost ?? 0);

            const realtimeLogItem: UsageLog = {
              id: newRow.id,
              created_at: newRow.created_at || newRow.timestamp || new Date().toISOString(),
              model: newRow.model || "gpt-4o",
              prompt_tokens: pTokens,
              completion_tokens: cTokens,
              total_tokens: tTokens,
              cost: costVal,
              total_cost_usd: costVal,
              is_estimated: Boolean(newRow.is_estimated),
              environment: newRow.environment || newRow.metadata?.environment || "production",
              agent_name: newRow.agent_name || newRow.metadata?.agent_name || "default-agent",
              user_id: newRow.user_id,
            };

            setLogs((prev) => {
              if (prev.some((l) => l.id === realtimeLogItem.id)) return prev;
              return [realtimeLogItem, ...prev];
            });

            fetchMetrics();
            fetchPlanDetails();
          }
        }
      )
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, [fetchMetrics, fetchPlanDetails]);

  const refreshAll = useCallback(() => {
    fetchMetrics();
    fetchLogs(userId);
    fetchApiKeys();
    fetchPlanDetails();
  }, [fetchMetrics, fetchLogs, fetchApiKeys, fetchPlanDetails, userId]);

  return {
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
  };
}
