"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";

import { mergeCompany, unmergeCompany } from "@/lib/admin/company-merges";
import { requireAdminUser } from "@/lib/admin/users";

const COMPANIES_PATH = "/admin/companies";

function companyPath(id: string): string {
  return `${COMPANIES_PATH}/${encodeURIComponent(id)}`;
}

function returnPath(formData: FormData): string {
  const returnTo = String(formData.get("returnTo") || "");
  return returnTo.startsWith(`${COMPANIES_PATH}/`) ? returnTo : COMPANIES_PATH;
}

function withMessage(path: string, key: "notice" | "error", message: string): string {
  return `${path}?${key}=${encodeURIComponent(message)}`;
}

// Merges a GoHighLevel-only company into another company, then opens the
// company it was merged into.
export async function mergeCompanyAction(formData: FormData) {
  const { user } = await requireAdminUser();
  const fromKey = String(formData.get("fromKey") || "");
  const intoKey = String(formData.get("intoKey") || "");
  const fromName = String(formData.get("fromName") || "The company");

  let targetId: string;
  try {
    targetId = await mergeCompany(fromKey, intoKey, user.email ?? null);
  } catch (error) {
    redirect(
      withMessage(
        returnPath(formData),
        "error",
        error instanceof Error ? error.message : "Merge failed.",
      ),
    );
  }

  revalidatePath(COMPANIES_PATH, "layout");
  redirect(withMessage(companyPath(targetId), "notice", `${fromName} merged into this company.`));
}

// Undoes a merge; the name is listed as its own company again.
export async function unmergeCompanyAction(formData: FormData) {
  await requireAdminUser();
  const fromKey = String(formData.get("fromKey") || "");
  const fromName = String(formData.get("fromName") || "The name");

  try {
    await unmergeCompany(fromKey);
  } catch (error) {
    redirect(
      withMessage(
        returnPath(formData),
        "error",
        error instanceof Error ? error.message : "Undo failed.",
      ),
    );
  }

  revalidatePath(COMPANIES_PATH, "layout");
  redirect(
    withMessage(returnPath(formData), "notice", `${fromName} is its own company again.`),
  );
}
