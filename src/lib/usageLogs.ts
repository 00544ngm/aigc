export const USAGE_LOG_RETENTION_HOURS = 24;

export async function cleanupOldUsageLogs(supabaseAdmin: any) {
  const cutoff = new Date(Date.now() - USAGE_LOG_RETENTION_HOURS * 60 * 60 * 1000).toISOString();
  await supabaseAdmin.from('usage_logs').delete().lt('created_at', cutoff);
}

export function compactErrorList(errors: string[]) {
  return errors.filter(Boolean).slice(0, 5).map((item) => item.slice(0, 300));
}
