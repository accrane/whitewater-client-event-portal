// The From line for an email sent from the conversations drawer, so the
// client sees the person who sent it. Without one GHL picks the sender
// itself, which is not the person signed in to the portal.

export type EmailSender = { name: string | null; email: string | null };

const ADDRESS = /^[^\s@<>"]+@[^\s@<>"]+\.[^\s@<>"]+$/;

// "Name <address>", or the bare address when there is no usable name.
// Null when there is no valid address: the send then goes out with GHL's
// default sender.
export function formatEmailFrom(sender: EmailSender | null): string | null {
  const email = sender?.email?.trim() ?? "";
  if (!ADDRESS.test(email)) return null;

  // Characters that would break the header, or end the name early.
  const name = (sender?.name ?? "")
    .replace(/[\r\n<>"\\]/g, " ")
    .replace(/\s+/g, " ")
    .trim();

  // listGhlUsers falls back to the email (then the id) for a nameless user.
  if (!name || name.includes("@")) return email;

  return `${name} <${email}>`;
}
