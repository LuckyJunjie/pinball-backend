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
import type {
  AdminAuditLogEntry,
  AdminDashboardMetrics,
  AdminPlayerDetail,
  AdminPlayerSummary,
  AdminReplayDetailResponse,
  AdminUser,
} from "../lib/admin_types.ts";
import type { OpsReadinessResponse } from "../lib/ops_gate_types.ts";

export interface RateLimitBucket {
  bucket_key: string;
  count: number;
  window_start: string;
}

export interface AuthCredentials {
  email: string;
  password: string;
}

export interface AuthRegisterInput extends AuthCredentials {
  display_name: string;
  tos_version: string;
  privacy_version: string;
}

export interface Store {
  ping(): Promise<boolean>;

  // Auth (BL-005a)
  register(input: AuthRegisterInput): Promise<AuthSession>;
  login(input: AuthCredentials): Promise<AuthSession>;
  refresh(refreshToken: string): Promise<AuthSession>;
  logout(accessToken: string): Promise<void>;
  getUserFromToken(accessToken: string): Promise<AuthUser | null>;
  getProfile(userId: string): Promise<Profile | null>;
  isEmailVerified(userId: string): Promise<boolean>;
  resendVerificationEmail(userId: string, email: string): Promise<{ ok: true }>;
  requestPasswordReset(email: string, redirectTo: string): Promise<{ ok: true }>;
  confirmPasswordReset(
    accessToken: string,
    refreshToken: string,
    newPassword: string,
  ): Promise<{ ok: true }>;

  // Config (BL-018, BL-011a)
  listFeatureFlags(): Promise<FeatureFlag[]>;
  getFeatureFlag(key: string): Promise<FeatureFlag | null>;
  listServerConfig(): Promise<ServerConfigEntry[]>;
  getServerConfig(key: string): Promise<ServerConfigEntry | null>;
  getClientVersionPolicy(): Promise<ClientVersionPolicy>;
  listScoreValidationRules(): Promise<ScoreValidationRule[]>;

  // Leaderboards (BL-007)
  listBoards(): Promise<LeaderboardBoard[]>;
  getBoard(boardId: string): Promise<LeaderboardBoard | null>;
  listBoardEntries(
    boardId: string,
    limit: number,
    offset: number,
  ): Promise<{ entries: LeaderboardEntry[]; total: number }>;

  // Rate limits (BL-011a)
  incrementRateLimit(bucketKey: string, limit: number, windowMs: number): Promise<number>;

  // Replays (BL-008)
  countUserReplays(userId: string): Promise<number>;
  initReplay(userId: string, input: ReplayInitInput): Promise<ReplayInitResponse>;
  completeReplay(
    userId: string,
    replayId: string,
    input: ReplayCompleteInput,
  ): Promise<ReplayCompleteResponse>;
  getReplay(userId: string | null, replayId: string): Promise<Replay | null>;
  getReplayDownload(userId: string | null, replayId: string): Promise<ReplayDownloadResponse | null>;
  deleteReplay(userId: string, replayId: string): Promise<boolean>;

  // Leaderboard write (BL-009)
  getScoreValidationRule(mapId: string, mode: string): Promise<ScoreValidationRule | null>;
  findLeaderboardEntry(
    userId: string,
    boardId: string,
    runId: string,
  ): Promise<LeaderboardEntry | null>;
  submitLeaderboardScore(
    userId: string,
    boardId: string,
    replayRequired: boolean,
    input: ScoreSubmitInput,
  ): Promise<ScoreSubmitResponse>;

  // Cloud save (BL-010)
  getPlayerSave(userId: string): Promise<SaveGetResponse>;
  putPlayerSave(userId: string, expectedRevision: number, input: SavePutInput): Promise<SavePutResponse>;

  // GDPR (BL-005d)
  exportUserData(userId: string): Promise<GdprExportResponse>;
  requestAccountDeletion(userId: string, reason?: string): Promise<GdprDeleteRequestResponse>;
  cancelAccountDeletion(userId: string): Promise<boolean>;
  getAccountDeletionStatus(userId: string): Promise<GdprDeleteStatusResponse | null>;
  processDueAccountDeletions(now?: Date): Promise<number>;
  isAccountPendingDeletion(userId: string): Promise<boolean>;

  // Privacy audit (BL-019)
  logPrivacyEvent(userId: string, action: string, details?: Record<string, unknown>): Promise<void>;

  // Board alias resolution (BL-012)
  resolveBoardId(boardIdOrAlias: string): Promise<string | null>;
  rotateWeeklyBoard(admin: AdminUser, reason: string): Promise<{ board_id: string; previous_board_id: string | null }>;

  // Admin read-only (BL-013a)
  getAdminUser(authUserId: string): Promise<AdminUser | null>;
  getAdminDashboardMetrics(): Promise<AdminDashboardMetrics>;
  searchAdminPlayers(
    query: string,
    limit: number,
    offset: number,
  ): Promise<{ players: AdminPlayerSummary[]; total: number }>;
  getAdminPlayerDetail(userId: string): Promise<AdminPlayerDetail | null>;
  listAdminBoardEntries(
    boardId: string,
    validationStatus: string | undefined,
    limit: number,
    offset: number,
  ): Promise<{ entries: LeaderboardEntry[]; total: number } | null>;
  getAdminReplayDetail(replayId: string): Promise<AdminReplayDetailResponse | null>;
  listAdminAuditLog(
    limit: number,
    offset: number,
  ): Promise<{ entries: AdminAuditLogEntry[]; total: number }>;

  // Admin mutations (BL-013b)
  isPlayerBanned(userId: string): Promise<boolean>;
  adminBanPlayer(
    admin: AdminUser,
    userId: string,
    banned: boolean,
    reason: string,
  ): Promise<{ ok: true; banned: boolean }>;
  adminApproveEntry(admin: AdminUser, entryId: string, reason: string): Promise<boolean>;
  adminRemoveEntry(admin: AdminUser, entryId: string, reason: string): Promise<boolean>;
  adminInvalidateReplay(admin: AdminUser, replayId: string, reason: string): Promise<boolean>;
  adminRestoreSave(
    admin: AdminUser,
    userId: string,
    revisionId: string,
    reason: string,
  ): Promise<SavePutResponse | null>;
  adminUpdateFeatureFlag(
    admin: AdminUser,
    key: string,
    enabled: boolean,
    reason: string,
  ): Promise<FeatureFlag>;
  adminUpdateServerConfig(
    admin: AdminUser,
    key: string,
    value: unknown,
    reason: string,
  ): Promise<ServerConfigEntry | null>;

  // Ops gate (BL-011b)
  getOpsReadiness(): Promise<OpsReadinessResponse>;
  completeOpsGateItem(
    admin: AdminUser,
    itemId: string,
    reason: string,
    notes: string | null,
  ): Promise<OpsReadinessResponse | null>;
  resetOpsGateItem(
    admin: AdminUser,
    itemId: string,
    reason: string,
  ): Promise<OpsReadinessResponse | null>;
}

export interface AppConfig {
  version: string;
  environment: string;
  scoreSubmitRateLimitPerHour: number;
  replayUploadRateLimitPerHour: number;
  shareBaseUrl: string;
  replayBucket: string;
  presignedUrlTtlSeconds: number;
  scoreHashPepper: string;
  saveUploadRateLimitPerHour: number;
  maxSaveRevisions: number;
  passwordResetRedirectUrl: string;
  passwordResetRateLimitPerHour: number;
}

export const DEFAULT_APP_CONFIG: AppConfig = {
  version: "0.1.0",
  environment: "staging",
  scoreSubmitRateLimitPerHour: 10,
  replayUploadRateLimitPerHour: 20,
  shareBaseUrl: "https://pinball.example",
  replayBucket: "replays",
  presignedUrlTtlSeconds: 900,
  scoreHashPepper: "staging-dev-pepper-change-in-prod",
  saveUploadRateLimitPerHour: 60,
  maxSaveRevisions: 10,
  passwordResetRedirectUrl: "https://pinball.example/reset-password",
  passwordResetRateLimitPerHour: 3,
};

export interface AppContext {
  store: Store;
  config: AppConfig;
}
