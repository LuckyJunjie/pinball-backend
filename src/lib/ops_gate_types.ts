export interface OpsGateItem {
  id: string;
  label: string;
  required: boolean;
  completed: boolean;
  completed_at: string | null;
  completed_by: string | null;
  notes: string | null;
}

export interface OpsReadinessResponse {
  public_launch_ready: boolean;
  checklist: OpsGateItem[];
  blockers: string[];
}

export const DEFAULT_OPS_GATE_CHECKLIST: OpsGateItem[] = [
  {
    id: "backups_verified",
    label: "Automated backups verified",
    required: true,
    completed: false,
    completed_at: null,
    completed_by: null,
    notes: null,
  },
  {
    id: "restore_drill",
    label: "Monthly restore drill completed",
    required: true,
    completed: false,
    completed_at: null,
    completed_by: null,
    notes: null,
  },
  {
    id: "alerts_configured",
    label: "Alert rules live (5xx, backup failure, storage 80%)",
    required: true,
    completed: false,
    completed_at: null,
    completed_by: null,
    notes: null,
  },
  {
    id: "audit_log_enforced",
    label: "Audit log enforced on admin mutations",
    required: true,
    completed: true,
    completed_at: null,
    completed_by: null,
    notes: "Shipped with BL-013b",
  },
  {
    id: "privacy_export_delete",
    label: "Privacy export/delete API live",
    required: true,
    completed: true,
    completed_at: null,
    completed_by: null,
    notes: "Shipped with BL-005d",
  },
  {
    id: "golden_replay_e2e",
    label: "Golden replay online E2E green",
    required: true,
    completed: false,
    completed_at: null,
    completed_by: null,
    notes: null,
  },
  {
    id: "ops_sign_off",
    label: "Ops sign-off recorded for public write flags",
    required: true,
    completed: false,
    completed_at: null,
    completed_by: null,
    notes: null,
  },
];

export function evaluateOpsReadiness(checklist: OpsGateItem[]): OpsReadinessResponse {
  const blockers = checklist
    .filter((item) => item.required && !item.completed)
    .map((item) => item.id);
  return {
    public_launch_ready: blockers.length === 0,
    checklist,
    blockers,
  };
}
