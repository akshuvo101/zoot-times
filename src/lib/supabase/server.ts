import { cookies } from "next/headers";

const ACCESS_COOKIE = "zt_admin_access";
const SUPABASE_URL = process.env.NEXT_PUBLIC_SUPABASE_URL?.replace(/\/$/, "");
const KEY = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

type AuthUser = { id: string; email?: string };
export type AdminSession = { accessToken: string; user: AuthUser };
const isGmailAddress = (email: string) => email.length <= 254 && /^[^\s@]+@gmail\.com$/i.test(email);

function config() {
  if (!SUPABASE_URL || !KEY) {
    throw new Error("Supabase is not configured. Set NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_ANON_KEY.");
  }
  return { url: SUPABASE_URL, key: KEY };
}

async function responseJson<T = Record<string, unknown>>(response: Response): Promise<T> {
  const body = await response.text();
  let data: unknown = {};
  if (body) {
    try {
      data = JSON.parse(body);
    } catch {
      throw new Error("Supabase returned an invalid response.");
    }
  }
  if (!response.ok) {
    throw new Error("Supabase authentication request failed.");
  }
  return data as T;
}

async function ownerProfileExists(accessToken: string, userId: string) {
  const { url, key } = config();
  const response = await fetch(
    `${url}/rest/v1/profiles?select=id&role=eq.owner&id=eq.${encodeURIComponent(userId)}`,
    { headers: { apikey: key, Authorization: `Bearer ${accessToken}` }, cache: "no-store" }
  );
  const records = await responseJson<{ id: string }[]>(response);
  return records.some((profile) => profile.id === userId);
}

export async function signInAdmin(email: string, password: string) {
  if (!isGmailAddress(email) || password.length === 0 || password.length > 256) {
    throw new Error("Enter a valid Gmail address and password.");
  }
  const { url, key } = config();
  const response = await fetch(`${url}/auth/v1/token?grant_type=password`, {
    method: "POST",
    headers: { "Content-Type": "application/json", apikey: key },
    body: JSON.stringify({ email, password }),
    cache: "no-store",
  });
  const data = await responseJson<{ user?: AuthUser; access_token?: string; expires_in?: number }>(response);
  const user = data.user as AuthUser | undefined;
  const accessToken = data.access_token;
  if (!user?.id || typeof accessToken !== "string" || !(await ownerProfileExists(accessToken, user.id))) {
    throw new Error("This account is not authorized as the store owner.");
  }

  const jar = await cookies();
  jar.set(ACCESS_COOKIE, accessToken, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    maxAge: Math.min(Number(data.expires_in) || 3600, 3600),
  });
  return user;
}

export async function getAdminSession(): Promise<AdminSession | null> {
  const accessToken = (await cookies()).get(ACCESS_COOKIE)?.value;
  if (!accessToken) return null;

  const { url, key } = config();
  const response = await fetch(`${url}/auth/v1/user`, {
    headers: { apikey: key, Authorization: `Bearer ${accessToken}` },
    cache: "no-store",
  });
  if (!response.ok) return null;
  const user = await response.json() as AuthUser;
  if (!user.id || !user.email || !isGmailAddress(user.email) || !(await ownerProfileExists(accessToken, user.id))) return null;
  return { accessToken, user };
}

export async function adminRequest(path: string, init: RequestInit = {}) {
  const session = await getAdminSession();
  if (!session) throw new Error("Your owner session has expired or is not authorized. Please sign in again.");
  const { url, key } = config();
  const headers = new Headers(init.headers);
  headers.set("apikey", key);
  headers.set("Authorization", `Bearer ${session.accessToken}`);
  headers.set("Content-Type", "application/json");
  headers.set("Prefer", "return=representation");
  const response = await fetch(`${url}/rest/v1/${path}`, {
    ...init,
    cache: "no-store",
    headers,
  });
  const body = await response.text();
  if (!response.ok) throw new Error(body || `Database request failed (${response.status}).`);
  if (!body) return null;
  try {
    return JSON.parse(body);
  } catch {
    throw new Error("Supabase returned an invalid database response.");
  }
}

export async function adminCount(path: string) {
  const session = await getAdminSession();
  if (!session) throw new Error("Your owner session has expired or is not authorized. Please sign in again.");
  const { url, key } = config();
  const response = await fetch(`${url}/rest/v1/${path}`, {
    method: "HEAD",
    headers: {
      apikey: key,
      Authorization: `Bearer ${session.accessToken}`,
      Prefer: "count=exact",
      Range: "0-0",
    },
    cache: "no-store",
  });
  if (!response.ok) throw new Error(`Could not count dashboard records (${response.status}).`);
  const total = response.headers.get("content-range")?.split("/").at(-1);
  if (!total || !/^\d+$/.test(total)) throw new Error("Supabase did not return an exact record count.");
  return Number(total);
}

export async function adminStorageRequest(path: string, init: RequestInit = {}): Promise<void> {
  const session = await getAdminSession();
  if (!session) throw new Error("Your owner session has expired or is not authorized. Please sign in again.");
  const { url, key } = config();
  const headers = new Headers(init.headers);
  headers.set("apikey", key);
  headers.set("Authorization", `Bearer ${session.accessToken}`);
  const response = await fetch(`${url}/storage/v1/${path}`, {
    ...init,
    cache: "no-store",
    headers,
  });
  if (!response.ok) {
    const body = await response.text();
    throw new Error(body || `Image storage request failed (${response.status}).`);
  }
}

export async function requestPasswordReset(email: string) {
  const { url, key } = config();
  const siteUrl = process.env.NEXT_PUBLIC_SITE_URL || "http://localhost:3000";
  const redirectTo = new URL("/admin/reset-password", siteUrl).toString();
  const response = await fetch(`${url}/auth/v1/recover`, {
    method: "POST",
    headers: { "Content-Type": "application/json", apikey: key },
    body: JSON.stringify({ email, redirect_to: redirectTo }),
    cache: "no-store",
  });
  if (!response.ok) throw new Error("Could not request a password reset. Check your Supabase Auth configuration.");
}

export async function signOutAdmin() {
  const jar = await cookies();
  const accessToken = jar.get(ACCESS_COOKIE)?.value;
  try {
    if (accessToken) {
      const { url, key } = config();
      const response = await fetch(`${url}/auth/v1/logout`, {
        method: "POST",
        headers: { apikey: key, Authorization: `Bearer ${accessToken}` },
        cache: "no-store",
      });
      if (!response.ok) throw new Error("Supabase could not revoke the owner session.");
    }
  } finally {
    jar.delete(ACCESS_COOKIE);
  }
}
