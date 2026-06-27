import { createServerClient } from './serverClient';

export function getSupabaseAdmin() {
  return createServerClient();
}
