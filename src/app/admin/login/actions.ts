"use server";

import { redirect } from "next/navigation";

import { getUserRole } from "@/lib/admin/roles";
import { sendPasswordResetEmail } from "@/lib/admin/users";
import { getPortalOrigin } from "@/lib/http/request-origin";
import {
  clearRateLimitForEmail,
  isRateLimited,
  rateLimitSubject,
  recordRateLimitedAttempt,
} from "@/lib/security/rate-limit";
import {
  LOGIN_POLICY,
  PASSWORD_RESET_POLICY,
} from "@/lib/security/rate-limit-rules";
import { createServerSupabaseClient } from "@/lib/supabase/server";

export async function loginAction(formData: FormData) {
  const email = String(formData.get("email") || "").trim();
  const password = String(formData.get("password") || "");
  const next = String(formData.get("next") || "/admin");

  if (!email || !password) {
    redirect("/admin/login?error=missing-fields");
  }

  // Sign-in runs here, so Supabase only sees Vercel's address: the app
  // throttles wrong passwords itself (rate-limit-rules.ts LOGIN_POLICY).
  // Checked before the password, so a blocked caller learns nothing more.
  const subject = await rateLimitSubject(email);
  if (await isRateLimited(LOGIN_POLICY, subject)) {
    redirect("/admin/login?error=too-many-attempts");
  }

  const supabase = await createServerSupabaseClient();
  const { data, error } = await supabase.auth.signInWithPassword({
    email,
    password,
  });

  if (error) {
    await recordRateLimitedAttempt(LOGIN_POLICY, subject);
    redirect("/admin/login?error=invalid-login");
  }

  await clearRateLimitForEmail(LOGIN_POLICY, email);

  // A valid password isn't enough: the account needs a portal role.
  if (!getUserRole(data.user)) {
    await supabase.auth.signOut();
    redirect("/admin/login?error=no-access");
  }

  redirect(next.startsWith("/admin") ? next : "/admin");
}

export async function forgotPasswordAction(formData: FormData) {
  const email = String(formData.get("email") || "").trim();

  if (!email) {
    redirect("/admin/login?view=forgot&error=missing-email");
  }

  // Every request counts, account or not, so the throttle can't be used to
  // find out which emails exist.
  const subject = await rateLimitSubject(email);
  if (await recordRateLimitedAttempt(PASSWORD_RESET_POLICY, subject)) {
    redirect("/admin/login?view=forgot&error=too-many-attempts");
  }

  try {
    // The link's domain comes from configuration, never the request's Host.
    await sendPasswordResetEmail(email, getPortalOrigin());
  } catch (error) {
    console.error(
      "Failed sending password reset email",
      error instanceof Error ? error.message : error,
    );
    // Fall through to the same confirmation — don't reveal which emails exist.
  }

  redirect("/admin/login?view=forgot&sent=1");
}
