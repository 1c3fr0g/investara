import { buildActionHubSnapshot, extractKompasSignalsToRecord } from "./actionHub";
import { deliverAlertPush } from "./alertPush";
import { applyAlertSnapshot, evaluateKompasSignals, hasMonitoredAlerts, recordKompasSignals, toWibIsoDate } from "./db";
import { evaluateMacroRegime } from "./macroRegime";
import { getUniverse } from "./market";

export async function runAlertCycle() {
  try {
    const hasAlerts = await hasMonitoredAlerts();
    const snapshot = await getUniverse();
    if (hasAlerts) {
      await applyAlertSnapshot(snapshot.items, snapshot.updatedAt);
    }
    if (snapshot.items.length > 0) {
      try {
        const now = Date.now();
        const hub = buildActionHubSnapshot({
          items: snapshot.items,
          ihsg: { harga: null, perubahan: null, perubahan_pct: null, waktu: null },
          macro: evaluateMacroRegime([]),
          newsPicks: [],
          updatedAt: snapshot.updatedAt,
        });
        await recordKompasSignals(toWibIsoDate(snapshot.updatedAt || now), extractKompasSignalsToRecord(hub), now);
        const priceMap = new Map<string, number>();
        for (const item of snapshot.items) {
          if (item.harga != null && Number.isFinite(item.harga) && item.harga > 0) {
            priceMap.set(item.kode, item.harga);
          }
        }
        await evaluateKompasSignals(priceMap, now);
      } catch {
        // Non-blocking track record telemetry
      }
    }
  } finally {
    await deliverAlertPush();
  }
}

const monitor = globalThis as typeof globalThis & { investaraAlertTimer?: ReturnType<typeof setTimeout> };

export function startAlertMonitor() {
  if (monitor.investaraAlertTimer || process.env.ALERT_MONITOR_ENABLED === "0") return;
  const schedule = (wait: number) => {
    monitor.investaraAlertTimer = setTimeout(async () => {
      try {
        await runAlertCycle();
      } catch {
        console.warn("Pemindaian atau pengiriman alert Investara gagal.");
      } finally {
        schedule(60_000);
      }
    }, wait);
    monitor.investaraAlertTimer.unref();
  };
  schedule(3_000);
}
