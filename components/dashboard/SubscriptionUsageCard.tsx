"use client";

import React from "react";
import {
  TrendingUp,
  CreditCard,
  Loader2,
  Zap,
  AlertTriangle,
  AlertCircle,
} from "lucide-react";
import type { PlanDetails } from "@/components/dashboard/types";

interface SubscriptionUsageCardProps {
  planDetails: PlanDetails;
  isLoadingPortal: boolean;
  isSwitchingPlan: boolean;
  onManageBilling: () => void;
  onUpgradeToPro: () => void;
}

export function SubscriptionUsageCard({
  planDetails,
  isLoadingPortal,
  isSwitchingPlan,
  onManageBilling,
  onUpgradeToPro,
}: SubscriptionUsageCardProps) {
  return (
    <div className="bento-card p-6 space-y-4">
      <div className="flex flex-col sm:flex-row gap-3 items-start sm:items-center justify-between">
        <div className="flex items-center gap-3">
          <div className="p-2.5 rounded-xl bg-zinc-900 border border-zinc-800 text-indigo-400 shrink-0">
            <TrendingUp className="h-5 w-5" />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <h3 className="text-sm font-semibold text-zinc-100">Subscription &amp; Usage</h3>
              <span
                className={`px-2.5 py-0.5 rounded text-[10px] font-bold font-mono border ${
                  planDetails.plan === "pro"
                    ? "bg-indigo-950/80 text-indigo-400 border-indigo-800/60"
                    : "bg-zinc-800 text-zinc-400 border-zinc-700/60"
                }`}
              >
                {planDetails.plan === "pro" ? "PRO TIER" : "FREE SANDBOX"}
              </span>
            </div>
            <p className="text-xs text-zinc-400 mt-1">
              <span className="font-semibold text-zinc-100">
                {planDetails.usage.toLocaleString()} / {planDetails.limit.toLocaleString()} logs used
              </span>{" "}
              this month ({planDetails.percentage}%) ·{" "}
              <span className="text-zinc-500 font-mono">
                {planDetails.remaining.toLocaleString()} remaining
              </span>
            </p>
          </div>
        </div>

        <div className="flex items-center gap-3 self-start sm:self-auto shrink-0">
          {planDetails.plan === "pro" ? (
            <button
              id="manage-subscription-btn"
              onClick={onManageBilling}
              disabled={isLoadingPortal}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-lg text-xs font-medium bg-indigo-600 hover:bg-indigo-500 text-white transition-all shadow-sm"
              title="Open Lemon Squeezy Customer Portal"
            >
              {isLoadingPortal ? (
                <Loader2 className="h-4 w-4 animate-spin flex-shrink-0" />
              ) : (
                <CreditCard className="h-4 w-4 flex-shrink-0" />
              )}
              Manage Subscription
            </button>
          ) : (
            <button
              onClick={onUpgradeToPro}
              disabled={isSwitchingPlan}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-lg text-xs font-medium bg-indigo-600 hover:bg-indigo-500 text-white transition-all shadow-sm"
            >
              {isSwitchingPlan ? (
                <Loader2 className="h-4 w-4 animate-spin flex-shrink-0" />
              ) : (
                <Zap className="h-4 w-4 flex-shrink-0" />
              )}
              Upgrade to Pro ($99/mo)
            </button>
          )}
        </div>
      </div>

      <div className="w-full bg-zinc-900 rounded-full h-2.5 overflow-hidden border border-zinc-800/80">
        <div
          className={`h-full rounded-full transition-all duration-500 ${
            planDetails.percentage >= 90
              ? "bg-rose-500"
              : planDetails.percentage >= 75
              ? "bg-amber-500"
              : "bg-indigo-500"
          }`}
          style={{ width: `${Math.min(planDetails.percentage, 100)}%` }}
        />
      </div>

      {planDetails.percentage >= 80 && (
        <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 p-3.5 rounded-xl bg-amber-950/40 border border-amber-800/60 text-xs">
          <div className="flex items-center gap-2 text-amber-300">
            <AlertTriangle className="h-4 w-4 shrink-0" />
            <span>
              You have used <strong>{planDetails.percentage}%</strong> of your monthly log quota limit (
              {planDetails.usage.toLocaleString()} / {planDetails.limit.toLocaleString()}). Upgrade now to prevent API rejection.
            </span>
          </div>
          <button
            onClick={onUpgradeToPro}
            disabled={isSwitchingPlan}
            className="shrink-0 inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-medium transition-colors shadow-sm"
          >
            {isSwitchingPlan ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin inline" />
            ) : (
              <Zap className="h-3.5 w-3.5" />
            )}
            <span>Upgrade Plan</span>
          </button>
        </div>
      )}

      {planDetails.plan === "free" && planDetails.percentage >= 100 && (
        <div className="flex flex-col sm:flex-row gap-3 items-start sm:items-center justify-between mt-1 px-4 py-3 rounded-xl bg-rose-950/50 border border-rose-800/60 font-sans">
          <div className="flex items-start gap-3">
            <AlertCircle className="h-4 w-4 text-rose-400 mt-0.5 shrink-0" />
            <div>
              <p className="text-xs font-semibold text-rose-300">Monthly limit reached</p>
              <p className="text-xs text-rose-400/80 mt-0.5">
                You&apos;ve used all {planDetails.limit.toLocaleString()} free logs for this month. New telemetry submissions will be blocked until you upgrade or the month resets.
              </p>
            </div>
          </div>
          <a
            href="/api/checkout?plan=pro"
            id="upgrade-to-pro-banner-btn"
            className="shrink-0 inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-medium transition-colors shadow-sm"
          >
            <Zap className="h-3.5 w-3.5" />
            Upgrade to Pro
          </a>
        </div>
      )}
    </div>
  );
}
