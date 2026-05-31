// Tiny, dependency-free validators. Each returns the trimmed value or an error
// string, so server actions and forms can share one source of truth.

export type Validated = { ok: true; value: string } | { ok: false; error: string };

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function validateEmail(input: FormDataEntryValue | null | undefined): Validated {
  const value = String(input ?? "")
    .trim()
    .toLowerCase();
  if (!value) return { ok: false, error: "Email is required." };
  if (!EMAIL_RE.test(value)) return { ok: false, error: "Enter a valid email address." };
  return { ok: true, value };
}

export function validatePassword(input: FormDataEntryValue | null | undefined): Validated {
  const value = String(input ?? "");
  if (!value) return { ok: false, error: "Password is required." };
  if (value.length < 8) return { ok: false, error: "Password must be at least 8 characters." };
  return { ok: true, value };
}

export function validateName(
  input: FormDataEntryValue | null | undefined,
  label = "Name",
): Validated {
  const value = String(input ?? "").trim();
  if (!value) return { ok: false, error: `${label} is required.` };
  if (value.length > 120) return { ok: false, error: `${label} must be 120 characters or fewer.` };
  return { ok: true, value };
}
