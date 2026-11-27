const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

export class SupabaseRequestError extends Error {
  constructor(message: string, readonly code?: string) {
    super(message);
    this.name = "SupabaseRequestError";
  }
}

export function isSupabaseConfigured() {
  if (!url && !key) return false;
  if (!url || !key) {
    throw new Error("Supabase configuration is incomplete. Set both NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_ANON_KEY.");
  }
  return true;
}

export async function publicRequest<T>(path: string): Promise<T> {
  if (!url || !key) {
    throw new Error("Supabase is not configured. Set NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_ANON_KEY.");
  }

  const response = await fetch(`${url.replace(/\/$/, "")}/rest/v1/${path}`, {
    headers: { apikey: key },
    cache: "no-store",
  });
  const body = await response.text();
  if (!response.ok) {
    let message = `Supabase catalogue request failed (${response.status}).`;
    let code: string | undefined;
    try {
      const error = JSON.parse(body) as { message?: string; code?: string };
      message = error.message || message;
      code = error.code;
    } catch {
      if (body) message = body;
    }
    throw new SupabaseRequestError(message, code);
  }
  if (!body) return [] as T;
  try {
    return JSON.parse(body) as T;
  } catch {
    throw new Error("Supabase returned an invalid catalogue response.");
  }
}
