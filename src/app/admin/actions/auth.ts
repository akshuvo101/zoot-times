"use server";
import { redirect } from "next/navigation";
import { requestPasswordReset, signInAdmin, signOutAdmin } from "@/lib/supabase/server";

const isGmailAddress = (email: string) => email.length <= 254 && /^[^\s@]+@gmail\.com$/i.test(email);

export async function loginAction(formData: FormData) {
  const email = String(formData.get("email") || "").trim().toLowerCase();
  const password = String(formData.get("password") || "");
  if (!isGmailAddress(email) || !password || password.length > 256) redirect("/admin/login?error=unauthorized");
  try { await signInAdmin(email, password); } catch { redirect("/admin/login?error=unauthorized"); }
  redirect("/admin");
}
export async function forgotPasswordAction(formData: FormData) {
  const email = String(formData.get("email") || "").trim().toLowerCase();
  if (!isGmailAddress(email)) redirect("/admin/login?error=reset");
  try {
    await requestPasswordReset(email);
  } catch {
    redirect("/admin/login?error=reset");
  }
  redirect("/admin/login?reset=sent");
}
export async function logoutAction() { await signOutAdmin(); redirect("/"); }
