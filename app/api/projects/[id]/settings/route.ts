import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@/utils/supabase/server";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { authorizeRole } from "@/lib/rbac";
import { apiErrorResponse, getRequestId } from "@/lib/logger";

export const dynamic = "force-dynamic";

// ---------------------------------------------------------------------------
// Allowed retention options (days). Enforced server-side to prevent arbitrary values.
// ---------------------------------------------------------------------------
const ALLOWED_RETENTION_DAYS = [7, 30, 60, 90, 365] as const;
type RetentionDays = (typeof ALLOWED_RETENTION_DAYS)[number];

// ---------------------------------------------------------------------------
// GET /api/projects/[id]/settings
// Returns current project settings visible to any authenticated project member.
// ---------------------------------------------------------------------------
export async function GET(
  _req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id: projectId } = await params;

  const supabase = createClient();
  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser();

  if (authError || !user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  // Any project member can read settings (viewer and above).
  const auth = await authorizeRole(projectId, "viewer");
  if (!auth.authorized) {
    return NextResponse.json(
      { error: auth.reason ?? "Forbidden" },
      { status: 403 }
    );
  }

  // Resolve user plan (profiles table as single source of truth)
  let userPlan = "free";
  try {
    const { data: profile } = await supabaseAdmin
      .from("profiles")
      .select("plan")
      .eq("id", user.id)
      .maybeSingle();

    if (profile?.plan) {
      userPlan = String(profile.plan).toLowerCase();
    }
  } catch (err) {
    console.warn("[project settings GET] plan check warning:", err);
  }

  let projectData = null;
  try {
    const { data, error } = await supabaseAdmin
      .from("projects")
      .select("id, name, retention_days, created_at")
      .eq("id", projectId)
      .maybeSingle();

    if (error) {
      console.error("[project settings GET] DB read error:", error.message);
      return NextResponse.json(
        { error: "Failed to load project settings" },
        { status: 500 }
      );
    }
    projectData = data;
  } catch (err) {
    console.error("[project settings GET] DB exception:", err);
    return NextResponse.json(
      { error: "Failed to load project settings" },
      { status: 500 }
    );
  }

  if (!projectData) {
    return NextResponse.json(
      { error: "Project not found" },
      { status: 404 }
    );
  }

  return NextResponse.json({
    project: projectData,
    userRole: auth.role ?? "owner",
    userPlan,
  });
}

// ---------------------------------------------------------------------------
// PATCH /api/projects/[id]/settings
// Updates mutable project settings. Restricted to admin / owner.
// Body: { retention_days?: 7 | 30 | 60 | 90 | 365 }
// ---------------------------------------------------------------------------
export async function PATCH(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id: projectId } = await params;

  const supabase = createClient();
  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser();

  if (authError || !user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  // Only admins and owners may mutate project settings.
  const auth = await authorizeRole(projectId, "admin");
  if (!auth.authorized) {
    return NextResponse.json(
      { error: auth.reason ?? "Forbidden. Only admins and owners can modify retention settings." },
      { status: 403 }
    );
  }

  // Resolve user plan (profiles table as single source of truth)
  let userPlan = "free";
  try {
    const { data: profile } = await supabaseAdmin
      .from("profiles")
      .select("plan")
      .eq("id", user.id)
      .maybeSingle();

    if (profile?.plan) {
      userPlan = String(profile.plan).toLowerCase();
    }
  } catch (err) {
    console.warn("[project settings PATCH] plan check warning:", err);
  }

  let body: Record<string, unknown>;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  // Build a safe, typed patch object — only handle fields we explicitly allow.
  const patch: Record<string, unknown> = {};

  // --- retention_days ---
  if ("retention_days" in body) {
    const rawDays = Number(body.retention_days);
    if (
      !Number.isInteger(rawDays) ||
      !(ALLOWED_RETENTION_DAYS as readonly number[]).includes(rawDays)
    ) {
      return NextResponse.json(
        {
          error: `retention_days must be one of: ${ALLOWED_RETENTION_DAYS.join(", ")}`,
        },
        { status: 422 }
      );
    }

    // Tier enforcement
    if (userPlan === "free" && rawDays > 7) {
      return NextResponse.json(
        {
          error: "Free tier is limited to 7-day data retention. Upgrade to Pro to unlock up to 30 days.",
        },
        { status: 403 }
      );
    }

    if (userPlan === "pro" && rawDays > 30) {
      return NextResponse.json(
        {
          error: "Pro plan is limited to 30-day data retention. Enterprise plan required for longer retention.",
        },
        { status: 403 }
      );
    }

    patch.retention_days = rawDays as RetentionDays;
  }

  if (Object.keys(patch).length === 0) {
    return NextResponse.json(
      { error: "No valid fields provided to update" },
      { status: 400 }
    );
  }

  patch.updated_at = new Date().toISOString();

  let updatedProject = null;
  try {
    const { data, error: updateError } = await supabaseAdmin
      .from("projects")
      .upsert({ id: projectId, ...patch })
      .select("id, name, retention_days, updated_at")
      .maybeSingle();

    if (updateError) {
      return apiErrorResponse({
        status: 500,
        code: "PROJECT_SETTINGS_UPDATE_FAILED",
        error: "Failed to update project settings",
        requestId: getRequestId(req),
        cause: updateError.message,
        logContext: { projectId },
      });
    }
    updatedProject = data;
  } catch (err: any) {
    return apiErrorResponse({
      status: 500,
      code: "PROJECT_SETTINGS_INTERNAL_ERROR",
      error: "Failed to update project settings",
      requestId: getRequestId(req),
      cause: err,
      logContext: { projectId },
    });
  }

  if (!updatedProject) {
    console.error("[project settings PATCH] DB upsert returned no project row", { projectId });
    return NextResponse.json(
      { error: "Project not found or could not be updated" },
      { status: 404 }
    );
  }

  return NextResponse.json({
    success: true,
    project: updatedProject,
    updatedBy: auth.userId,
    updaterRole: auth.role,
    userPlan,
  });
}
