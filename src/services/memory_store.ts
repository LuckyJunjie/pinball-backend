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
import { conflict, tooManyRequests, unauthorized } from "../lib/errors.ts";
import type {
  AuthCredentials,
  AuthRegisterInput,
  RateLimitBucket,
  Store,
} from "./store.ts";

function nowIso(): string {
  return new Date().toISOString();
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
    });
    this.profiles.set(demoUserId, {
      id: demoUserId,
      display_name: "DMO",
      tos_version: "2026-05-01",
      privacy_version: "2026-05-01",
      created_at: nowIso(),
      updated_at: nowIso(),
    });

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
    this.users.set(input.email, { id: userId, email: input.email, password: input.password });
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
    return user ? { id: user.id, email: user.email } : null;
  }

  async getProfile(userId: string): Promise<Profile | null> {
    return this.profiles.get(userId) ?? null;
  }

  private issueSession(userId: string, email: string): AuthSession {
    const accessToken = makeToken("access", userId);
    const refreshToken = makeToken("refresh", userId);
    this.tokens.set(accessToken, userId);
    this.refreshTokens.set(refreshToken, userId);
    return {
      access_token: accessToken,
      refresh_token: refreshToken,
      expires_in: 3600,
      user: { id: userId, email },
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

  async getBoard(boardId: string): Promise<LeaderboardBoard | null> {
    return this.boards.get(boardId) ?? null;
  }

  async listBoardEntries(
    boardId: string,
    limit: number,
    offset: number,
  ): Promise<{ entries: LeaderboardEntry[]; total: number }> {
    const accepted = [...this.entries.values()]
      .filter((e) => e.board_id === boardId && e.validation_status === "accepted")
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
}
