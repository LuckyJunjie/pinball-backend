export interface PasswordResetRequestInput {
  email: string;
}

export interface PasswordResetConfirmInput {
  access_token: string;
  refresh_token: string;
  new_password: string;
}

export interface PasswordResetResponse {
  ok: true;
  message: string;
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

export function validatePasswordResetEmail(email: string | undefined): string {
  if (!email) {
    throw new Error("invalid_body");
  }
  const normalized = normalizeEmail(email);
  if (!EMAIL_RE.test(normalized)) {
    throw new Error("invalid_email");
  }
  return normalized;
}

export function validateNewPassword(password: string | undefined): string {
  if (!password || password.length < 8) {
    throw new Error("weak_password");
  }
  return password;
}
