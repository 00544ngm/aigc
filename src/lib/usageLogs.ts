function envInt(name: string, fallback: number, min: number, max: number) {
  const parsed = parseInt(process.env[name] || '', 10);
  if (!Number.isFinite(parsed)) return fallback;
  return Math.min(max, Math.max(min, parsed));
}

export const USAGE_LOG_RETENTION_HOURS = envInt('USAGE_LOG_RETENTION_HOURS', 720, 24, 24 * 365);

export async function cleanupOldUsageLogs(supabaseAdmin: any) {
  const cutoff = new Date(Date.now() - USAGE_LOG_RETENTION_HOURS * 60 * 60 * 1000).toISOString();
  await supabaseAdmin.from('usage_logs').delete().lt('created_at', cutoff);
}

export function compactErrorList(errors: string[]) {
  return errors.filter(Boolean).slice(0, 5).map((item) => item.slice(0, 300));
}
