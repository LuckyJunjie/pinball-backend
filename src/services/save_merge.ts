import type { SaveMergePreviewResponse } from "../lib/save_types.ts";

function asRecord(value: unknown): Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value)
    ? value as Record<string, unknown>
    : {};
}

function asNumber(value: unknown, fallback = 0): number {
  return typeof value === "number" && Number.isFinite(value) ? value : fallback;
}

/** Advisory merge per server-design §4.4.4 */
export function mergeSavePreview(
  localSave: Record<string, unknown>,
  remoteSave: Record<string, unknown>,
): SaveMergePreviewResponse {
  const notes: string[] = [];
  const merged: Record<string, unknown> = { ...remoteSave, ...localSave };

  const localCoins = asNumber(localSave.coins);
  const remoteCoins = asNumber(remoteSave.coins);
  merged.coins = Math.max(localCoins, remoteCoins);
  if (localCoins !== remoteCoins) {
    notes.push(`coins merged with max(local=${localCoins}, remote=${remoteCoins})`);
  }

  merged.upgrades = mergeUpgrades(
    asRecord(localSave.upgrades),
    asRecord(remoteSave.upgrades),
    notes,
  );
  merged.level_progress = mergeLevelProgress(
    asRecord(localSave.level_progress),
    asRecord(remoteSave.level_progress),
    notes,
  );
  merged.purchased_characters = mergeStringSet(
    localSave.purchased_characters,
    remoteSave.purchased_characters,
    notes,
    "purchased_characters",
  );

  for (const key of ["show_ball_ghost_path", "sound_enabled", "music_enabled"]) {
    if (key in localSave) {
      merged[key] = localSave[key];
      notes.push(`${key}: local device wins`);
    }
  }

  return { merged_save: merged, notes };
}

function mergeUpgrades(
  local: Record<string, unknown>,
  remote: Record<string, unknown>,
  notes: string[],
): Record<string, unknown> {
  const keys = new Set([...Object.keys(local), ...Object.keys(remote)]);
  const merged: Record<string, unknown> = {};
  for (const key of keys) {
    merged[key] = Math.max(asNumber(local[key]), asNumber(remote[key]));
  }
  notes.push("upgrades merged per-key with max(level)");
  return merged;
}

function mergeLevelProgress(
  local: Record<string, unknown>,
  remote: Record<string, unknown>,
  notes: string[],
): Record<string, unknown> {
  const keys = new Set([...Object.keys(local), ...Object.keys(remote)]);
  const merged: Record<string, unknown> = {};
  for (const key of keys) {
    const localLevel = asRecord(local[key]);
    const remoteLevel = asRecord(remote[key]);
    merged[key] = {
      completed: Boolean(localLevel.completed) || Boolean(remoteLevel.completed),
      high_score: Math.max(asNumber(localLevel.high_score), asNumber(remoteLevel.high_score)),
      stars: Math.max(asNumber(localLevel.stars), asNumber(remoteLevel.stars)),
    };
  }
  notes.push("level_progress merged: completed=OR, high_score=max, stars=max");
  return merged;
}

function mergeStringSet(
  localValue: unknown,
  remoteValue: unknown,
  notes: string[],
  label: string,
): string[] {
  const local = Array.isArray(localValue) ? localValue.filter((v) => typeof v === "string") as string[] : [];
  const remote = Array.isArray(remoteValue) ? remoteValue.filter((v) => typeof v === "string") as string[] : [];
  notes.push(`${label} merged as set union`);
  return [...new Set([...remote, ...local])];
}
