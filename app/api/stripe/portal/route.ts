/**
 * DEPRECATED — Route moved to /api/billing/portal
 * This shim forwards all requests to the new canonical path so any existing
 * bookmarks / frontend references continue to work without a 404.
 */
import { NextRequest, NextResponse } from "next/server";

export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  const destination = new URL("/api/billing/portal", req.url);
  return NextResponse.rewrite(destination);
}
