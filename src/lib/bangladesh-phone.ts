export function normalizeBangladeshPhone(value: string): string | null {
  const trimmed = value.trim();
  if (!trimmed) return null;
  if (!/^(?:\+880|880|0)[\s-]?[0-9][0-9\s-]*[0-9]$/.test(trimmed)) {
    return null;
  }
  if (/[\r\n]/.test(trimmed)) return null;
  if (/[- ]{2,}|-[ -]|[ -]-/.test(trimmed)) return null;

  let digits = trimmed.replace(/[\s+-]/g, "");
  if (!digits) return null;

  const hasPlus = trimmed.startsWith("+");
  if (hasPlus && !digits.startsWith("880")) return null;
  if (digits.startsWith("880")) {
    digits = `0${digits.slice(3)}`;
  }

  if (!/^01[3-9]\d{8}$/.test(digits)) return null;
  return digits;
}

export function isValidBangladeshPhone(value: string) {
  return normalizeBangladeshPhone(value) !== null;
}
