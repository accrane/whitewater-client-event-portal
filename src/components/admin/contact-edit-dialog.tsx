"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";

import { buttonClasses } from "@/components/ui/button";

// "Edit contact details": fixes a GHL contact's name, email or phone, e.g.
// an email mistyped on the inquiry form. The portal links events to GHL by
// id, so changing the email is safe. The form fills from GHL itself, not the
// card, so it never saves over a newer value.

export type EditedContact = {
  name: string | null;
  firstName: string | null;
  lastName: string | null;
  email: string | null;
  phone: string | null;
};

export function ContactEditDialog({
  contactId,
  eventId,
  onClose,
  onSaved,
}: {
  contactId: string;
  eventId?: string | null;
  onClose: () => void;
  onSaved: (contact: EditedContact | null) => void;
}) {
  const [form, setForm] = useState({ firstName: "", lastName: "", email: "", phone: "" });
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const res = await fetch(`/api/ghl/contacts/${encodeURIComponent(contactId)}/details`);
        const data = (await res.json()) as { contact?: EditedContact; error?: string };
        if (!res.ok || !data.contact) throw new Error(data.error || "Couldn't load the contact.");
        if (cancelled) return;
        setForm({
          firstName: data.contact.firstName ?? "",
          lastName: data.contact.lastName ?? "",
          email: data.contact.email ?? "",
          phone: data.contact.phone ?? "",
        });
      } catch (err) {
        if (!cancelled) setError(err instanceof Error ? err.message : "Couldn't load the contact.");
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [contactId]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !saving) onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [onClose, saving]);

  const save = async () => {
    setSaving(true);
    setError(null);
    try {
      const res = await fetch(`/api/ghl/contacts/${encodeURIComponent(contactId)}/details`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...form, eventId: eventId ?? undefined }),
      });
      const data = (await res.json()) as { contact?: EditedContact | null; error?: string };
      if (!res.ok) throw new Error(data.error || "Couldn't save the contact.");
      onSaved(data.contact ?? null);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Couldn't save the contact.");
      setSaving(false);
    }
  };

  const field = (key: keyof typeof form, label: string, type = "text", autoComplete = "off") => (
    <label className="block">
      <span className="text-xs font-semibold text-slate-600">{label}</span>
      <input
        autoComplete={autoComplete}
        className="mt-1 w-full rounded-md border border-slate-300 px-2.5 py-1.5 text-sm text-slate-900 disabled:bg-slate-50"
        disabled={loading || saving}
        onChange={(event) => setForm((current) => ({ ...current, [key]: event.target.value }))}
        type={type}
        value={form[key]}
      />
    </label>
  );

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      <button
        aria-label="Close"
        className="absolute inset-0 bg-slate-950/40"
        disabled={saving}
        onClick={onClose}
        type="button"
      />
      <form
        aria-labelledby="contact-edit-title"
        aria-modal="true"
        className="relative w-full max-w-md rounded-2xl bg-white p-5 shadow-2xl"
        onSubmit={(event) => {
          event.preventDefault();
          void save();
        }}
        role="dialog"
      >
        <h2 className="text-lg font-semibold text-slate-950" id="contact-edit-title">
          Edit contact details
        </h2>
        <p className="mt-1 text-sm text-slate-600">
          Saves to the contact in GoHighLevel. Use this to fix a mistyped email
          or phone. The event stays linked.
        </p>
        <div className="mt-4 grid gap-3 sm:grid-cols-2">
          {field("firstName", "First name")}
          {field("lastName", "Last name")}
        </div>
        <div className="mt-3 space-y-3">
          {field("email", "Email", "email")}
          {field("phone", "Phone", "tel")}
        </div>
        <p className="mt-2 text-xs text-slate-500">
          Leaving email or phone empty doesn&apos;t erase it. To remove one, do
          it in GoHighLevel.
        </p>
        {loading ? <p className="mt-3 text-sm text-slate-500">Loading from GoHighLevel…</p> : null}
        {error ? (
          <p className="mt-3 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-800">
            {error}
          </p>
        ) : null}
        <div className="mt-5 flex justify-end gap-2">
          <button
            className={buttonClasses("ghost")}
            disabled={saving}
            onClick={onClose}
            type="button"
          >
            Cancel
          </button>
          <button className={buttonClasses("primary")} disabled={loading || saving} type="submit">
            {saving ? "Saving…" : "Save"}
          </button>
        </div>
      </form>
    </div>
  );
}

// "Edit details" link under the primary contact on the event page. The page
// re-reads the contact from GHL on load, so a refresh shows the change.
export function ContactEditButton({
  contactId,
  eventId,
}: {
  contactId: string;
  eventId: string;
}) {
  const [open, setOpen] = useState(false);
  const router = useRouter();
  return (
    <>
      <button
        className="mt-1 text-xs font-semibold text-slate-600 underline-offset-2 hover:text-slate-950 hover:underline"
        onClick={() => setOpen(true)}
        type="button"
      >
        Edit contact details
      </button>
      {open ? (
        <ContactEditDialog
          contactId={contactId}
          eventId={eventId}
          onClose={() => setOpen(false)}
          onSaved={() => {
            setOpen(false);
            router.refresh();
          }}
        />
      ) : null}
    </>
  );
}
