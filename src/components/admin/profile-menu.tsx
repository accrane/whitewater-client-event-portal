"use client";

import { useCallback, useEffect, useRef, useState } from "react";

import { logoutAction } from "@/app/admin/actions";
import { useNotifications } from "@/components/admin/notifications";
import { Icon } from "@/components/ui/icon";
import { profileInitials } from "@/lib/admin/notification-rules";
import type { PortalRole } from "@/lib/admin/roles";
import { useDismiss } from "@/lib/use-dismiss";
import { useLocalStorageValue } from "@/lib/use-local-storage";

const ROLE_LABELS: Record<PortalRole, string> = {
  admin: "Manager",
  coordinator: "Coordinator",
};

// Round button with the signed-in person's initials; who they are and Sign
// out are inside. The name is their GoHighLevel user's, which arrives with
// the notifications, so it is remembered per login to be there at once on
// the next page. Until then the initials come from the email.
export function ProfileMenu({ email, role }: { email: string; role: PortalRole }) {
  const { name: loadedName } = useNotifications();
  const [savedName, saveName] = useLocalStorageValue(`admin-profile-name:${email}`, "");
  useEffect(() => {
    if (loadedName && loadedName !== savedName) saveName(loadedName);
  }, [loadedName, savedName, saveName]);
  const name = loadedName ?? (savedName || null);

  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const close = useCallback(() => setOpen(false), []);
  useDismiss(rootRef, open, close);

  return (
    <div className="relative" ref={rootRef}>
      <button
        aria-expanded={open}
        aria-haspopup="true"
        aria-label={`Account: ${name ?? email}`}
        className="flex h-8 w-8 items-center justify-center rounded-full bg-[var(--avatar)] text-xs font-semibold text-[var(--avatar-foreground)] transition hover:opacity-90"
        onClick={() => setOpen(!open)}
        title={name ?? email}
        type="button"
      >
        {profileInitials(name, email)}
      </button>
      {open ? (
        <div className="absolute right-0 top-full z-40 mt-1.5 w-64 rounded-lg border border-slate-200 bg-white shadow-xl">
          <div className="border-b border-slate-200 px-4 py-3">
            {name ? (
              <p className="truncate text-sm font-semibold text-slate-950">{name}</p>
            ) : null}
            <p className="truncate text-xs text-slate-500" title={email}>
              {email}
            </p>
            <p className="mt-1 text-xs text-slate-500">{ROLE_LABELS[role]}</p>
          </div>
          <form action={logoutAction} className="p-1">
            <button
              className="flex w-full items-center gap-2 rounded-md px-3 py-2 text-left text-sm text-slate-700 transition hover:bg-slate-100 hover:text-slate-950"
              type="submit"
            >
              <Icon className="h-4 w-4 shrink-0">
                <path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4" />
                <path d="m16 17 5-5-5-5" />
                <path d="M21 12H9" />
              </Icon>
              Sign out
            </button>
          </form>
        </div>
      ) : null}
    </div>
  );
}
