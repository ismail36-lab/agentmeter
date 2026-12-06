export interface ApiKeyItem {
  id: string;
  name: string;
  key: string;
  display_prefix?: string;
  display_suffix?: string;
  is_active: boolean;
  created_at: string;
  is_legacy?: boolean;
  fullKey?: string;
}

export interface UsageLog {
  id: string;
  created_at: string;
  timestamp?: string;
  model: string;
  prompt_tokens?: number;
  input_tokens?: number;
  completion_tokens?: number;
  output_tokens?: number;
  total_tokens?: number;
  cost?: number;
  total_cost_usd?: number;
  is_estimated?: boolean;
  api_key?: string;
  user_id?: string;
  environment?: string;
  agent_name?: string;
  cached_tokens?: number;
  metadata?: any;
}

export interface MetricsData {
  totalSpend: number;
  totalTokens: number;
  totalRequests: number;
  topModel: string;
}

export interface DailyTrendItem {
  date: string;
  spend: number;
  tokens: number;
}

export interface ModelBreakdownItem {
  name: string;
  value: number;
  color: string;
}

export interface ModelPricingItem {
  model_name: string;
  provider: string;
  input_price_per_million: number;
  output_price_per_million: number;
}

export interface PlanDetails {
  plan: string;
  tierName: string;
  limit: number;
  limitLabel: string;
  usage: number;
  percentage: number;
  remaining: number;
}

export interface CachingMetrics {
  totalCachedTokens: number;
  cacheHitRate: number;
  totalSavingsUSD: number;
}

export interface EnvironmentBreakdownItem {
  name: string;
  spend: number;
  requests: number;
  percentage: number;
}

export interface AgentBreakdownItem {
  name: string;
  spend: number;
  requests: number;
  model: string;
  top_model?: string;
  distinct_models?: number;
  extra_models_count?: number;
}
