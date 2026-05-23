import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { handleRequest } from "../../../src/app.ts";
import { SupabaseStore } from "../../../src/services/supabase_store.ts";
import { DEFAULT_APP_CONFIG } from "../../../src/services/store.ts";

const supabaseUrl = Deno.env.get("SUPABASE_URL") ?? "";
const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";

const appConfig = {
  ...DEFAULT_APP_CONFIG,
  environment: Deno.env.get("ENVIRONMENT") ?? "staging",
  shareBaseUrl: Deno.env.get("SHARE_BASE_URL") ?? DEFAULT_APP_CONFIG.shareBaseUrl,
  passwordResetRedirectUrl: Deno.env.get("PASSWORD_RESET_REDIRECT_URL") ??
    DEFAULT_APP_CONFIG.passwordResetRedirectUrl,
};

const store = new SupabaseStore(supabaseUrl, serviceRoleKey, {
  replayBucket: appConfig.replayBucket,
  presignedUrlTtlSeconds: appConfig.presignedUrlTtlSeconds,
  shareBaseUrl: appConfig.shareBaseUrl,
  maxSaveRevisions: appConfig.maxSaveRevisions,
});
const ctx = { store, config: appConfig };

Deno.serve((request) => handleRequest(ctx, request));
