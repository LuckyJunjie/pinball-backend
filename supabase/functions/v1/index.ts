import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { handleRequest } from "../../../src/app.ts";
import { SupabaseStore } from "../../../src/services/supabase_store.ts";
import { DEFAULT_APP_CONFIG } from "../../../src/services/store.ts";

const supabaseUrl = Deno.env.get("SUPABASE_URL") ?? "";
const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";

const store = new SupabaseStore(supabaseUrl, serviceRoleKey);
const ctx = {
  store,
  config: {
    ...DEFAULT_APP_CONFIG,
    environment: Deno.env.get("ENVIRONMENT") ?? "staging",
  },
};

Deno.serve((request) => handleRequest(ctx, request));
