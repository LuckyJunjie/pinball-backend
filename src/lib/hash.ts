export async function sha256Hex(data: Uint8Array): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", data);
  return [...new Uint8Array(digest)]
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

export function isValidSha256Hex(value: string): boolean {
  return /^[a-f0-9]{64}$/i.test(value);
}

export interface ScoreHashFields {
  run_id: string;
  replay_id: string;
  score: number;
  map_id: string;
  mode: string;
}

/** HMAC-SHA256 over canonical JSON field order (server-design §4.6 / open Q5). */
export async function computeScoreHash(pepper: string, fields: ScoreHashFields): Promise<string> {
  const canonical = JSON.stringify({
    map_id: fields.map_id,
    mode: fields.mode,
    replay_id: fields.replay_id,
    run_id: fields.run_id,
    score: fields.score,
  });
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(pepper),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const signature = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(canonical));
  return [...new Uint8Array(signature)]
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

export function normalizeScoreHash(value: string): string {
  return value.replace(/^hmac-sha256:/i, "").replace(/^sha256:/i, "").toLowerCase();
}
