# Implementation backlog status

Tracks [pinball-experience/docs/backend/backlog.md](https://github.com/LuckyJunjie/pinball-experience/blob/master/docs/backend/backlog.md) in this repo.

Legend: **Done** | **Partial** | **Todo**

## Wave 0 — Foundation

| ID | Title | Status | Location |
| --- | --- | --- | --- |
| BL-002 | Supabase project + migrations | Done | `supabase/migrations/001_initial.sql`, `002_rate_limit_rpc.sql`, `seed.sql` |
| BL-003 | Health + OpenAPI | Done | `GET /v1/health`, `openapi/v1.yaml` |
| BL-011a | Feature flags, rate limits, kill switches | Done | `feature_flags`, `middleware/guards.ts`, rate limit RPC |
| BL-018 | Server config + validation rules | Done | `server_config`, `score_validation_rules`, `GET /v1/config/public` |

## Wave 1 — Auth + read paths

| ID | Title | Status | Location |
| --- | --- | --- | --- |
| BL-005a | Auth session wrapper | Done | `/v1/auth/*`, `SupabaseStore` + `MemoryStore` |
| BL-005b | Email verification flow | Done | `email_verified` on auth, resend endpoint, save/score gates |
| BL-005c | Password reset wrapper | Done | `/v1/auth/password-reset`, `.../confirm` |
| BL-005d | GDPR export/delete hooks | Done | `/v1/me/export`, `/v1/me/delete`, cancel + status, `004_gdpr_delete_requests.sql` |
| BL-007 | Leaderboard read API | Done | `/v1/leaderboards/boards`, `.../top` |

## Wave 2 — Write paths (staging only until BL-009)

| ID | Title | Status | Notes |
| --- | --- | --- | --- |
| BL-008 | Replay presigned upload | Done | `/v1/replays/*`, `003_storage_replays.sql`, quota + hash validation |
| BL-009 | Score submit + validation | Done | `POST .../scores`, HMAC score_hash, replay linkage |
| BL-010 | Cloud save revision API | Done | `GET/PUT /v1/save`, merge-preview, revision history |

## Wave 3 — Admin + ops

| ID | Title | Status |
| --- | --- | --- |
| BL-013a | Admin RBAC + audit | Done | `/v1/admin/*` read routes, `admin_auth.ts`, viewer RBAC |
| BL-013b | Admin console API | Done | Moderation mutations, audit log, `005_admin_moderation.sql` |
| BL-011b | Production ops gate checklist | Done | `docs/OPS_GATE.md`, `/v1/admin/ops/*`, public gate endpoint |
| BL-019 | Privacy/consent enforcement | Done | Consent version gate, legal config, GDPR audit events |
| BL-012 | Weekly board rotation | Done | `weekly_classic` alias, rotate admin route |
| BL-020 | Golden replay CI | Done | `tests/integration/golden_submit_test.ts` |

## Wave 4 — Web GUI (same repo)

| ID | Title | Status | Location |
| --- | --- | --- | --- |
| BL-021 | Player web portal | Done | `web/player/`, register/login/leaderboards |
| BL-013a/b GUI | Admin portal v1 | Partial | `web/admin/`, metrics/search/ban/audit/ops gate |
| BL-014 | Web replay viewer | Todo | Future page under `web/` |

Static assets served by `src/static_server.ts` before `/v1/*` routing. See `tests/unit/web_static_test.ts`.

## Client dependency (game repo)

| ID | Title | Status | Repo |
| --- | --- | --- | --- |
| BL-001 | MapFactory authoritative `map_id` | Todo | pinball-experience |

## Test coverage map

| Area | Tests |
| --- | --- |
| Health | `tests/unit/v1_api_test.ts` |
| Config / flags | `tests/unit/v1_api_test.ts` |
| Auth flow | `tests/unit/v1_api_test.ts`, `tests/unit/email_verification_test.ts`, `tests/unit/password_reset_test.ts` |
| GDPR (BL-005d) | `tests/unit/gdpr_test.ts` |
| Admin read (BL-013a) | `tests/unit/admin_test.ts` |
| Admin mutations (BL-013b) | `tests/unit/admin_mutations_test.ts` |
| Ops gate (BL-011b) | `tests/unit/ops_gate_test.ts` |
| Privacy (BL-019) | `tests/unit/privacy_consent_test.ts` |
| Weekly boards (BL-012) | `tests/unit/weekly_boards_test.ts` |
| Golden replay (BL-020) | `tests/integration/golden_submit_test.ts` |
| Web static (BL-021) | `tests/unit/web_static_test.ts` |
| Leaderboards | `tests/unit/v1_api_test.ts` |
| Rate limits | `tests/unit/v1_api_test.ts` |
| Replays (BL-008) | `tests/unit/replays_test.ts` |
| Scores (BL-009) | `tests/unit/scores_test.ts` |
| Cloud save (BL-010) | `tests/unit/save_test.ts` |
| E2E chain | `tests/integration/server_test.ts` |
