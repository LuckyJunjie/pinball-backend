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
}

export interface AppConfig {
  version: string;
  environment: string;
  scoreSubmitRateLimitPerHour: number;
}

export const DEFAULT_APP_CONFIG: AppConfig = {
  version: "0.1.0",
  environment: "staging",
  scoreSubmitRateLimitPerHour: 10,
};

export interface AppContext {
  store: Store;
  config: AppConfig;
}
