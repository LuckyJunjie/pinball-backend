/**
 * Supabase-backed Store for production Edge Functions.
 * Falls back gracefully when env is missing (health returns degraded).
 */
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import type {
  AuthSession,
  AuthUser,
  ClientVersionPolicy,
  FeatureFlag,
  LeaderboardBoard,
  LeaderboardEntry,
  Profile,
  ScoreValidationRule,
  ServerConfigEntry,
} from "../lib/types.ts";
import { serviceUnavailable, unauthorized } from "../lib/errors.ts";
import type { AuthCredentials, AuthRegisterInput, Store } from "./store.ts";

export class SupabaseStore implements Store {
  private client: SupabaseClient | null;

  constructor(supabaseUrl: string, serviceRoleKey: string) {
    this.client = supabaseUrl && serviceRoleKey
      ? createClient(supabaseUrl, serviceRoleKey, { auth: { persistSession: false } })
      : null;
  }

  private requireClient(): SupabaseClient {
    if (!this.client) {
      throw serviceUnavailable("Database not configured");
    }
    return this.client;
  }

  async ping(): Promise<boolean> {
    if (!this.client) return false;
    const { error } = await this.client.from("feature_flags").select("key").limit(1);
    return !error;
  }

  async register(input: AuthRegisterInput): Promise<AuthSession> {
    const client = this.requireClient();
    const { data, error } = await client.auth.signUp({
      email: input.email,
      password: input.password,
      options: {
        data: {
          display_name: input.display_name,
          tos_version: input.tos_version,
          privacy_version: input.privacy_version,
        },
      },
    });
    if (error || !data.session || !data.user) {
      throw unauthorized(error?.message ?? "Registration failed");
    }
    await client.from("profiles").upsert({
      id: data.user.id,
      display_name: input.display_name,
      tos_version: input.tos_version,
      privacy_version: input.privacy_version,
    });
    return this.toSession(data.session, data.user.email ?? input.email);
  }

  async login(input: AuthCredentials): Promise<AuthSession> {
    const client = this.requireClient();
    const { data, error } = await client.auth.signInWithPassword(input);
    if (error || !data.session || !data.user) {
      throw unauthorized("Invalid email or password");
    }
    return this.toSession(data.session, data.user.email ?? input.email);
  }

  async refresh(refreshToken: string): Promise<AuthSession> {
    const client = this.requireClient();
    const { data, error } = await client.auth.refreshSession({ refresh_token: refreshToken });
    if (error || !data.session || !data.user) {
      throw unauthorized("Invalid refresh token");
    }
    return this.toSession(data.session, data.user.email ?? "");
  }

  async logout(accessToken: string): Promise<void> {
    const client = this.requireClient();
    await client.auth.admin.signOut(accessToken);
  }

  async getUserFromToken(accessToken: string): Promise<AuthUser | null> {
    const client = this.requireClient();
    const { data, error } = await client.auth.getUser(accessToken);
    if (error || !data.user) return null;
    return { id: data.user.id, email: data.user.email ?? "" };
  }

  async getProfile(userId: string): Promise<Profile | null> {
    const client = this.requireClient();
    const { data } = await client.from("profiles").select("*").eq("id", userId).maybeSingle();
    return data as Profile | null;
  }

  async listFeatureFlags(): Promise<FeatureFlag[]> {
    const client = this.requireClient();
    const { data } = await client.from("feature_flags").select("*");
    return (data ?? []) as FeatureFlag[];
  }

  async getFeatureFlag(key: string): Promise<FeatureFlag | null> {
    const client = this.requireClient();
    const { data } = await client.from("feature_flags").select("*").eq("key", key).maybeSingle();
    return data as FeatureFlag | null;
  }

  async listServerConfig(): Promise<ServerConfigEntry[]> {
    const client = this.requireClient();
    const { data } = await client.from("server_config").select("*");
    return (data ?? []) as ServerConfigEntry[];
  }

  async getServerConfig(key: string): Promise<ServerConfigEntry | null> {
    const client = this.requireClient();
    const { data } = await client.from("server_config").select("*").eq("key", key).maybeSingle();
    return data as ServerConfigEntry | null;
  }

  async getClientVersionPolicy(): Promise<ClientVersionPolicy> {
    const client = this.requireClient();
    const { data } = await client.from("client_version_policy").select("*").eq("id", 1).single();
    return data as ClientVersionPolicy;
  }

  async listScoreValidationRules(): Promise<ScoreValidationRule[]> {
    const client = this.requireClient();
    const { data } = await client.from("score_validation_rules").select("*");
    return (data ?? []) as ScoreValidationRule[];
  }

  async listBoards(): Promise<LeaderboardBoard[]> {
    const client = this.requireClient();
    const { data } = await client.from("leaderboard_boards").select("*");
    return (data ?? []) as LeaderboardBoard[];
  }

  async getBoard(boardId: string): Promise<LeaderboardBoard | null> {
    const client = this.requireClient();
    const { data } = await client.from("leaderboard_boards").select("*").eq("id", boardId)
      .maybeSingle();
    return data as LeaderboardBoard | null;
  }

  async listBoardEntries(
    boardId: string,
    limit: number,
    offset: number,
  ): Promise<{ entries: LeaderboardEntry[]; total: number }> {
    const client = this.requireClient();
    const { count } = await client.from("leaderboard_entries")
      .select("*", { count: "exact", head: true })
      .eq("board_id", boardId)
      .eq("validation_status", "accepted");
    const { data } = await client.from("leaderboard_entries")
      .select("*")
      .eq("board_id", boardId)
      .eq("validation_status", "accepted")
      .order("score", { ascending: false })
      .order("submitted_at", { ascending: true })
      .range(offset, offset + limit - 1);
    return { entries: (data ?? []) as LeaderboardEntry[], total: count ?? 0 };
  }

  async incrementRateLimit(bucketKey: string, limit: number, windowMs: number): Promise<number> {
    const client = this.requireClient();
    const { data } = await client.rpc("increment_rate_limit", {
      p_bucket_key: bucketKey,
      p_limit: limit,
      p_window_ms: windowMs,
    });
    return Number(data ?? 1);
  }

  private toSession(
    session: { access_token: string; refresh_token?: string; expires_in?: number; user: { id: string } },
    email: string,
  ): AuthSession {
    return {
      access_token: session.access_token,
      refresh_token: session.refresh_token ?? "",
      expires_in: session.expires_in ?? 3600,
      user: { id: session.user.id, email },
    };
  }
}
