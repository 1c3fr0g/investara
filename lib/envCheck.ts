export type EnvCheckItem = {
  key: string;
  required: boolean;
  configured: boolean;
  valid: boolean;
  note: string;
};

export type DeploymentReadiness = {
  ready: boolean;
  environment: "vercel" | "local";
  checks: EnvCheckItem[];
  warnings: string[];
};

/**
 * Validates deployment environment configuration without exposing any secret values.
 */
export function checkDeploymentReadiness(env: Record<string, string | undefined> = process.env): DeploymentReadiness {
  const isHosted = env.VERCEL === "1" || env.NODE_ENV === "production";
  const authSecret = (env.AUTH_SECRET ?? env.NEXTAUTH_SECRET ?? "").trim();
  const tursoUrl = (env.TURSO_DATABASE_URL ?? "").trim();
  const tursoToken = (env.TURSO_AUTH_TOKEN ?? "").trim();
  const geminiKey = (env.GEMINI_API_KEY ?? "").trim();
  const pushSubject = (env.ALERT_PUSH_SUBJECT ?? "").trim();
  const cronSecret = (env.CRON_SECRET ?? env.ALERT_CRON_SECRET ?? "").trim();

  const tursoConfigured = Boolean(tursoUrl || tursoToken);
  const tursoValid = !tursoConfigured
    ? !isHosted
    : Boolean(tursoUrl && tursoToken && /^(libsql|https):\/\//.test(tursoUrl));

  const pushValid = !pushSubject || /^(mailto:[^\s@]+@[^\s@]+\.[^\s@]+|https:\/\/[^\s]+)$/i.test(pushSubject);

  const checks: EnvCheckItem[] = [
    {
      key: "AUTH_SECRET",
      required: isHosted,
      configured: authSecret.length > 0,
      valid: isHosted ? authSecret.length >= 16 : true,
      note: authSecret.length >= 16 ? "OK" : isHosted ? "Wajib minimal 16 karakter untuk sesi NextAuth" : "Opsional di lokal",
    },
    {
      key: "DATABASE (TURSO / SQLITE)",
      required: isHosted,
      configured: tursoConfigured || !isHosted,
      valid: tursoValid,
      note: tursoConfigured
        ? tursoValid
          ? "Turso LibSQL terkonfigurasi"
          : "Pastikan TURSO_DATABASE_URL (libsql:// atau https://) & TURSO_AUTH_TOKEN lengkap"
        : isHosted
        ? "Set TURSO_DATABASE_URL dan TURSO_AUTH_TOKEN untuk produksi"
        : "Menggunakan SQLite lokal (data/app.db)",
    },
    {
      key: "GEMINI_API_KEY",
      required: false,
      configured: geminiKey.length > 0,
      valid: true,
      note: geminiKey ? "Gemini AI aktif" : "Menggunakan mesin analisis lokal (fallback)",
    },
    {
      key: "ALERT_PUSH_SUBJECT",
      required: false,
      configured: pushSubject.length > 0,
      valid: pushValid,
      note: !pushSubject
        ? "Web Push belum diaktifkan (opsional)"
        : pushValid
        ? "Web Push VAPID subject valid"
        : "Format harus mailto:email@domain.com atau https://domain.com",
    },
    {
      key: "CRON_SECRET",
      required: false,
      configured: cronSecret.length > 0,
      valid: true,
      note: cronSecret ? "Endpoint pemindaian alert terjadwal terlindungi" : "Opsional jika cron alert eksternal tidak dipakai",
    },
  ];

  const warnings = checks
    .filter((c) => !c.valid || (c.required && !c.configured))
    .map((c) => `${c.key}: ${c.note}`);

  return {
    ready: checks.every((c) => c.valid && (!c.required || c.configured)),
    environment: env.VERCEL === "1" ? "vercel" : "local",
    checks,
    warnings,
  };
}
