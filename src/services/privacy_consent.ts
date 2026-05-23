import type { AppContext } from "../services/store.ts";
import { badRequest } from "../lib/errors.ts";

export interface LegalConfig {
  tos_url: string;
  privacy_url: string;
  current_tos_version: string;
  current_privacy_version: string;
}

export async function loadLegalConfig(ctx: AppContext): Promise<LegalConfig> {
  const [tosUrl, privacyUrl, tosVersion, privacyVersion] = await Promise.all([
    ctx.store.getServerConfig("tos_url"),
    ctx.store.getServerConfig("privacy_url"),
    ctx.store.getServerConfig("current_tos_version"),
    ctx.store.getServerConfig("current_privacy_version"),
  ]);
  return {
    tos_url: String(tosUrl?.value ?? "https://pinball.example/tos"),
    privacy_url: String(privacyUrl?.value ?? "https://pinball.example/privacy"),
    current_tos_version: String(tosVersion?.value ?? "2026-05-01"),
    current_privacy_version: String(privacyVersion?.value ?? "2026-05-01"),
  };
}

export async function assertConsentVersionsCurrent(
  ctx: AppContext,
  tosVersion: string,
  privacyVersion: string,
): Promise<void> {
  const flag = await ctx.store.getFeatureFlag("privacy_consent_enforced");
  if (!flag?.enabled) {
    return;
  }
  const legal = await loadLegalConfig(ctx);
  if (tosVersion !== legal.current_tos_version) {
    throw badRequest(
      "tos_version_outdated",
      `Accept ToS version ${legal.current_tos_version}`,
      { required: legal.current_tos_version, provided: tosVersion },
    );
  }
  if (privacyVersion !== legal.current_privacy_version) {
    throw badRequest(
      "privacy_version_outdated",
      `Accept Privacy Policy version ${legal.current_privacy_version}`,
      { required: legal.current_privacy_version, provided: privacyVersion },
    );
  }
}
