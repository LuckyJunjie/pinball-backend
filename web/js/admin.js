import { api, getToken, hideError, setToken, showError } from "./api.js";

const authPanel = document.getElementById("auth-panel");
const adminPanel = document.getElementById("admin-panel");
const btnLogout = document.getElementById("btn-logout");
const loginError = document.getElementById("login-error");
const metricsError = document.getElementById("metrics-error");
const playersError = document.getElementById("players-error");
const auditError = document.getElementById("audit-error");
const opsError = document.getElementById("ops-error");

function showAuthed(show) {
  authPanel.classList.toggle("hidden", show);
  adminPanel.classList.toggle("hidden", !show);
  btnLogout.classList.toggle("hidden", !show);
}

function renderMetrics(data) {
  const el = document.getElementById("metrics");
  el.innerHTML = "";
  const items = [
    ["Users", data.total_users],
    ["Leaderboard entries", data.total_leaderboard_entries],
    ["Replays", data.total_replays],
    ["Pending GDPR deletes", data.pending_gdpr_deletions],
    ["Open abuse reports", data.open_abuse_reports],
  ];
  for (const [label, value] of items) {
    const div = document.createElement("div");
    div.className = "metric";
    div.innerHTML = `<div class="value">${value ?? "—"}</div><div class="label">${label}</div>`;
    el.appendChild(div);
  }
}

async function loadMetrics() {
  hideError(metricsError);
  const data = await api("/v1/admin/dashboard/metrics");
  renderMetrics(data);
}

async function searchPlayers() {
  hideError(playersError);
  const q = document.getElementById("player-query").value.trim();
  const data = await api(`/v1/admin/players?q=${encodeURIComponent(q)}&limit=20`);
  const tbody = document.getElementById("players-body");
  tbody.innerHTML = "";
  const players = data.players ?? [];
  for (const p of players) {
    const tr = document.createElement("tr");
    tr.innerHTML = `
      <td><code>${p.user_id?.slice(0, 8) ?? "—"}…</code></td>
      <td>${p.email ?? "—"}</td>
      <td>${p.display_name ?? "—"}</td>
      <td>${p.email_verified ? "verified" : "unverified"}</td>
      <td><button type="button" class="danger" data-ban="${p.user_id}">Ban</button></td>`;
    tbody.appendChild(tr);
  }
  document.getElementById("players-table").classList.toggle("hidden", players.length === 0);

  tbody.querySelectorAll("[data-ban]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      const userId = btn.getAttribute("data-ban");
      const reason = prompt("Ban reason (min 3 chars):")?.trim();
      if (!reason || reason.length < 3) return;
      try {
        await api(`/v1/admin/players/${encodeURIComponent(userId)}/ban`, {
          method: "POST",
          body: JSON.stringify({ banned: true, reason }),
        });
        await searchPlayers();
      } catch (err) {
        showError(playersError, err);
      }
    });
  });
}

async function loadAudit() {
  hideError(auditError);
  const data = await api("/v1/admin/audit-log?limit=30");
  const tbody = document.getElementById("audit-body");
  tbody.innerHTML = "";
  for (const row of data.entries ?? []) {
    const tr = document.createElement("tr");
    const when = row.created_at ? new Date(row.created_at).toLocaleString() : "—";
    tr.innerHTML = `
      <td>${when}</td>
      <td>${row.admin_id?.slice(0, 8) ?? "—"}…</td>
      <td>${row.action ?? "—"}</td>
      <td>${row.target_type ?? ""} ${row.target_id ?? ""}</td>`;
    tbody.appendChild(tr);
  }
  document.getElementById("audit-table").classList.toggle("hidden", (data.entries ?? []).length === 0);
}

async function checkOpsGate() {
  hideError(opsError);
  const data = await api("/v1/ops/public-launch-gate");
  const el = document.getElementById("ops-status");
  el.textContent = data.public_launch_ready
    ? "Public launch gate: READY"
    : `Not ready: ${(data.blockers ?? []).join(", ") || "unknown"}`;
}

async function initSession() {
  if (!getToken()) {
    showAuthed(false);
    return;
  }
  try {
    await api("/v1/admin/dashboard/metrics");
    showAuthed(true);
    await loadMetrics();
  } catch {
    setToken(null);
    showAuthed(false);
  }
}

document.getElementById("btn-login").addEventListener("click", async () => {
  hideError(loginError);
  try {
    const data = await api("/v1/auth/login", {
      method: "POST",
      body: JSON.stringify({
        email: document.getElementById("login-email").value.trim(),
        password: document.getElementById("login-password").value,
      }),
    });
    setToken(data.session.access_token);
    await initSession();
  } catch (err) {
    showError(loginError, err);
  }
});

document.getElementById("btn-refresh-metrics").addEventListener("click", async () => {
  try {
    await loadMetrics();
  } catch (err) {
    showError(metricsError, err);
  }
});

document.getElementById("btn-search-players").addEventListener("click", async () => {
  try {
    await searchPlayers();
  } catch (err) {
    showError(playersError, err);
  }
});

document.getElementById("btn-load-audit").addEventListener("click", async () => {
  try {
    await loadAudit();
  } catch (err) {
    showError(auditError, err);
  }
});

document.getElementById("btn-ops-check").addEventListener("click", async () => {
  try {
    await checkOpsGate();
  } catch (err) {
    showError(opsError, err);
  }
});

btnLogout.addEventListener("click", () => {
  setToken(null);
  showAuthed(false);
});

initSession();
