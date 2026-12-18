"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";

import {
  markClientChecklistSectionReadyForToken,
  submitClientFacilitatorForToken,
  submitClientVendorForToken,
  uploadClientFileForToken,
} from "@/lib/client/portal";
import { ClientUploadRejectedError } from "@/lib/client/uploads";

export async function markChecklistSectionReadyAction(formData: FormData) {
  const token = String(formData.get("token") || "").trim();
  const sectionId = String(formData.get("sectionId") || "").trim();

  if (!token) {
    throw new Error("Unable to update checklist section: missing portal token");
  }

  if (!sectionId) {
    throw new Error("Unable to update checklist section: missing section ID");
  }

  await markClientChecklistSectionReadyForToken({ sectionId, token });

  revalidatePath(`/e/${token}`);
  redirect(`/e/${encodeURIComponent(token)}?checklist=received`);
}

export async function submitVendorAction(formData: FormData) {
  const token = String(formData.get("token") || "").trim();

  if (!token) {
    throw new Error("Unable to submit vendor: missing portal token");
  }

  await submitClientVendorForToken({
    token,
    vendor: {
      companyName: String(formData.get("companyName") || ""),
      contactName: String(formData.get("contactName") || ""),
      email: String(formData.get("email") || ""),
      notes: String(formData.get("notes") || ""),
      phone: String(formData.get("phone") || ""),
      vendorType: String(formData.get("vendorType") || ""),
    },
  });

  revalidatePath(`/e/${token}`);
  redirect(`/e/${encodeURIComponent(token)}?vendor=received`);
}

export async function submitFacilitatorAction(formData: FormData) {
  const token = String(formData.get("token") || "").trim();

  if (!token) {
    throw new Error("Unable to submit facilitator: missing portal token");
  }

  await submitClientFacilitatorForToken({
    token,
    facilitator: {
      name: String(formData.get("name") || ""),
      email: String(formData.get("email") || ""),
      phone: String(formData.get("phone") || ""),
      sameAsContact: formData.get("sameAsContact") === "on",
    },
  });

  revalidatePath(`/e/${token}`);
  redirect(`/e/${encodeURIComponent(token)}?facilitator=received`);
}

export async function uploadFileAction(formData: FormData) {
  const token = String(formData.get("token") || "").trim();
  const file = formData.get("file");

  if (!token) {
    throw new Error("Unable to upload file: missing portal token");
  }

  if (!(file instanceof File)) {
    throw new Error("Unable to upload file: missing file");
  }

  try {
    await uploadClientFileForToken({ file, token });
  } catch (error) {
    // Wrong type, too large, or the event's upload allowance is used up:
    // say so on the page instead of an error screen.
    if (error instanceof ClientUploadRejectedError) {
      redirect(
        `/e/${encodeURIComponent(token)}?upload=rejected-${error.reason}`,
      );
    }
    throw error;
  }

  revalidatePath(`/e/${token}`);
  redirect(`/e/${encodeURIComponent(token)}?upload=received`);
}
