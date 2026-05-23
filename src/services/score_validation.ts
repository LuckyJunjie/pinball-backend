import type { AppContext } from "./store.ts";
import type { LeaderboardBoard } from "../lib/types.ts";
import type { ScoreSubmitInput } from "../lib/score_types.ts";
import { badRequest, conflict, forbidden, notFound } from "../lib/errors.ts";
import { computeScoreHash, normalizeScoreHash } from "../lib/hash.ts";

const INITIALS_RE = /^[A-Z0-9]{3}$/;

export async function getScoreHashPepper(ctx: AppContext): Promise<string> {
  const entry = await ctx.store.getServerConfig("score_hash_pepper");
  if (entry?.value && typeof entry.value === "string") {
    return entry.value;
  }
  return ctx.config.scoreHashPepper;
}

export async function getScoreSubmitRateLimit(ctx: AppContext): Promise<number> {
  const entry = await ctx.store.getServerConfig("score_submit_rate_limit_per_hour");
  return Number(entry?.value ?? ctx.config.scoreSubmitRateLimitPerHour);
}

export function validateScoreSubmitBody(body: Partial<ScoreSubmitInput>): ScoreSubmitInput {
  if (
    !body.run_id || !body.replay_id || !body.initials || body.score === undefined ||
    !body.score_hash || !body.character_key || !body.map_id || !body.mode
  ) {
    throw badRequest(
      "invalid_body",
      "run_id, replay_id, initials, score, score_hash, character_key, map_id, mode required",
    );
  }
  if (!Number.isFinite(body.score) || body.score < 0) {
    throw badRequest("invalid_body", "score must be a non-negative number");
  }
  const initials = body.initials.toUpperCase();
  if (!INITIALS_RE.test(initials)) {
    throw badRequest("invalid_body", "initials must be exactly 3 alphanumeric characters");
  }
  return { ...body, initials } as ScoreSubmitInput;
}

export function assertBoardOpen(board: LeaderboardBoard): void {
  const now = Date.now();
  const opens = Date.parse(board.opens_at);
  const closes = board.closes_at ? Date.parse(board.closes_at) : null;
  if (opens > now || (closes !== null && closes <= now)) {
    throw forbidden("board_closed", "Leaderboard board is not accepting submissions");
  }
}

export async function assertScoreHashValid(
  ctx: AppContext,
  input: ScoreSubmitInput,
): Promise<void> {
  const pepper = await getScoreHashPepper(ctx);
  const expected = await computeScoreHash(pepper, {
    run_id: input.run_id,
    replay_id: input.replay_id,
    score: input.score,
    map_id: input.map_id,
    mode: input.mode,
  });
  if (normalizeScoreHash(input.score_hash) !== expected) {
    throw badRequest("score_hash_mismatch", "score_hash does not match server recipe");
  }
}

export async function assertScoreWithinBounds(
  ctx: AppContext,
  input: ScoreSubmitInput,
): Promise<void> {
  const rule = await ctx.store.getScoreValidationRule(input.map_id, input.mode);
  if (!rule) {
    throw badRequest("unknown_map", `No validation rules for map '${input.map_id}'`);
  }
  if (input.score > rule.max_score) {
    throw badRequest("score_out_of_bounds", `Score exceeds maximum ${rule.max_score} for map`);
  }
}

export function assertBoardMapMode(board: LeaderboardBoard, input: ScoreSubmitInput): void {
  if (board.map_id && board.map_id !== input.map_id) {
    throw badRequest("map_mismatch", "Score map_id does not match board");
  }
  if (board.mode && board.mode !== input.mode) {
    throw badRequest("mode_mismatch", "Score mode does not match board");
  }
}

export async function assertNoDuplicateRun(
  ctx: AppContext,
  userId: string,
  boardId: string,
  runId: string,
): Promise<void> {
  const existing = await ctx.store.findLeaderboardEntry(userId, boardId, runId);
  if (existing) {
    throw conflict("duplicate_run_id", "A score for this run_id was already submitted");
  }
}

export async function assertReplayLinkage(
  ctx: AppContext,
  userId: string,
  board: LeaderboardBoard,
  input: ScoreSubmitInput,
): Promise<void> {
  if (!board.replay_required) {
    return;
  }
  if (!input.replay_id) {
    throw badRequest("replay_required", "replay_id is required for this board");
  }
  const replay = await ctx.store.getReplay(userId, input.replay_id);
  if (!replay || replay.user_id !== userId) {
    throw badRequest("invalid_replay", "replay_id not found or not owned by user");
  }
  if (replay.validation_status !== "accepted") {
    throw badRequest("replay_not_accepted", "Replay must be completed and accepted before score submit");
  }
  if (replay.run_id !== input.run_id) {
    throw badRequest("run_id_mismatch", "run_id does not match replay");
  }
  if (replay.map_id !== input.map_id) {
    throw badRequest("map_mismatch", "map_id does not match replay");
  }
  if (replay.score_claim !== null && replay.score_claim !== input.score) {
    throw badRequest("score_mismatch", "score does not match replay score_claim");
  }
  if (replay.duration_ms <= 0) {
    throw badRequest("replay_duration_invalid", "Replay duration is not plausible");
  }
}

export async function loadBoardOrNotFound(
  ctx: AppContext,
  boardId: string,
): Promise<LeaderboardBoard> {
  const board = await ctx.store.getBoard(boardId);
  if (!board) {
    throw notFound(`Board '${boardId}' not found`);
  }
  return board;
}
