import { NextResponse } from "next/server";
import { pingDatabase } from "@/lib/db";
import { checkDeploymentReadiness } from "@/lib/envCheck";

export async function GET() {
  const [dbStatus, readiness] = await Promise.all([
    pingDatabase(),
    Promise.resolve(checkDeploymentReadiness()),
  ]);

  const ok = dbStatus.ok && readiness.ready;
  return NextResponse.json(
    {
      status: ok ? "ok" : "degraded",
      timestamp: new Date().toISOString(),
      environment: readiness.environment,
      database: {
        ok: dbStatus.ok,
        mode: dbStatus.mode,
      },
      features: {
        geminiAi: readiness.checks.find((c) => c.key === "GEMINI_API_KEY")?.configured ?? false,
        webPush: (readiness.checks.find((c) => c.key === "ALERT_PUSH_SUBJECT")?.configured ?? false) &&
          (readiness.checks.find((c) => c.key === "ALERT_PUSH_SUBJECT")?.valid ?? false),
        cronProtected: readiness.checks.find((c) => c.key === "CRON_SECRET")?.configured ?? false,
      },
      warnings: readiness.warnings,
    },
    { status: ok ? 200 : 503, headers: { "Cache-Control": "no-store" } }
  );
}
