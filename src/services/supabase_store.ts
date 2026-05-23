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
import type {
  Replay,
  ReplayCompleteInput,
  ReplayCompleteResponse,
  ReplayDownloadResponse,
  ReplayInitInput,
  ReplayInitResponse,
} from "../lib/replay_types.ts";
import type { ScoreSubmitInput, ScoreSubmitResponse } from "../lib/score_types.ts";
import type { SaveGetResponse, SavePutInput, SavePutResponse } from "../lib/save_types.ts";
import type {
  GdprDeleteRequestResponse,
  GdprDeleteStatusResponse,
  GdprExportResponse,
} from "../lib/gdpr_types.ts";
import { GDPR_DELETE_SCHEDULED_MESSAGE, scheduledHardDeleteAt } from "../lib/gdpr_types.ts";
import type {
  AdminAuditLogEntry,
  AdminDashboardMetrics,
  AdminPlayerDetail,
  AdminPlayerSummary,
  AdminReplayDetailResponse,
  AdminUser,
} from "../lib/admin_types.ts";
import type { OpsReadinessResponse } from "../lib/ops_gate_types.ts";
import { DEFAULT_OPS_GATE_CHECKLIST, evaluateOpsReadiness, type OpsGateItem } from "../lib/ops_gate_types.ts";
import { etagForRevision, SaveRevisionConflictError } from "../lib/save_types.ts";
import { badRequest, conflict, notFound, serviceUnavailable, unauthorized } from "../lib/errors.ts";
import { sha256Hex } from "../lib/hash.ts";
import type { AuthCredentials, AuthRegisterInput, Store } from "./store.ts";
import type { AppConfig } from "./store.ts";

function getIsoWeek(date: Date): number {
  const utc = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));
  utc.setUTCDate(utc.getUTCDate() + 4 - (utc.getUTCDay() || 7));
  const yearStart = new Date(Date.UTC(utc.getUTCFullYear(), 0, 1));
  return Math.ceil((((utc.getTime() - yearStart.getTime()) / 86400000) + 1) / 7);
}

export class SupabaseStore implements Store {
  private client: SupabaseClient | null;
  private config: Pick<
    AppConfig,
    "replayBucket" | "presignedUrlTtlSeconds" | "shareBaseUrl" | "maxSaveRevisions"
  >;

  constructor(
    supabaseUrl: string,
    serviceRoleKey: string,
    config: Pick<
      AppConfig,
      "replayBucket" | "presignedUrlTtlSeconds" | "shareBaseUrl" | "maxSaveRevisions"
    > = {
      replayBucket: "replays",
      presignedUrlTtlSeconds: 900,
      shareBaseUrl: "https://pinball.example",
      maxSaveRevisions: 10,
    },
  ) {
    this.config = config;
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
    return this.toSession(data.session, data.user);
  }

  async login(input: AuthCredentials): Promise<AuthSession> {
    const client = this.requireClient();
    const { data, error } = await client.auth.signInWithPassword(input);
    if (error || !data.session || !data.user) {
      throw unauthorized("Invalid email or password");
    }
    return this.toSession(data.session, data.user);
  }

  async refresh(refreshToken: string): Promise<AuthSession> {
    const client = this.requireClient();
    const { data, error } = await client.auth.refreshSession({ refresh_token: refreshToken });
    if (error || !data.session || !data.user) {
      throw unauthorized("Invalid refresh token");
    }
    return this.toSession(data.session, data.user);
  }

  async logout(accessToken: string): Promise<void> {
    const client = this.requireClient();
    await client.auth.admin.signOut(accessToken);
  }

  async getUserFromToken(accessToken: string): Promise<AuthUser | null> {
    const client = this.requireClient();
    const { data, error } = await client.auth.getUser(accessToken);
    if (error || !data.user) return null;
    return {
      id: data.user.id,
      email: data.user.email ?? "",
      email_verified: SupabaseStore.isUserEmailVerified(data.user),
    };
  }

  async getProfile(userId: string): Promise<Profile | null> {
    const client = this.requireClient();
    const { data } = await client.from("profiles").select("*").eq("id", userId).maybeSingle();
    return data as Profile | null;
  }

  async isEmailVerified(userId: string): Promise<boolean> {
    const client = this.requireClient();
    const { data, error } = await client.auth.admin.getUserById(userId);
    if (error || !data.user) {
      return false;
    }
    return SupabaseStore.isUserEmailVerified(data.user);
  }

  async resendVerificationEmail(_userId: string, email: string): Promise<{ ok: true }> {
    const client = this.requireClient();
    const { error } = await client.auth.resend({ type: "signup", email });
    if (error) {
      throw badRequest("resend_failed", error.message);
    }
    return { ok: true };
  }

  async requestPasswordReset(email: string, redirectTo: string): Promise<{ ok: true }> {
    const client = this.requireClient();
    const { error } = await client.auth.resetPasswordForEmail(email, { redirectTo });
    if (error) {
      throw serviceUnavailable(error.message);
    }
    return { ok: true };
  }

  async confirmPasswordReset(
    accessToken: string,
    _refreshToken: string,
    newPassword: string,
  ): Promise<{ ok: true }> {
    const client = this.requireClient();
    const { data, error } = await client.auth.getUser(accessToken);
    if (error || !data.user) {
      throw new Error("invalid_recovery_token");
    }
    const { error: updateError } = await client.auth.admin.updateUserById(data.user.id, {
      password: newPassword,
    });
    if (updateError) {
      throw badRequest("password_update_failed", updateError.message);
    }
    return { ok: true };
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

  async resolveBoardId(boardIdOrAlias: string): Promise<string | null> {
    const client = this.requireClient();
    const { data: direct } = await client.from("leaderboard_boards").select("id").eq("id", boardIdOrAlias)
      .maybeSingle();
    if (direct) return direct.id as string;
    const { data: byAlias } = await client.from("leaderboard_boards").select("id").eq("alias", boardIdOrAlias)
      .maybeSingle();
    if (byAlias) return byAlias.id as string;
    if (boardIdOrAlias === "weekly_classic") {
      const current = await this.getServerConfig("current_weekly_board_id");
      const id = current ? String(current.value) : null;
      if (!id) return null;
      const { data } = await client.from("leaderboard_boards").select("id").eq("id", id).maybeSingle();
      return data ? id : null;
    }
    return null;
  }

  async getBoard(boardId: string): Promise<LeaderboardBoard | null> {
    const resolved = await this.resolveBoardId(boardId);
    if (!resolved) return null;
    const client = this.requireClient();
    const { data } = await client.from("leaderboard_boards").select("*").eq("id", resolved)
      .maybeSingle();
    return data as LeaderboardBoard | null;
  }

  async listBoardEntries(
    boardId: string,
    limit: number,
    offset: number,
  ): Promise<{ entries: LeaderboardEntry[]; total: number }> {
    const resolved = await this.resolveBoardId(boardId);
    if (!resolved) return { entries: [], total: 0 };
    const client = this.requireClient();
    const { count } = await client.from("leaderboard_entries")
      .select("*", { count: "exact", head: true })
      .eq("board_id", resolved)
      .eq("validation_status", "accepted");
    const { data } = await client.from("leaderboard_entries")
      .select("*")
      .eq("board_id", resolved)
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

  async countUserReplays(userId: string): Promise<number> {
    const client = this.requireClient();
    const { count } = await client.from("replays")
      .select("*", { count: "exact", head: true })
      .eq("user_id", userId);
    return count ?? 0;
  }

  async initReplay(userId: string, input: ReplayInitInput): Promise<ReplayInitResponse> {
    const client = this.requireClient();
    const replayId = crypto.randomUUID();
    const storageKey = `${userId}/${replayId}.json`;
    const expiresAt = new Date(Date.now() + this.config.presignedUrlTtlSeconds * 1000).toISOString();

    const { error: insertError } = await client.from("replays").insert({
      id: replayId,
      user_id: userId,
      run_id: input.run_id,
      storage_key: storageKey,
      size_bytes: input.size_bytes,
      map_id: input.map_id,
      engine_version: input.engine_version,
      content_version: input.content_version,
      validation_status: "pending",
      visibility: "private",
    });
    if (insertError) {
      throw serviceUnavailable(insertError.message);
    }

    const { data, error } = await client.storage.from(this.config.replayBucket)
      .createSignedUploadUrl(storageKey, { upsert: false });
    if (error || !data?.signedUrl) {
      await client.from("replays").delete().eq("id", replayId);
      throw serviceUnavailable(error?.message ?? "Failed to create upload URL");
    }

    return {
      replay_id: replayId,
      upload_url: data.signedUrl,
      required_headers: { "Content-Type": "application/json" },
      expires_at: expiresAt,
    };
  }

  async completeReplay(
    userId: string,
    replayId: string,
    input: ReplayCompleteInput,
  ): Promise<ReplayCompleteResponse> {
    const client = this.requireClient();
    const { data: replay, error } = await client.from("replays")
      .select("*")
      .eq("id", replayId)
      .eq("user_id", userId)
      .maybeSingle();
    if (error || !replay) {
      throw notFound(`Replay '${replayId}' not found`);
    }

    const storageKey = replay.storage_key as string;
    const { data: blob, error: downloadError } = await client.storage.from(this.config.replayBucket)
      .download(storageKey);
    if (downloadError || !blob) {
      throw badRequest("upload_missing", "Replay body was not uploaded");
    }

    const body = new Uint8Array(await blob.arrayBuffer());
    const hash = await sha256Hex(body);
    if (hash !== input.canonical_hash.toLowerCase()) {
      throw badRequest("hash_mismatch", "canonical_hash does not match uploaded replay");
    }

    const shareToken = crypto.randomUUID().replace(/-/g, "").slice(0, 16);
    const { error: updateError } = await client.from("replays").update({
      duration_ms: input.duration_ms,
      score_claim: input.score_claim,
      input_hash: input.input_hash,
      canonical_hash: input.canonical_hash.toLowerCase(),
      validation_status: "accepted",
      share_token: shareToken,
    }).eq("id", replayId);
    if (updateError) {
      throw serviceUnavailable(updateError.message);
    }

    return {
      replay_id: replayId,
      validation_status: "accepted",
      share_url: `${this.config.shareBaseUrl.replace(/\/$/, "")}/r/${replayId}`,
    };
  }

  async getReplay(userId: string | null, replayId: string): Promise<Replay | null> {
    const client = this.requireClient();
    const { data } = await client.from("replays").select("*").eq("id", replayId).maybeSingle();
    if (!data) return null;
    const replay = data as Replay;
    if (replay.visibility === "private" && replay.user_id !== userId) {
      return null;
    }
    return replay;
  }

  async getReplayDownload(
    userId: string | null,
    replayId: string,
  ): Promise<ReplayDownloadResponse | null> {
    const replay = await this.getReplay(userId, replayId);
    if (!replay || replay.validation_status !== "accepted") {
      return null;
    }
    const client = this.requireClient();
    const { data, error } = await client.storage.from(this.config.replayBucket)
      .createSignedUrl(replay.storage_key, this.config.presignedUrlTtlSeconds);
    if (error || !data?.signedUrl) {
      return null;
    }
    return {
      download_url: data.signedUrl,
      expires_at: new Date(Date.now() + this.config.presignedUrlTtlSeconds * 1000).toISOString(),
    };
  }

  async deleteReplay(userId: string, replayId: string): Promise<boolean> {
    const client = this.requireClient();
    const { data: replay } = await client.from("replays")
      .select("storage_key")
      .eq("id", replayId)
      .eq("user_id", userId)
      .maybeSingle();
    if (!replay) return false;

    await client.storage.from(this.config.replayBucket).remove([replay.storage_key as string]);
    const { error } = await client.from("replays").delete().eq("id", replayId);
    return !error;
  }

  async getScoreValidationRule(mapId: string, mode: string): Promise<ScoreValidationRule | null> {
    const client = this.requireClient();
    const { data } = await client.from("score_validation_rules")
      .select("*")
      .eq("map_id", mapId)
      .eq("mode", mode)
      .maybeSingle();
    return data as ScoreValidationRule | null;
  }

  async findLeaderboardEntry(
    userId: string,
    boardId: string,
    runId: string,
  ): Promise<LeaderboardEntry | null> {
    const client = this.requireClient();
    const { data } = await client.from("leaderboard_entries")
      .select("*")
      .eq("user_id", userId)
      .eq("board_id", boardId)
      .eq("run_id", runId)
      .maybeSingle();
    return data as LeaderboardEntry | null;
  }

  async submitLeaderboardScore(
    userId: string,
    boardId: string,
    replayRequired: boolean,
    input: ScoreSubmitInput,
  ): Promise<ScoreSubmitResponse> {
    const client = this.requireClient();
    const entryId = crypto.randomUUID();
    const { error } = await client.from("leaderboard_entries").insert({
      id: entryId,
      board_id: boardId,
      user_id: userId,
      run_id: input.run_id,
      initials: input.initials,
      score: input.score,
      character_key: input.character_key,
      map_id: input.map_id,
      replay_id: input.replay_id,
      replay_required: replayRequired,
      score_hash: input.score_hash,
      client_build: input.client_build ?? null,
      validation_status: "accepted",
    });
    if (error) {
      if (error.code === "23505") {
        throw conflict("duplicate_run_id", "A score for this run_id was already submitted");
      }
      throw serviceUnavailable(error.message);
    }

    const { data: accepted } = await client.from("leaderboard_entries")
      .select("id, score, submitted_at")
      .eq("board_id", boardId)
      .eq("validation_status", "accepted")
      .order("score", { ascending: false })
      .order("submitted_at", { ascending: true });
    const rows = accepted ?? [];
    const rank = rows.findIndex((row) => row.id === entryId) + 1;

    return {
      entry_id: entryId,
      rank: rank > 0 ? rank : null,
      validation_status: "accepted",
    };
  }

  async getPlayerSave(userId: string): Promise<SaveGetResponse> {
    const client = this.requireClient();
    const { data } = await client.from("player_saves").select("*").eq("user_id", userId).maybeSingle();
    if (!data) {
      return { save_data: {}, revision: 0, etag: etagForRevision(0) };
    }
    return {
      save_data: data.save_data as Record<string, unknown>,
      revision: Number(data.revision),
      etag: data.etag as string,
    };
  }

  async putPlayerSave(
    userId: string,
    expectedRevision: number,
    input: SavePutInput,
  ): Promise<SavePutResponse> {
    const current = await this.getPlayerSave(userId);
    if (expectedRevision !== current.revision) {
      throw new SaveRevisionConflictError(current);
    }

    const nextRevision = current.revision + 1;
    const etag = etagForRevision(nextRevision);
    const client = this.requireClient();

    const { error } = await client.from("player_saves").upsert({
      user_id: userId,
      schema_version: input.schema_version,
      save_data: input.save_data,
      revision: nextRevision,
      etag,
      device_id: input.device_id ?? null,
      updated_at: new Date().toISOString(),
    });
    if (error) {
      throw serviceUnavailable(error.message);
    }

    await client.from("save_revisions").insert({
      user_id: userId,
      revision: nextRevision,
      save_data: input.save_data,
    });

    const { data: oldRevisions } = await client.from("save_revisions")
      .select("id")
      .eq("user_id", userId)
      .order("created_at", { ascending: false })
      .range(this.config.maxSaveRevisions, 999);
    if (oldRevisions && oldRevisions.length > 0) {
      await client.from("save_revisions").delete().in(
        "id",
        oldRevisions.map((row) => row.id as string),
      );
    }

    return { revision: nextRevision, etag };
  }

  async exportUserData(userId: string): Promise<GdprExportResponse> {
    const client = this.requireClient();
    const { data: authUser, error: authError } = await client.auth.admin.getUserById(userId);
    if (authError || !authUser.user) {
      throw notFound("User not found");
    }

    const profile = await this.getProfile(userId);
    const save = await this.getPlayerSave(userId);

    const { data: entries } = await client.from("leaderboard_entries")
      .select("*")
      .eq("user_id", userId)
      .order("submitted_at", { ascending: false });
    const { data: replayRows } = await client.from("replays")
      .select("*")
      .eq("user_id", userId)
      .order("created_at", { ascending: false });

    const replays = (replayRows ?? []).map((row) => {
      const replay = row as Replay;
      const { storage_key: _storageKey, ...meta } = replay;
      return meta;
    });

    return {
      exported_at: new Date().toISOString(),
      user: {
        id: authUser.user.id,
        email: authUser.user.email ?? "",
        email_verified: SupabaseStore.isUserEmailVerified(authUser.user),
      },
      profile,
      save,
      leaderboard_entries: (entries ?? []) as LeaderboardEntry[],
      replays,
    };
  }

  async requestAccountDeletion(userId: string, reason?: string): Promise<GdprDeleteRequestResponse> {
    const existing = await this.getAccountDeletionStatus(userId);
    if (existing?.status === "pending_soft") {
      return {
        ok: true,
        status: "pending_soft",
        requested_at: existing.requested_at,
        scheduled_hard_delete_at: existing.scheduled_hard_delete_at!,
        message: GDPR_DELETE_SCHEDULED_MESSAGE,
      };
    }

    const client = this.requireClient();
    const requested_at = new Date().toISOString();
    const scheduled_hard_delete_at = scheduledHardDeleteAt();
    const { error } = await client.from("gdpr_delete_requests").insert({
      user_id: userId,
      status: "pending_soft",
      reason: reason ?? null,
      requested_at,
      scheduled_hard_delete_at,
    });
    if (error) {
      throw serviceUnavailable(error.message);
    }

    return {
      ok: true,
      status: "pending_soft",
      requested_at,
      scheduled_hard_delete_at,
      message: GDPR_DELETE_SCHEDULED_MESSAGE,
    };
  }

  async cancelAccountDeletion(userId: string): Promise<boolean> {
    const client = this.requireClient();
    const { data } = await client.from("gdpr_delete_requests")
      .update({
        status: "cancelled",
        cancelled_at: new Date().toISOString(),
      })
      .eq("user_id", userId)
      .eq("status", "pending_soft")
      .select("id")
      .maybeSingle();
    return Boolean(data);
  }

  async getAccountDeletionStatus(userId: string): Promise<GdprDeleteStatusResponse | null> {
    const client = this.requireClient();
    const { data } = await client.from("gdpr_delete_requests")
      .select("status, requested_at, scheduled_hard_delete_at, cancelled_at, completed_at")
      .eq("user_id", userId)
      .order("requested_at", { ascending: false })
      .limit(1)
      .maybeSingle();
    return data as GdprDeleteStatusResponse | null;
  }

  async processDueAccountDeletions(now = new Date()): Promise<number> {
    const client = this.requireClient();
    const { data: due } = await client.from("gdpr_delete_requests")
      .select("user_id")
      .eq("status", "pending_soft")
      .lte("scheduled_hard_delete_at", now.toISOString());
    if (!due?.length) {
      return 0;
    }

    let processed = 0;
    for (const row of due) {
      await this.hardDeleteUser(row.user_id as string);
      processed++;
    }
    return processed;
  }

  async isAccountPendingDeletion(userId: string): Promise<boolean> {
    const status = await this.getAccountDeletionStatus(userId);
    return status?.status === "pending_soft";
  }

  async logPrivacyEvent(
    userId: string,
    action: string,
    details?: Record<string, unknown>,
  ): Promise<void> {
    const client = this.requireClient();
    await client.from("admin_audit_log").insert({
      admin_id: null,
      action,
      target_type: "player",
      target_id: userId,
      before_value: null,
      after_value: details ?? null,
      reason: null,
    });
  }

  async rotateWeeklyBoard(
    admin: AdminUser,
    reason: string,
  ): Promise<{ board_id: string; previous_board_id: string | null }> {
    const client = this.requireClient();
    const now = new Date();
    const weekId = `weekly_${now.getUTCFullYear()}_w${String(getIsoWeek(now)).padStart(2, "0")}`;
    const previousEntry = await this.getServerConfig("current_weekly_board_id");
    const previousBoardId = previousEntry ? String(previousEntry.value) : null;
    if (previousBoardId) {
      await client.from("leaderboard_boards").update({ closes_at: now.toISOString() }).eq(
        "id",
        previousBoardId,
      );
    }
    await client.from("leaderboard_boards").upsert({
      id: weekId,
      alias: null,
      name: `Weekly Classic ${weekId}`,
      map_id: "classic_default",
      mode: "classic",
      replay_required: true,
      opens_at: now.toISOString(),
      closes_at: null,
    });
    await client.from("server_config").upsert({
      key: "current_weekly_board_id",
      value: weekId,
      updated_at: now.toISOString(),
    });
    await this.appendAdminAuditLog(
      admin,
      "weekly_board.created",
      "board",
      weekId,
      { previous_board_id: previousBoardId },
      { board_id: weekId },
      reason,
    );
    return { board_id: weekId, previous_board_id: previousBoardId };
  }

  private async hardDeleteUser(userId: string): Promise<void> {
    const client = this.requireClient();
    const { data: replays } = await client.from("replays")
      .select("storage_key")
      .eq("user_id", userId);
    if (replays?.length) {
      await client.storage.from(this.config.replayBucket).remove(
        replays.map((replay) => replay.storage_key as string),
      );
    }

    const { error } = await client.auth.admin.deleteUser(userId);
    if (error) {
      throw serviceUnavailable(error.message);
    }
  }

  async getAdminUser(authUserId: string): Promise<AdminUser | null> {
    const client = this.requireClient();
    const { data } = await client.from("admin_users")
      .select("*")
      .eq("auth_user_id", authUserId)
      .maybeSingle();
    return data as AdminUser | null;
  }

  async getAdminDashboardMetrics(): Promise<AdminDashboardMetrics> {
    const client = this.requireClient();
    const [profiles, entries, replays, gdpr, reports] = await Promise.all([
      client.from("profiles").select("id", { count: "exact", head: true }),
      client.from("leaderboard_entries").select("id", { count: "exact", head: true }),
      client.from("replays").select("id", { count: "exact", head: true }),
      client.from("gdpr_delete_requests").select("id", { count: "exact", head: true }).eq("status", "pending_soft"),
      client.from("abuse_reports").select("id", { count: "exact", head: true }).eq("status", "open"),
    ]);
    return {
      total_users: profiles.count ?? 0,
      total_leaderboard_entries: entries.count ?? 0,
      total_replays: replays.count ?? 0,
      pending_gdpr_deletions: gdpr.count ?? 0,
      open_abuse_reports: reports.count ?? 0,
    };
  }

  async searchAdminPlayers(
    query: string,
    limit: number,
    offset: number,
  ): Promise<{ players: AdminPlayerSummary[]; total: number }> {
    const client = this.requireClient();
    let request = client.from("profiles").select("*", { count: "exact" });
    if (query) {
      request = request.or(`display_name.ilike.%${query}%,id.eq.${query}`);
    }
    const { data, count } = await request
      .order("created_at", { ascending: false })
      .range(offset, offset + limit - 1);
    const players: AdminPlayerSummary[] = [];
    for (const row of data ?? []) {
      const profile = row as Profile;
      const { data: authData } = await client.auth.admin.getUserById(profile.id);
      players.push({
        user_id: profile.id,
        email: authData.user?.email ?? "",
        display_name: profile.display_name,
        created_at: profile.created_at,
        email_verified: authData.user
          ? SupabaseStore.isUserEmailVerified(authData.user)
          : false,
      });
    }
    return { players, total: count ?? players.length };
  }

  async getAdminPlayerDetail(userId: string): Promise<AdminPlayerDetail | null> {
    const profile = await this.getProfile(userId);
    if (!profile) return null;
    const client = this.requireClient();
    const { data: authData } = await client.auth.admin.getUserById(userId);
    if (!authData.user) return null;
    const save = await this.getPlayerSave(userId);
    const { data: entries } = await client.from("leaderboard_entries")
      .select("*")
      .eq("user_id", userId)
      .order("submitted_at", { ascending: false })
      .limit(10);
    const { count: replayCount } = await client.from("replays")
      .select("id", { count: "exact", head: true })
      .eq("user_id", userId);
    const gdpr_status = await this.getAccountDeletionStatus(userId);
    return {
      user: {
        user_id: userId,
        email: authData.user.email ?? "",
        display_name: profile.display_name,
        created_at: profile.created_at,
        email_verified: SupabaseStore.isUserEmailVerified(authData.user),
      },
      profile,
      save,
      recent_entries: (entries ?? []) as LeaderboardEntry[],
      replay_count: replayCount ?? 0,
      gdpr_status,
    };
  }

  async listAdminBoardEntries(
    boardId: string,
    validationStatus: string | undefined,
    limit: number,
    offset: number,
  ): Promise<{ entries: LeaderboardEntry[]; total: number } | null> {
    const board = await this.getBoard(boardId);
    if (!board) return null;
    const client = this.requireClient();
    let request = client.from("leaderboard_entries").select("*", { count: "exact" }).eq("board_id", boardId);
    if (validationStatus) {
      request = request.eq("validation_status", validationStatus);
    }
    const { data, count } = await request
      .order("score", { ascending: false })
      .order("submitted_at", { ascending: true })
      .range(offset, offset + limit - 1);
    return { entries: (data ?? []) as LeaderboardEntry[], total: count ?? 0 };
  }

  async getAdminReplayDetail(replayId: string): Promise<AdminReplayDetailResponse | null> {
    const client = this.requireClient();
    const { data } = await client.from("replays").select("*").eq("id", replayId).maybeSingle();
    if (!data) return null;
    const replay = data as Replay;
    const { storage_key: _storageKey, ...meta } = replay;
    return {
      replay: meta,
      download_available: replay.validation_status === "accepted",
    };
  }

  async listAdminAuditLog(
    limit: number,
    offset: number,
  ): Promise<{ entries: AdminAuditLogEntry[]; total: number }> {
    const client = this.requireClient();
    const { data, count } = await client.from("admin_audit_log")
      .select("*", { count: "exact" })
      .order("created_at", { ascending: false })
      .range(offset, offset + limit - 1);
    return {
      entries: (data ?? []) as AdminAuditLogEntry[],
      total: count ?? 0,
    };
  }

  private async appendAdminAuditLog(
    admin: AdminUser,
    action: string,
    targetType: string,
    targetId: string,
    beforeValue: Record<string, unknown> | null,
    afterValue: Record<string, unknown> | null,
    reason: string,
  ): Promise<void> {
    const client = this.requireClient();
    await client.from("admin_audit_log").insert({
      admin_id: admin.id,
      action,
      target_type: targetType,
      target_id: targetId,
      before_value: beforeValue,
      after_value: afterValue,
      reason,
    });
  }

  async isPlayerBanned(userId: string): Promise<boolean> {
    const profile = await this.getProfile(userId);
    return profile?.is_banned ?? false;
  }

  async adminBanPlayer(
    admin: AdminUser,
    userId: string,
    banned: boolean,
    reason: string,
  ): Promise<{ ok: true; banned: boolean }> {
    const profile = await this.getProfile(userId);
    if (!profile) throw notFound("Player not found");
    const client = this.requireClient();
    const before = {
      is_banned: profile.is_banned ?? false,
      ban_reason: profile.ban_reason ?? null,
    };
    const { error } = await client.from("profiles").update({
      is_banned: banned,
      ban_reason: banned ? reason : null,
      banned_at: banned ? new Date().toISOString() : null,
      updated_at: new Date().toISOString(),
    }).eq("id", userId);
    if (error) throw serviceUnavailable(error.message);
    await this.appendAdminAuditLog(
      admin,
      banned ? "player.banned" : "player.unbanned",
      "player",
      userId,
      before,
      { is_banned: banned, ban_reason: banned ? reason : null },
      reason,
    );
    return { ok: true, banned };
  }

  async adminApproveEntry(admin: AdminUser, entryId: string, reason: string): Promise<boolean> {
    const client = this.requireClient();
    const { data: entry } = await client.from("leaderboard_entries")
      .select("validation_status")
      .eq("id", entryId)
      .maybeSingle();
    if (!entry) return false;
    await client.from("leaderboard_entries").update({ validation_status: "accepted" }).eq("id", entryId);
    await this.appendAdminAuditLog(
      admin,
      "score.approved",
      "leaderboard_entry",
      entryId,
      { validation_status: entry.validation_status },
      { validation_status: "accepted" },
      reason,
    );
    return true;
  }

  async adminRemoveEntry(admin: AdminUser, entryId: string, reason: string): Promise<boolean> {
    const client = this.requireClient();
    const { data: entry } = await client.from("leaderboard_entries")
      .select("validation_status")
      .eq("id", entryId)
      .maybeSingle();
    if (!entry) return false;
    await client.from("leaderboard_entries").update({ validation_status: "rejected" }).eq("id", entryId);
    await this.appendAdminAuditLog(
      admin,
      "score.removed",
      "leaderboard_entry",
      entryId,
      { validation_status: entry.validation_status },
      { validation_status: "rejected" },
      reason,
    );
    return true;
  }

  async adminInvalidateReplay(admin: AdminUser, replayId: string, reason: string): Promise<boolean> {
    const client = this.requireClient();
    const { data: replay } = await client.from("replays")
      .select("validation_status")
      .eq("id", replayId)
      .maybeSingle();
    if (!replay) return false;
    await client.from("replays").update({ validation_status: "rejected" }).eq("id", replayId);
    await this.appendAdminAuditLog(
      admin,
      "replay.invalidated",
      "replay",
      replayId,
      { validation_status: replay.validation_status },
      { validation_status: "rejected" },
      reason,
    );
    return true;
  }

  async adminRestoreSave(
    admin: AdminUser,
    userId: string,
    revisionId: string,
    reason: string,
  ): Promise<SavePutResponse | null> {
    const client = this.requireClient();
    const { data: revision } = await client.from("save_revisions")
      .select("*")
      .eq("id", revisionId)
      .eq("user_id", userId)
      .maybeSingle();
    if (!revision) return null;
    const current = await this.getPlayerSave(userId);
    const result = await this.putPlayerSave(userId, current.revision, {
      schema_version: 1,
      save_data: revision.save_data as Record<string, unknown>,
    });
    await this.appendAdminAuditLog(
      admin,
      "save.restored",
      "save",
      userId,
      { revision: current.revision },
      { revision: result.revision, restored_from: revisionId },
      reason,
    );
    return result;
  }

  async adminUpdateFeatureFlag(
    admin: AdminUser,
    key: string,
    enabled: boolean,
    reason: string,
  ): Promise<FeatureFlag> {
    const existing = await this.getFeatureFlag(key);
    if (!existing) throw notFound("Feature flag not found");
    const client = this.requireClient();
    const { error } = await client.from("feature_flags").update({
      enabled,
      updated_at: new Date().toISOString(),
    }).eq("key", key);
    if (error) throw serviceUnavailable(error.message);
    await this.appendAdminAuditLog(
      admin,
      "feature_flag.changed",
      "config",
      key,
      { enabled: existing.enabled },
      { enabled },
      reason,
    );
    return { ...existing, enabled, updated_at: new Date().toISOString() };
  }

  async adminUpdateServerConfig(
    admin: AdminUser,
    key: string,
    value: unknown,
    reason: string,
  ): Promise<ServerConfigEntry | null> {
    const existing = await this.getServerConfig(key);
    if (!existing) return null;
    const client = this.requireClient();
    const { error } = await client.from("server_config").update({
      value,
      updated_at: new Date().toISOString(),
    }).eq("key", key);
    if (error) throw serviceUnavailable(error.message);
    await this.appendAdminAuditLog(
      admin,
      "config.changed",
      "config",
      key,
      { value: existing.value },
      { value },
      reason,
    );
    return { ...existing, value, updated_at: new Date().toISOString() };
  }

  private async loadOpsGateChecklist(): Promise<OpsGateItem[]> {
    const entry = await this.getServerConfig("ops_gate_checklist");
    if (!entry) {
      return structuredClone(DEFAULT_OPS_GATE_CHECKLIST);
    }
    return structuredClone(entry.value as OpsGateItem[]);
  }

  private async saveOpsGateChecklist(checklist: OpsGateItem[]): Promise<OpsReadinessResponse> {
    const client = this.requireClient();
    await client.from("server_config").upsert({
      key: "ops_gate_checklist",
      value: checklist,
      updated_at: new Date().toISOString(),
    });
    return evaluateOpsReadiness(checklist);
  }

  async getOpsReadiness(): Promise<OpsReadinessResponse> {
    return evaluateOpsReadiness(await this.loadOpsGateChecklist());
  }

  async completeOpsGateItem(
    admin: AdminUser,
    itemId: string,
    reason: string,
    notes: string | null,
  ): Promise<OpsReadinessResponse | null> {
    const checklist = await this.loadOpsGateChecklist();
    const item = checklist.find((row) => row.id === itemId);
    if (!item) return null;
    item.completed = true;
    item.completed_at = new Date().toISOString();
    item.completed_by = admin.auth_user_id;
    item.notes = notes;
    await this.appendAdminAuditLog(
      admin,
      "ops_gate.completed",
      "ops_gate",
      itemId,
      { completed: false },
      { completed: true, notes },
      reason,
    );
    return this.saveOpsGateChecklist(checklist);
  }

  async resetOpsGateItem(
    admin: AdminUser,
    itemId: string,
    reason: string,
  ): Promise<OpsReadinessResponse | null> {
    const checklist = await this.loadOpsGateChecklist();
    const item = checklist.find((row) => row.id === itemId);
    if (!item) return null;
    await this.appendAdminAuditLog(
      admin,
      "ops_gate.reset",
      "ops_gate",
      itemId,
      { completed: item.completed },
      { completed: false },
      reason,
    );
    item.completed = false;
    item.completed_at = null;
    item.completed_by = null;
    item.notes = null;
    return this.saveOpsGateChecklist(checklist);
  }

  private toSession(
    session: {
      access_token: string;
      refresh_token?: string;
      expires_in?: number;
      user: { id: string; email?: string | null; email_confirmed_at?: string | null };
    },
    user: { id: string; email?: string | null; email_confirmed_at?: string | null },
  ): AuthSession {
    return {
      access_token: session.access_token,
      refresh_token: session.refresh_token ?? "",
      expires_in: session.expires_in ?? 3600,
      user: {
        id: user.id,
        email: user.email ?? "",
        email_verified: SupabaseStore.isUserEmailVerified(user),
      },
    };
  }

  private static isUserEmailVerified(user: { email_confirmed_at?: string | null }): boolean {
    return Boolean(user.email_confirmed_at);
  }
}
