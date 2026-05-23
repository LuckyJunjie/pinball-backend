import type { AppContext } from "../services/store.ts";
import type { ScoreSubmitResponse } from "../lib/score_types.ts";
import { parseJsonBody } from "../lib/http.ts";
import { requireAuthUser } from "../lib/auth.ts";
import { assertFeatureEnabled, assertEmailVerified, assertNotBanned, checkRateLimit } from "../middleware/guards.ts";
import {
  assertBoardMapMode,
  assertBoardOpen,
  assertNoDuplicateRun,
  assertReplayLinkage,
  assertScoreHashValid,
  assertScoreWithinBounds,
  getScoreSubmitRateLimit,
  loadBoardOrNotFound,
  validateScoreSubmitBody,
} from "../services/score_validation.ts";

export async function handleScoreSubmit(
  ctx: AppContext,
  request: Request,
  boardId: string,
): Promise<ScoreSubmitResponse> {
  const user = await requireAuthUser(ctx, request);
  await assertFeatureEnabled(ctx, "leaderboard_submit_enabled");
  await assertEmailVerified(ctx, user.id);
  await assertNotBanned(ctx, user.id);

  const rateLimit = await getScoreSubmitRateLimit(ctx);
  await checkRateLimit(ctx, `score_submit:${user.id}`, rateLimit);

  const input = validateScoreSubmitBody(await parseJsonBody(request));
  const board = await loadBoardOrNotFound(ctx, boardId);

  assertBoardOpen(board);
  assertBoardMapMode(board, input);
  await assertNoDuplicateRun(ctx, user.id, boardId, input.run_id);
  await assertReplayLinkage(ctx, user.id, board, input);
  await assertScoreWithinBounds(ctx, input);
  await assertScoreHashValid(ctx, input);

  return ctx.store.submitLeaderboardScore(user.id, boardId, board.replay_required, input);
}
