import { createClient } from "@supabase/supabase-js";
import { isLocalMode } from "../local-mode";
import { createLocalClient } from "./local-store";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
let client: ReturnType<typeof createClient<any>> | null = null;

export function createServiceClient() {
  // In local mode there is no service role to escalate to, because there
  // is no one else's data to reach: the store holds this machine only.
  if (isLocalMode()) return createLocalClient() as never;
  if (client) return client;

  const url = process.env.NEXT_PUBLIC_SUPABASE_URL!;
  const key = process.env.SUPABASE_SERVICE_KEY!;

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  client = createClient<any>(url, key, {
    auth: { autoRefreshToken: false, persistSession: false },
  });
  return client;
}
