const TOKEN_KEY = "pinball_access_token";

export function getToken() {
  return localStorage.getItem(TOKEN_KEY);
}

export function setToken(token) {
  if (token) localStorage.setItem(TOKEN_KEY, token);
  else localStorage.removeItem(TOKEN_KEY);
}

export async function api(path, options = {}) {
  const headers = { ...(options.headers ?? {}) };
  if (!headers["content-type"] && options.body) {
    headers["content-type"] = "application/json";
  }
  const token = getToken();
  if (token) headers.authorization = `Bearer ${token}`;

  const res = await fetch(path, { ...options, headers });
  let data = null;
  const text = await res.text();
  if (text) {
    try {
      data = JSON.parse(text);
    } catch {
      data = { raw: text };
    }
  }
  if (!res.ok) {
    const err = new Error(data?.error?.message ?? res.statusText);
    err.status = res.status;
    err.code = data?.error?.code;
    err.body = data;
    throw err;
  }
  return data;
}

export function formatScore(n) {
  return Number(n).toLocaleString();
}

export function showError(el, err) {
  el.textContent = err?.message ?? String(err);
  el.hidden = false;
}

export function hideError(el) {
  el.hidden = true;
  el.textContent = "";
}
