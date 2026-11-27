"use client";

import Link from "next/link";
import { useState, type FormEvent } from "react";

export default function ResetPasswordForm() {
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    setMessage("");
    const form = new FormData(event.currentTarget);
    const password = String(form.get("password") || "");
    const confirmation = String(form.get("confirmPassword") || "");
    const recovery = new URLSearchParams(window.location.hash.slice(1));
    const token = recovery.get("access_token");
    const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
    const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

    if (recovery.get("type") !== "recovery" || !token || !supabaseUrl || !anonKey) {
      setError("This reset link is invalid or expired. Request another password reset.");
      return;
    }
    if (password.length < 10 || password !== confirmation) {
      setError("Use at least 10 characters and make sure both password fields match.");
      return;
    }

    try {
      const response = await fetch(`${supabaseUrl.replace(/\/$/, "")}/auth/v1/user`, {
        method: "PUT",
        headers: {
          apikey: anonKey,
          Authorization: `Bearer ${token}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ password }),
      });
      if (!response.ok) {
        setError("The password could not be updated. Request a fresh reset link and try again.");
        return;
      }
    } catch {
      setError("Could not reach Supabase. Check your connection and try again.");
      return;
    }
    window.history.replaceState(null, "", window.location.pathname);
    setMessage("Your password was updated.");
  }

  return (
    <div className="w-full max-w-md border border-[#273444] bg-[#151E29] p-7 shadow-xl md:p-10">
      <p className="section-label">ACCOUNT RECOVERY</p>
      <h1 className="mt-3 font-serif text-4xl">Set a new <span className="italic gold-text">password</span></h1>
      <p className="mt-3 text-sm leading-6 text-[#94A3B8]">Choose a strong password with at least 10 characters.</p>
      <form onSubmit={submit} className="mt-7 space-y-5">
        <label className="block text-xs text-[#94A3B8]">New password<input name="password" type="password" minLength={10} required autoComplete="new-password" className="admin-field mt-2"/></label>
        <label className="block text-xs text-[#94A3B8]">Confirm new password<input name="confirmPassword" type="password" minLength={10} required autoComplete="new-password" className="admin-field mt-2"/></label>
        <button className="gold-button w-full">UPDATE PASSWORD</button>
      </form>
      {error && <p role="alert" className="mt-5 text-sm text-red-300">{error}</p>}
      {message && <p role="status" className="mt-5 text-sm text-emerald-300">{message} <Link href="/admin/login?reset=complete" className="underline">Return to sign in</Link></p>}
    </div>
  );
}
