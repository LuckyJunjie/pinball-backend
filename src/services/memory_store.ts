// deno-lint-ignore-file require-await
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
import { etagForRevision, SaveRevisionConflictError, type PlayerSaveRecord } from "../lib/save_types.ts";
import type {
  GdprDeleteRequestResponse,
  GdprDeleteStatusResponse,
  GdprExportResponse,
  GdprDeleteStatus,
} from "../lib/gdpr_types.ts";
import { GDPR_DELETE_SCHEDULED_MESSAGE, scheduledHardDeleteAt } from "../lib/gdpr_types.ts";
import type {
  AdminAuditLogEntry,
  AdminDashboardMetrics,
  AdminPlayerDetail,
  AdminPlayerSummary,
  AdminReplayDetailResponse,
  AdminRole,
  AdminUser,
} from "../lib/admin_types.ts";
import {
  DEFAULT_OPS_GATE_CHECKLIST,
  evaluateOpsReadiness,
  type OpsGateItem,
  type OpsReadinessResponse,
} from "../lib/ops_gate_types.ts";
import { badRequest, conflict, forbidden, notFound, tooManyRequests, unauthorized } from "../lib/errors.ts";
import { sha256Hex } from "../lib/hash.ts";
import type {
  AuthCredentials,
  AuthRegisterInput,
  RateLimitBucket,
  Store,
} from "./store.ts";

function nowIso(): string {
  return new Date().toISOString();
}

function getIsoWeek(date: Date): number {
  const utc = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));
  utc.setUTCDate(utc.getUTCDate() + 4 - (utc.getUTCDay() || 7));
  const yearStart = new Date(Date.UTC(utc.getUTCFullYear(), 0, 1));
  return Math.ceil((((utc.getTime() - yearStart.getTime()) / 86400000) + 1) / 7);
}

function makeToken(prefix: string, userId: string): string {
  return `${prefix}_${userId}_${crypto.randomUUID()}`;
}

export class MemoryStore implements Store {
  private users = new Map<string, AuthUser & { password: string }>();
  private profiles = new Map<string, Profile>();
  private tokens = new Map<string, string>();
  private refreshTokens = new Map<string, string>();
  private featureFlags = new Map<string, FeatureFlag>();
  private serverConfig = new Map<string, ServerConfigEntry>();
  private scoreRules = new Map<string, ScoreValidationRule>();
  private boards = new Map<string, LeaderboardBoard>();
  private entries = new Map<string, LeaderboardEntry>();
  private rateLimits = new Map<string, RateLimitBucket>();
  private replays = new Map<string, Replay>();
  private replayBodies = new Map<string, Uint8Array>();
  private uploadTokens = new Map<string, string>();
  private playerSaves = new Map<string, PlayerSaveRecord>();
  private saveRevisions = new Map<string, Array<{ id: string; revision: number; save_data: Record<string, unknown>; created_at: string }>>();
  private gdprDeleteRequests = new Map<string, {
    status: GdprDeleteStatus;
    requested_at: string;
    scheduled_hard_delete_at: string | null;
    cancelled_at: string | null;
    completed_at: string | null;
    reason?: string;
  }>();
  private adminUsers = new Map<string, AdminUser>();
  private adminAuditLog: AdminAuditLogEntry[] = [];
  private clientVersionPolicy: ClientVersionPolicy = {
    min_supported_client_version: "1.1.0",
    recommended_client_version: "1.2.0",
    blocked_client_versions: [],
    updated_at: nowIso(),
  };

  constructor(seed = true) {
    if (seed) {
      this.seedDefaults();
    }
  }

  private seedDefaults(): void {
    const boards: LeaderboardBoard[] = [
      {
        id: "global_classic",
        alias: null,
        name: "Global Classic",
        map_id: "classic_default",
        mode: "classic",
        replay_required: true,
        opens_at: nowIso(),
        closes_at: null,
      },
      {
        id: "global_level",
        alias: null,
        name: "Global Level Mode",
        map_id: null,
        mode: "level",
        replay_required: true,
        opens_at: nowIso(),
        closes_at: null,
      },
      {
        id: "weekly_2026_w20",
        alias: null,
        name: "Weekly Classic 2026 W20",
        map_id: "classic_default",
        mode: "classic",
        replay_required: true,
        opens_at: nowIso(),
        closes_at: null,
      },
    ];
    for (const board of boards) {
      this.boards.set(board.id, board);
    }

    const flags: Array<[string, boolean]> = [
      ["leaderboard_submit_enabled", false],
      ["replay_upload_enabled", false],
      ["cloud_save_upload_enabled", true],
      ["cloud_save_download_enabled", true],
      ["registration_enabled", true],
      ["maintenance_mode", false],
      ["email_verification_enforced", false],
      ["password_reset_enabled", true],
      ["gdpr_export_enabled", true],
      ["gdpr_delete_enabled", true],
      ["admin_api_enabled", true],
      ["admin_mutations_enabled", true],
      ["privacy_consent_enforced", true],
    ];
    for (const [key, enabled] of flags) {
      this.featureFlags.set(key, { key, enabled, value: null, updated_at: nowIso() });
    }

    this.serverConfig.set("environment", {
      key: "environment",
      value: "staging",
      updated_at: nowIso(),
    });
    this.serverConfig.set("score_submit_rate_limit_per_hour", {
      key: "score_submit_rate_limit_per_hour",
      value: 10,
      updated_at: nowIso(),
    });
    this.serverConfig.set("score_hash_pepper", {
      key: "score_hash_pepper",
      value: "staging-dev-pepper-change-in-prod",
      updated_at: nowIso(),
    });
    this.serverConfig.set("ops_gate_checklist", {
      key: "ops_gate_checklist",
      value: structuredClone(DEFAULT_OPS_GATE_CHECKLIST),
      updated_at: nowIso(),
    });
    this.serverConfig.set("current_tos_version", {
      key: "current_tos_version",
      value: "2026-05-01",
      updated_at: nowIso(),
    });
    this.serverConfig.set("current_privacy_version", {
      key: "current_privacy_version",
      value: "2026-05-01",
      updated_at: nowIso(),
    });
    this.serverConfig.set("tos_url", {
      key: "tos_url",
      value: "https://pinball.example/tos",
      updated_at: nowIso(),
    });
    this.serverConfig.set("privacy_url", {
      key: "privacy_url",
      value: "https://pinball.example/privacy",
      updated_at: nowIso(),
    });
    this.serverConfig.set("current_weekly_board_id", {
      key: "current_weekly_board_id",
      value: "weekly_2026_w20",
      updated_at: nowIso(),
    });
    this.serverConfig.set("password_reset_rate_limit_per_hour", {
      key: "password_reset_rate_limit_per_hour",
      value: 3,
      updated_at: nowIso(),
    });

    this.scoreRules.set("classic_default", {
      map_id: "classic_default",
      mode: "classic",
      max_score: 99_999_999,
      replay_required: true,
      updated_at: nowIso(),
    });

    const demoUserId = "00000000-0000-4000-8000-000000000001";
    this.users.set("demo@pinball.test", {
      id: demoUserId,
      email: "demo@pinball.test",
      password: "demo-password",
      email_verified: true,
    });
    this.profiles.set(demoUserId, {
      id: demoUserId,
      display_name: "DMO",
      tos_version: "2026-05-01",
      privacy_version: "2026-05-01",
      created_at: nowIso(),
      updated_at: nowIso(),
    });

    const adminUserId = "00000000-0000-4000-8000-000000000099";
    this.users.set("admin@pinball.local", {
      id: adminUserId,
      email: "admin@pinball.local",
      password: "admin123",
      email_verified: true,
    });
    this.profiles.set(adminUserId, {
      id: adminUserId,
      display_name: "ADMIN",
      tos_version: "2026-05-01",
      privacy_version: "2026-05-01",
      created_at: nowIso(),
      updated_at: nowIso(),
    });
    this.assignAdminRole(adminUserId, "liveops");

    const demoEntries: LeaderboardEntry[] = [
      {
        id: "entry-1",
        board_id: "global_classic",
        user_id: demoUserId,
        run_id: "run-1",
        initials: "DMO",
        score: 125000,
        character_key: "sparky",
        map_id: "classic_default",
        replay_id: null,
        replay_required: true,
        validation_status: "accepted",
        submitted_at: nowIso(),
      },
      {
        id: "entry-2",
        board_id: "global_classic",
        user_id: "00000000-0000-4000-8000-000000000002",
        run_id: "run-2",
        initials: "PIN",
        score: 99000,
        character_key: "dino",
        map_id: "classic_default",
        replay_id: null,
        replay_required: true,
        validation_status: "accepted",
        submitted_at: nowIso(),
      },
    ];
    for (const entry of demoEntries) {
      this.entries.set(entry.id, entry);
    }
  }

  async ping(): Promise<boolean> {
    return true;
  }

  async register(input: AuthRegisterInput): Promise<AuthSession> {
    const flag = await this.getFeatureFlag("registration_enabled");
    if (flag && !flag.enabled) {
      throw conflict("registration_disabled", "Registration is currently disabled");
    }
    if (this.users.has(input.email)) {
      throw conflict("email_exists", "Email already registered");
    }
    const userId = crypto.randomUUID();
    this.users.set(input.email, {
      id: userId,
      email: input.email,
      password: input.password,
      email_verified: false,
    });
    this.profiles.set(userId, {
      id: userId,
      display_name: input.display_name.slice(0, 20),
      tos_version: input.tos_version,
      privacy_version: input.privacy_version,
      created_at: nowIso(),
      updated_at: nowIso(),
    });
    return this.issueSession(userId, input.email);
  }

  async login(input: AuthCredentials): Promise<AuthSession> {
    const user = this.users.get(input.email);
    if (!user || user.password !== input.password) {
      throw unauthorized("Invalid email or password");
    }
    const profile = this.profiles.get(user.id);
    if (profile?.is_banned) {
      throw forbidden("player_banned", "Account is banned");
    }
    return this.issueSession(user.id, user.email);
  }

  async refresh(refreshToken: string): Promise<AuthSession> {
    const userId = this.refreshTokens.get(refreshToken);
    if (!userId) {
      throw unauthorized("Invalid refresh token");
    }
    const user = [...this.users.values()].find((u) => u.id === userId);
    if (!user) {
      throw unauthorized("Invalid refresh token");
    }
    return this.issueSession(user.id, user.email);
  }

  async logout(accessToken: string): Promise<void> {
    this.tokens.delete(accessToken);
  }

  async getUserFromToken(accessToken: string): Promise<AuthUser | null> {
    const userId = this.tokens.get(accessToken);
    if (!userId) {
      return null;
    }
    const user = [...this.users.values()].find((u) => u.id === userId);
    return user
      ? { id: user.id, email: user.email, email_verified: user.email_verified }
      : null;
  }

  async getProfile(userId: string): Promise<Profile | null> {
    return this.profiles.get(userId) ?? null;
  }

  async isEmailVerified(userId: string): Promise<boolean> {
    const user = [...this.users.values()].find((u) => u.id === userId);
    return user?.email_verified ?? false;
  }

  async resendVerificationEmail(_userId: string, _email: string): Promise<{ ok: true }> {
    return { ok: true };
  }

  async requestPasswordReset(_email: string, _redirectTo: string): Promise<{ ok: true }> {
    return { ok: true };
  }

  async confirmPasswordReset(
    accessToken: string,
    refreshToken: string,
    newPassword: string,
  ): Promise<{ ok: true }> {
    const userId = this.tokens.get(accessToken) ?? this.refreshTokens.get(refreshToken);
    if (!userId) {
      throw new Error("invalid_recovery_token");
    }
    const user = [...this.users.values()].find((u) => u.id === userId);
    if (!user) {
      throw new Error("invalid_recovery_token");
    }
    user.password = newPassword;
    return { ok: true };
  }

  /** Test helper — simulates user clicking Supabase verification link. */
  markEmailVerified(userId: string): void {
    for (const user of this.users.values()) {
      if (user.id === userId) {
        user.email_verified = true;
        return;
      }
    }
    throw new Error(`User '${userId}' not found`);
  }

  private issueSession(userId: string, email: string): AuthSession {
    const user = [...this.users.values()].find((u) => u.id === userId);
    const accessToken = makeToken("access", userId);
    const refreshToken = makeToken("refresh", userId);
    this.tokens.set(accessToken, userId);
    this.refreshTokens.set(refreshToken, userId);
    return {
      access_token: accessToken,
      refresh_token: refreshToken,
      expires_in: 3600,
      user: {
        id: userId,
        email,
        email_verified: user?.email_verified ?? false,
      },
    };
  }

  async listFeatureFlags(): Promise<FeatureFlag[]> {
    return [...this.featureFlags.values()];
  }

  async getFeatureFlag(key: string): Promise<FeatureFlag | null> {
    return this.featureFlags.get(key) ?? null;
  }

  async listServerConfig(): Promise<ServerConfigEntry[]> {
    return [...this.serverConfig.values()];
  }

  async getServerConfig(key: string): Promise<ServerConfigEntry | null> {
    return this.serverConfig.get(key) ?? null;
  }

  async getClientVersionPolicy(): Promise<ClientVersionPolicy> {
    return this.clientVersionPolicy;
  }

  async listScoreValidationRules(): Promise<ScoreValidationRule[]> {
    return [...this.scoreRules.values()];
  }

  async listBoards(): Promise<LeaderboardBoard[]> {
    const now = Date.now();
    return [...this.boards.values()].filter((board) => {
      const opens = Date.parse(board.opens_at);
      const closes = board.closes_at ? Date.parse(board.closes_at) : null;
      return opens <= now && (closes === null || closes > now);
    });
  }

  async resolveBoardId(boardIdOrAlias: string): Promise<string | null> {
    if (this.boards.has(boardIdOrAlias)) {
      return boardIdOrAlias;
    }
    for (const board of this.boards.values()) {
      if (board.alias === boardIdOrAlias) {
        return board.id;
      }
    }
    if (boardIdOrAlias === "weekly_classic") {
      const current = this.serverConfig.get("current_weekly_board_id");
      const id = current ? String(current.value) : null;
      return id && this.boards.has(id) ? id : null;
    }
    return null;
  }

  async getBoard(boardId: string): Promise<LeaderboardBoard | null> {
    const resolved = await this.resolveBoardId(boardId);
    if (!resolved) {
      return null;
    }
    return this.boards.get(resolved) ?? null;
  }

  async listBoardEntries(
    boardId: string,
    limit: number,
    offset: number,
  ): Promise<{ entries: LeaderboardEntry[]; total: number }> {
    const resolved = await this.resolveBoardId(boardId);
    if (!resolved) {
      return { entries: [], total: 0 };
    }
    const accepted = [...this.entries.values()]
      .filter((e) => e.board_id === resolved && e.validation_status === "accepted")
      .sort((a, b) => b.score - a.score || a.submitted_at.localeCompare(b.submitted_at));
    const total = accepted.length;
    return { entries: accepted.slice(offset, offset + limit), total };
  }

  async incrementRateLimit(bucketKey: string, limit: number, windowMs: number): Promise<number> {
    const now = Date.now();
    const existing = this.rateLimits.get(bucketKey);
    if (!existing || now - Date.parse(existing.window_start) >= windowMs) {
      this.rateLimits.set(bucketKey, { bucket_key: bucketKey, count: 1, window_start: nowIso() });
      return 1;
    }
    existing.count += 1;
    this.rateLimits.set(bucketKey, existing);
    if (existing.count > limit) {
      throw tooManyRequests();
    }
    return existing.count;
  }

  /** Test helper — simulates client PUT to presigned upload URL. */
  simulateReplayUpload(replayId: string, body: Uint8Array): void {
    const replay = this.replays.get(replayId);
    if (!replay) {
      throw new Error(`Replay '${replayId}' not found`);
    }
    this.replayBodies.set(replay.storage_key, body);
  }

  async countUserReplays(userId: string): Promise<number> {
    return [...this.replays.values()].filter((r) => r.user_id === userId).length;
  }

  async initReplay(userId: string, input: ReplayInitInput): Promise<ReplayInitResponse> {
    const replayId = crypto.randomUUID();
    const storageKey = `${userId}/${replayId}.json`;
    const uploadToken = crypto.randomUUID();
    const expiresAt = new Date(Date.now() + 900_000).toISOString();

    this.replays.set(replayId, {
      id: replayId,
      user_id: userId,
      run_id: input.run_id,
      storage_key: storageKey,
      size_bytes: input.size_bytes,
      map_id: input.map_id,
      duration_ms: 0,
      engine_version: input.engine_version,
      content_version: input.content_version,
      score_claim: null,
      input_hash: null,
      canonical_hash: null,
      validation_status: "pending",
      visibility: "private",
      share_token: null,
      created_at: nowIso(),
    });
    this.uploadTokens.set(uploadToken, storageKey);

    return {
      replay_id: replayId,
      upload_url: `https://memory-storage.test/upload/${uploadToken}`,
      required_headers: { "Content-Type": "application/json" },
      expires_at: expiresAt,
    };
  }

  async completeReplay(
    userId: string,
    replayId: string,
    input: ReplayCompleteInput,
  ): Promise<ReplayCompleteResponse> {
    const replay = this.replays.get(replayId);
    if (!replay || replay.user_id !== userId) {
      throw notFound(`Replay '${replayId}' not found`);
    }
    const body = this.replayBodies.get(replay.storage_key);
    if (!body) {
      throw badRequest("upload_missing", "Replay body was not uploaded");
    }
    const hash = await sha256Hex(body);
    if (hash !== input.canonical_hash.toLowerCase()) {
      throw badRequest("hash_mismatch", "canonical_hash does not match uploaded replay");
    }

    replay.duration_ms = input.duration_ms;
    replay.score_claim = input.score_claim;
    replay.input_hash = input.input_hash;
    replay.canonical_hash = input.canonical_hash.toLowerCase();
    replay.validation_status = "accepted";
    replay.share_token = crypto.randomUUID().slice(0, 16);
    this.replays.set(replayId, replay);

    return {
      replay_id: replayId,
      validation_status: "accepted",
      share_url: `https://pinball.example/r/${replayId}`,
    };
  }

  async getReplay(userId: string | null, replayId: string): Promise<Replay | null> {
    const replay = this.replays.get(replayId);
    if (!replay) return null;
    if (userId && replay.user_id !== userId && replay.visibility === "private") {
      return null;
    }
    return replay;
  }

  async getReplayDownload(
    userId: string | null,
    replayId: string,
  ): Promise<ReplayDownloadResponse | null> {
    const replay = await this.getReplay(userId, replayId);
    if (!replay || !this.replayBodies.has(replay.storage_key)) {
      return null;
    }
    if (replay.validation_status !== "accepted") {
      return null;
    }
    return {
      download_url: `https://memory-storage.test/download/${replayId}`,
      expires_at: new Date(Date.now() + 900_000).toISOString(),
    };
  }

  async deleteReplay(userId: string, replayId: string): Promise<boolean> {
    const replay = this.replays.get(replayId);
    if (!replay || replay.user_id !== userId) {
      return false;
    }
    this.replayBodies.delete(replay.storage_key);
    this.replays.delete(replayId);
    return true;
  }

  async getScoreValidationRule(mapId: string, mode: string): Promise<ScoreValidationRule | null> {
    const rule = this.scoreRules.get(mapId);
    if (!rule || rule.mode !== mode) {
      return null;
    }
    return rule;
  }

  async findLeaderboardEntry(
    userId: string,
    boardId: string,
    runId: string,
  ): Promise<LeaderboardEntry | null> {
    return [...this.entries.values()].find(
      (e) => e.user_id === userId && e.board_id === boardId && e.run_id === runId,
    ) ?? null;
  }

  async submitLeaderboardScore(
    userId: string,
    boardId: string,
    replayRequired: boolean,
    input: ScoreSubmitInput,
  ): Promise<ScoreSubmitResponse> {
    const entryId = crypto.randomUUID();
    const submittedAt = nowIso();
    const entry: LeaderboardEntry = {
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
      validation_status: "accepted",
      submitted_at: submittedAt,
    };
    this.entries.set(entryId, entry);

    const rank = this.computeRank(boardId, entry);
    return { entry_id: entryId, rank, validation_status: "accepted" };
  }

  private computeRank(boardId: string, entry: LeaderboardEntry): number {
    const accepted = [...this.entries.values()].filter(
      (e) => e.board_id === boardId && e.validation_status === "accepted",
    );
    return 1 + accepted.filter(
      (e) =>
        e.id !== entry.id &&
        (e.score > entry.score ||
          (e.score === entry.score && e.submitted_at < entry.submitted_at)),
    ).length;
  }

  async getPlayerSave(userId: string): Promise<SaveGetResponse> {
    const existing = this.playerSaves.get(userId);
    if (!existing) {
      return { save_data: {}, revision: 0, etag: etagForRevision(0) };
    }
    return {
      save_data: existing.save_data,
      revision: existing.revision,
      etag: existing.etag,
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
    const record: PlayerSaveRecord = {
      user_id: userId,
      schema_version: input.schema_version,
      save_data: input.save_data,
      revision: nextRevision,
      etag: etagForRevision(nextRevision),
      device_id: input.device_id ?? null,
      updated_at: nowIso(),
    };
    this.playerSaves.set(userId, record);
    this.appendSaveRevision(userId, nextRevision, input.save_data);

    return { revision: nextRevision, etag: record.etag };
  }

  private appendSaveRevision(
    userId: string,
    revision: number,
    saveData: Record<string, unknown>,
  ): void {
    const history = this.saveRevisions.get(userId) ?? [];
    history.unshift({
      id: crypto.randomUUID(),
      revision,
      save_data: structuredClone(saveData),
      created_at: nowIso(),
    });
    this.saveRevisions.set(userId, history.slice(0, 10));
  }

  /** Test helper: force a pending deletion to be due immediately. */
  setScheduledHardDeleteAtForTest(userId: string, iso: string): void {
    const record = this.gdprDeleteRequests.get(userId);
    if (record) {
      record.scheduled_hard_delete_at = iso;
    }
  }

  private findUserRecord(userId: string): (AuthUser & { password: string }) | undefined {
    return [...this.users.values()].find((user) => user.id === userId);
  }

  private deleteUserRecord(userId: string): void {
    for (const [email, user] of this.users.entries()) {
      if (user.id === userId) {
        this.users.delete(email);
        return;
      }
    }
  }

  async exportUserData(userId: string): Promise<GdprExportResponse> {
    const userRecord = this.findUserRecord(userId);
    if (!userRecord) {
      throw notFound("User not found");
    }
    const profile = this.profiles.get(userId) ?? null;
    const save = await this.getPlayerSave(userId);
    const leaderboard_entries = [...this.entries.values()].filter((entry) => entry.user_id === userId);
    const replays = [...this.replays.values()]
      .filter((replay) => replay.user_id === userId)
      .map(({ storage_key: _storageKey, ...meta }) => meta);

    return {
      exported_at: nowIso(),
      user: {
        id: userRecord.id,
        email: userRecord.email,
        email_verified: userRecord.email_verified,
      },
      profile,
      save,
      leaderboard_entries,
      replays,
    };
  }

  async requestAccountDeletion(userId: string, reason?: string): Promise<GdprDeleteRequestResponse> {
    if (!this.findUserRecord(userId)) {
      throw notFound("User not found");
    }

    const existing = this.gdprDeleteRequests.get(userId);
    if (existing?.status === "pending_soft") {
      return {
        ok: true,
        status: "pending_soft",
        requested_at: existing.requested_at,
        scheduled_hard_delete_at: existing.scheduled_hard_delete_at!,
        message: GDPR_DELETE_SCHEDULED_MESSAGE,
      };
    }

    const requested_at = nowIso();
    const scheduled_hard_delete_at = scheduledHardDeleteAt();
    this.gdprDeleteRequests.set(userId, {
      status: "pending_soft",
      requested_at,
      scheduled_hard_delete_at,
      cancelled_at: null,
      completed_at: null,
      reason,
    });

    return {
      ok: true,
      status: "pending_soft",
      requested_at,
      scheduled_hard_delete_at,
      message: GDPR_DELETE_SCHEDULED_MESSAGE,
    };
  }

  async cancelAccountDeletion(userId: string): Promise<boolean> {
    const record = this.gdprDeleteRequests.get(userId);
    if (!record || record.status !== "pending_soft") {
      return false;
    }
    record.status = "cancelled";
    record.cancelled_at = nowIso();
    return true;
  }

  async getAccountDeletionStatus(userId: string): Promise<GdprDeleteStatusResponse | null> {
    const record = this.gdprDeleteRequests.get(userId);
    if (!record) {
      return null;
    }
    return {
      status: record.status,
      requested_at: record.requested_at,
      scheduled_hard_delete_at: record.scheduled_hard_delete_at,
      cancelled_at: record.cancelled_at,
      completed_at: record.completed_at,
    };
  }

  async processDueAccountDeletions(now = new Date()): Promise<number> {
    let processed = 0;
    for (const [userId, record] of this.gdprDeleteRequests.entries()) {
      if (record.status !== "pending_soft" || !record.scheduled_hard_delete_at) {
        continue;
      }
      if (new Date(record.scheduled_hard_delete_at) > now) {
        continue;
      }
      this.purgeUserData(userId);
      record.status = "completed";
      record.completed_at = nowIso();
      processed++;
    }
    return processed;
  }

  async isAccountPendingDeletion(userId: string): Promise<boolean> {
    const record = this.gdprDeleteRequests.get(userId);
    return record?.status === "pending_soft";
  }

  async logPrivacyEvent(
    userId: string,
    action: string,
    details?: Record<string, unknown>,
  ): Promise<void> {
    this.adminAuditLog.unshift({
      id: crypto.randomUUID(),
      admin_id: null,
      action,
      target_type: "player",
      target_id: userId,
      before_value: null,
      after_value: details ?? null,
      reason: null,
      created_at: nowIso(),
    });
  }

  async rotateWeeklyBoard(
    admin: AdminUser,
    reason: string,
  ): Promise<{ board_id: string; previous_board_id: string | null }> {
    const now = new Date();
    const weekId = `weekly_${now.getUTCFullYear()}_w${String(getIsoWeek(now)).padStart(2, "0")}`;
    const previousEntry = this.serverConfig.get("current_weekly_board_id");
    const previousBoardId = previousEntry ? String(previousEntry.value) : null;
    if (previousBoardId) {
      const previousBoard = this.boards.get(previousBoardId);
      if (previousBoard) {
        previousBoard.closes_at = nowIso();
      }
    }
    const board: LeaderboardBoard = {
      id: weekId,
      alias: null,
      name: `Weekly Classic ${weekId}`,
      map_id: "classic_default",
      mode: "classic",
      replay_required: true,
      opens_at: nowIso(),
      closes_at: null,
    };
    this.boards.set(weekId, board);
    this.serverConfig.set("current_weekly_board_id", {
      key: "current_weekly_board_id",
      value: weekId,
      updated_at: nowIso(),
    });
    this.appendAdminAuditLog(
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

  /** Test helper — grant admin role to an auth user id. */
  assignAdminRole(authUserId: string, role: AdminRole = "viewer"): AdminUser {
    const admin: AdminUser = {
      id: crypto.randomUUID(),
      auth_user_id: authUserId,
      role,
      created_at: nowIso(),
    };
    this.adminUsers.set(authUserId, admin);
    return admin;
  }

  async getAdminUser(authUserId: string): Promise<AdminUser | null> {
    return this.adminUsers.get(authUserId) ?? null;
  }

  async getAdminDashboardMetrics(): Promise<AdminDashboardMetrics> {
    let pendingGdpr = 0;
    for (const record of this.gdprDeleteRequests.values()) {
      if (record.status === "pending_soft") pendingGdpr++;
    }
    return {
      total_users: this.users.size,
      total_leaderboard_entries: this.entries.size,
      total_replays: this.replays.size,
      pending_gdpr_deletions: pendingGdpr,
      open_abuse_reports: 0,
    };
  }

  async searchAdminPlayers(
    query: string,
    limit: number,
    offset: number,
  ): Promise<{ players: AdminPlayerSummary[]; total: number }> {
    const normalized = query.toLowerCase();
    const all: AdminPlayerSummary[] = [];
    for (const user of this.users.values()) {
      const profile = this.profiles.get(user.id);
      const haystack = `${user.email} ${profile?.display_name ?? ""}`.toLowerCase();
      if (normalized && !haystack.includes(normalized)) {
        continue;
      }
      all.push({
        user_id: user.id,
        email: user.email,
        display_name: profile?.display_name ?? null,
        created_at: profile?.created_at ?? nowIso(),
        email_verified: user.email_verified,
      });
    }
    all.sort((a, b) => b.created_at.localeCompare(a.created_at));
    return {
      players: all.slice(offset, offset + limit),
      total: all.length,
    };
  }

  async getAdminPlayerDetail(userId: string): Promise<AdminPlayerDetail | null> {
    const user = this.findUserRecord(userId);
    if (!user) return null;
    const profile = this.profiles.get(userId) ?? null;
    const save = await this.getPlayerSave(userId);
    const recent_entries = [...this.entries.values()]
      .filter((entry) => entry.user_id === userId)
      .sort((a, b) => b.submitted_at.localeCompare(a.submitted_at))
      .slice(0, 10);
    const replay_count = [...this.replays.values()].filter((replay) => replay.user_id === userId).length;
    const gdpr_status = await this.getAccountDeletionStatus(userId);
    return {
      user: {
        user_id: user.id,
        email: user.email,
        display_name: profile?.display_name ?? null,
        created_at: profile?.created_at ?? nowIso(),
        email_verified: user.email_verified,
      },
      profile,
      save,
      recent_entries,
      replay_count,
      gdpr_status,
    };
  }

  async listAdminBoardEntries(
    boardId: string,
    validationStatus: string | undefined,
    limit: number,
    offset: number,
  ): Promise<{ entries: LeaderboardEntry[]; total: number } | null> {
    if (!this.boards.has(boardId)) return null;
    let entries = [...this.entries.values()].filter((entry) => entry.board_id === boardId);
    if (validationStatus) {
      entries = entries.filter((entry) => entry.validation_status === validationStatus);
    }
    entries.sort((a, b) =>
      b.score === a.score ? a.submitted_at.localeCompare(b.submitted_at) : b.score - a.score
    );
    return {
      entries: entries.slice(offset, offset + limit),
      total: entries.length,
    };
  }

  async getAdminReplayDetail(replayId: string): Promise<AdminReplayDetailResponse | null> {
    const replay = this.replays.get(replayId);
    if (!replay) return null;
    const { storage_key: _storageKey, ...meta } = replay;
    return {
      replay: meta,
      download_available: replay.validation_status === "accepted" && this.replayBodies.has(replayId),
    };
  }

  async listAdminAuditLog(
    limit: number,
    offset: number,
  ): Promise<{ entries: AdminAuditLogEntry[]; total: number }> {
    const sorted = [...this.adminAuditLog].sort((a, b) => b.created_at.localeCompare(a.created_at));
    return {
      entries: sorted.slice(offset, offset + limit),
      total: sorted.length,
    };
  }

  private appendAdminAuditLog(
    admin: AdminUser,
    action: string,
    targetType: string,
    targetId: string,
    beforeValue: Record<string, unknown> | null,
    afterValue: Record<string, unknown> | null,
    reason: string,
  ): AdminAuditLogEntry {
    const entry: AdminAuditLogEntry = {
      id: crypto.randomUUID(),
      admin_id: admin.id,
      action,
      target_type: targetType,
      target_id: targetId,
      before_value: beforeValue,
      after_value: afterValue,
      reason,
      created_at: nowIso(),
    };
    this.adminAuditLog.unshift(entry);
    return entry;
  }

  async isPlayerBanned(userId: string): Promise<boolean> {
    return this.profiles.get(userId)?.is_banned ?? false;
  }

  async adminBanPlayer(
    admin: AdminUser,
    userId: string,
    banned: boolean,
    reason: string,
  ): Promise<{ ok: true; banned: boolean }> {
    const profile = this.profiles.get(userId);
    if (!profile || !this.findUserRecord(userId)) {
      throw notFound("Player not found");
    }
    const before = {
      is_banned: profile.is_banned ?? false,
      ban_reason: profile.ban_reason ?? null,
    };
    profile.is_banned = banned;
    profile.ban_reason = banned ? reason : null;
    profile.banned_at = banned ? nowIso() : null;
    profile.updated_at = nowIso();
    this.appendAdminAuditLog(
      admin,
      banned ? "player.banned" : "player.unbanned",
      "player",
      userId,
      before,
      { is_banned: banned, ban_reason: profile.ban_reason },
      reason,
    );
    return { ok: true, banned };
  }

  async adminApproveEntry(admin: AdminUser, entryId: string, reason: string): Promise<boolean> {
    const entry = this.entries.get(entryId);
    if (!entry) return false;
    const before = { validation_status: entry.validation_status };
    entry.validation_status = "accepted";
    this.appendAdminAuditLog(
      admin,
      "score.approved",
      "leaderboard_entry",
      entryId,
      before,
      { validation_status: "accepted" },
      reason,
    );
    return true;
  }

  async adminRemoveEntry(admin: AdminUser, entryId: string, reason: string): Promise<boolean> {
    const entry = this.entries.get(entryId);
    if (!entry) return false;
    const before = { validation_status: entry.validation_status };
    entry.validation_status = "rejected";
    this.appendAdminAuditLog(
      admin,
      "score.removed",
      "leaderboard_entry",
      entryId,
      before,
      { validation_status: "rejected" },
      reason,
    );
    return true;
  }

  async adminInvalidateReplay(admin: AdminUser, replayId: string, reason: string): Promise<boolean> {
    const replay = this.replays.get(replayId);
    if (!replay) return false;
    const before = { validation_status: replay.validation_status };
    replay.validation_status = "rejected";
    this.appendAdminAuditLog(
      admin,
      "replay.invalidated",
      "replay",
      replayId,
      before,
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
    const history = this.saveRevisions.get(userId) ?? [];
    const revision = history.find((row) => row.id === revisionId);
    if (!revision) return null;
    const current = await this.getPlayerSave(userId);
    const result = await this.putPlayerSave(userId, current.revision, {
      schema_version: 1,
      save_data: structuredClone(revision.save_data),
    });
    this.appendAdminAuditLog(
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
    const existing = this.featureFlags.get(key);
    if (!existing) {
      throw notFound("Feature flag not found");
    }
    const before = { enabled: existing.enabled };
    existing.enabled = enabled;
    existing.updated_at = nowIso();
    this.appendAdminAuditLog(
      admin,
      "feature_flag.changed",
      "config",
      key,
      before,
      { enabled },
      reason,
    );
    return existing;
  }

  async adminUpdateServerConfig(
    admin: AdminUser,
    key: string,
    value: unknown,
    reason: string,
  ): Promise<ServerConfigEntry | null> {
    const existing = this.serverConfig.get(key);
    if (!existing) return null;
    const before = { value: existing.value };
    existing.value = value;
    existing.updated_at = nowIso();
    this.appendAdminAuditLog(
      admin,
      "config.changed",
      "config",
      key,
      before,
      { value },
      reason,
    );
    return existing;
  }

  private getOpsGateChecklist(): OpsGateItem[] {
    const entry = this.serverConfig.get("ops_gate_checklist");
    if (!entry) {
      return structuredClone(DEFAULT_OPS_GATE_CHECKLIST);
    }
    return structuredClone(entry.value as OpsGateItem[]);
  }

  private setOpsGateChecklist(checklist: OpsGateItem[]): OpsReadinessResponse {
    const entry = this.serverConfig.get("ops_gate_checklist");
    if (entry) {
      entry.value = structuredClone(checklist);
      entry.updated_at = nowIso();
    } else {
      this.serverConfig.set("ops_gate_checklist", {
        key: "ops_gate_checklist",
        value: structuredClone(checklist),
        updated_at: nowIso(),
      });
    }
    return evaluateOpsReadiness(checklist);
  }

  async getOpsReadiness(): Promise<OpsReadinessResponse> {
    return evaluateOpsReadiness(this.getOpsGateChecklist());
  }

  async completeOpsGateItem(
    admin: AdminUser,
    itemId: string,
    reason: string,
    notes: string | null,
  ): Promise<OpsReadinessResponse | null> {
    const checklist = this.getOpsGateChecklist();
    const item = checklist.find((row) => row.id === itemId);
    if (!item) return null;
    const before = { completed: item.completed };
    item.completed = true;
    item.completed_at = nowIso();
    item.completed_by = admin.auth_user_id;
    item.notes = notes;
    this.appendAdminAuditLog(
      admin,
      "ops_gate.completed",
      "ops_gate",
      itemId,
      before,
      { completed: true, notes },
      reason,
    );
    return this.setOpsGateChecklist(checklist);
  }

  async resetOpsGateItem(
    admin: AdminUser,
    itemId: string,
    reason: string,
  ): Promise<OpsReadinessResponse | null> {
    const checklist = this.getOpsGateChecklist();
    const item = checklist.find((row) => row.id === itemId);
    if (!item) return null;
    const before = { completed: item.completed };
    item.completed = false;
    item.completed_at = null;
    item.completed_by = null;
    item.notes = null;
    this.appendAdminAuditLog(
      admin,
      "ops_gate.reset",
      "ops_gate",
      itemId,
      before,
      { completed: false },
      reason,
    );
    return this.setOpsGateChecklist(checklist);
  }

  private purgeUserData(userId: string): void {
    this.deleteUserRecord(userId);
    this.profiles.delete(userId);
    this.playerSaves.delete(userId);
    this.saveRevisions.delete(userId);

    for (const [entryId, entry] of this.entries.entries()) {
      if (entry.user_id === userId) {
        this.entries.delete(entryId);
      }
    }

    for (const [replayId, replay] of this.replays.entries()) {
      if (replay.user_id === userId) {
        this.replays.delete(replayId);
        this.replayBodies.delete(replayId);
      }
    }

    for (const [token, ownerId] of this.tokens.entries()) {
      if (ownerId === userId) {
        this.tokens.delete(token);
      }
    }

    for (const [token, ownerId] of this.refreshTokens.entries()) {
      if (ownerId === userId) {
        this.refreshTokens.delete(token);
      }
    }
  }
}
