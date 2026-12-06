import { NextRequest, NextResponse } from "next/server";
import { getIngestionCorsHeaders, ingestSingleEvent } from "@/lib/ingestion-core";

export const dynamic = "force-dynamic";

export async function OPTIONS() {
  return NextResponse.json({}, { headers: getIngestionCorsHeaders() });
}

export async function POST(req: NextRequest) {
  return ingestSingleEvent(req, {
    includeUserId: false,
    preCheckBudget: false,
    inferProviderFromModel: false,
    logPrefix: "telemetry-ingest",
  });
}
