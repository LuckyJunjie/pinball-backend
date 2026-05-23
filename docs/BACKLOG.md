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
| BL-005b | Email verification flow | Todo | — |
| BL-005c | Password reset | Todo | — |
| BL-005d | GDPR export/delete hooks | Todo | — |
| BL-007 | Leaderboard read API | Done | `/v1/leaderboards/boards`, `.../top` |

## Wave 2 — Write paths (staging only until BL-009)

| ID | Title | Status | Notes |
| --- | --- | --- | --- |
| BL-008 | Replay presigned upload | Todo | Requires Storage bucket + `replay_upload_enabled` |
| BL-009 | Score submit + validation | Todo | Launch gate with BL-011b, BL-019 |
| BL-010 | Cloud save revision API | Todo | `player_saves`, etag conflict |

## Wave 3 — Admin + ops

| ID | Title | Status |
| --- | --- | --- |
| BL-013a | Admin RBAC + audit | Todo |
| BL-013b | Admin console API | Todo |
| BL-011b | Production ops gate checklist | Todo |
| BL-019 | Privacy/consent enforcement | Todo |
| BL-020 | Golden replay CI | Todo |

## Client dependency (game repo)

| ID | Title | Status | Repo |
| --- | --- | --- | --- |
| BL-001 | MapFactory authoritative `map_id` | Todo | pinball-experience |

## Test coverage map

| Area | Tests |
| --- | --- |
| Health | `tests/unit/v1_api_test.ts` |
| Config / flags | `tests/unit/v1_api_test.ts` |
| Auth flow | `tests/unit/v1_api_test.ts` |
| Leaderboards | `tests/unit/v1_api_test.ts` |
| Rate limits | `tests/unit/v1_api_test.ts` |
| E2E chain | `tests/integration/server_test.ts` |
