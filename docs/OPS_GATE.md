# Production ops gate (BL-011b)

Public leaderboard **write** and replay **upload** must stay disabled until this checklist is green in production.

## Checklist API

| Method | Path | Role | Purpose |
| --- | --- | --- | --- |
| GET | `/v1/admin/ops/readiness` | viewer+ | Full checklist + `public_launch_ready` |
| POST | `/v1/admin/ops/checklist/{itemId}/complete` | liveops | Mark item complete (audit logged) |
| POST | `/v1/admin/ops/checklist/{itemId}/reset` | super_admin | Reset item (audit logged) |
| GET | `/v1/ops/public-launch-gate` | public | Read-only gate status for CI |

## Launch procedure

1. Complete all required checklist items via admin API or direct `server_config.ops_gate_checklist` update on staging.
2. Run `./ci/run_tests.sh` and golden replay E2E (BL-020).
3. Record ops sign-off item (`ops_sign_off`).
4. Only then enable `leaderboard_submit_enabled` and `replay_upload_enabled` in production.

## Required items

See `DEFAULT_OPS_GATE_CHECKLIST` in `src/lib/ops_gate_types.ts`.

Items marked complete at scaffold time reflect shipped backend capabilities (audit log, GDPR API). Ops must still verify backups, restore drills, alerts, golden E2E, and sign-off in each environment.
