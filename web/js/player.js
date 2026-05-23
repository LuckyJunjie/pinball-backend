import { api, formatScore, getToken, hideError, setToken, showError } from "./api.js";

const authPanel = document.getElementById("auth-panel");
const playerPanel = document.getElementById("player-panel");
const btnLogout = document.getElementById("btn-logout");
const loginError = document.getElementById("login-error");
const registerError = document.getElementById("register-error");
const boardsError = document.getElementById("boards-error");
const profileInfo = document.getElementById("profile-info");
const boardSelect = document.getElementById("board-select");
const leaderboardTable = document.getElementById("leaderboard-table");
const leaderboardBody = document.getElementById("leaderboard-body");

function showAuthed(show) {
  authPanel.classList.toggle("hidden", show);
  playerPanel.classList.toggle("hidden", !show);
  btnLogout.classList.toggle("hidden", !show);
}

async function loadProfile() {
  const me = await api("/v1/auth/me");
  const name = me.profile?.display_name ?? me.user.email;
  profileInfo.textContent = `${name} (${me.user.email})`;
}

async function loadBoards() {
  hideError(boardsError);
  const data = await api("/v1/leaderboards/boards");
  boardSelect.innerHTML = "";
  for (const board of data.boards ?? []) {
    const opt = document.createElement("option");
    opt.value = board.id;
    opt.textContent = `${board.name} (${board.id})`;
    boardSelect.appendChild(opt);
  }
}

async function loadLeaderboard() {
  hideError(boardsError);
  const boardId = boardSelect.value;
  if (!boardId) return;
  const data = await api(`/v1/leaderboards/boards/${encodeURIComponent(boardId)}/top?limit=25`);
  leaderboardBody.innerHTML = "";
  const entries = data.entries ?? [];
  entries.forEach((entry, i) => {
    const tr = document.createElement("tr");
    const when = entry.submitted_at ? new Date(entry.submitted_at).toLocaleString() : "—";
    tr.innerHTML = `
      <td>${entry.rank ?? i + 1}</td>
      <td>${entry.initials ?? "—"}</td>
      <td>${formatScore(entry.score)}</td>
      <td>${when}</td>`;
    leaderboardBody.appendChild(tr);
  });
  leaderboardTable.classList.toggle("hidden", entries.length === 0);
}

async function initSession() {
  if (!getToken()) {
    showAuthed(false);
    return;
  }
  try {
    await loadProfile();
    await loadBoards();
    showAuthed(true);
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

document.getElementById("btn-register").addEventListener("click", async () => {
  hideError(registerError);
  try {
    const config = await api("/v1/config/public");
    const data = await api("/v1/auth/register", {
      method: "POST",
      body: JSON.stringify({
        email: document.getElementById("reg-email").value.trim(),
        password: document.getElementById("reg-password").value,
        display_name: document.getElementById("reg-display").value.trim() || "Player",
        tos_version: config.legal.current_tos_version,
        privacy_version: config.legal.current_privacy_version,
      }),
    });
    setToken(data.session.access_token);
    await initSession();
  } catch (err) {
    showError(registerError, err);
  }
});

document.getElementById("btn-load-board").addEventListener("click", async () => {
  try {
    await loadLeaderboard();
  } catch (err) {
    showError(boardsError, err);
  }
});

btnLogout.addEventListener("click", () => {
  setToken(null);
  showAuthed(false);
});

initSession();
