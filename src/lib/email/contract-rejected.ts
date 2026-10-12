// "A manager rejected your contract" email content. Kept free of runtime
// imports so the template can be exercised directly in tests.

export type ContractRejectedEmailInput = {
  coordinatorName: string | null;
  contractName: string;
  eventName: string;
  // Who rejected it in PandaDoc (name, else email), or null when unknown.
  rejectedBy: string | null;
  // The approver's note; null when they left it blank.
  notes: string | null;
  // Absolute link to the event's Contracts tab.
  contractsUrl: string;
};

export type ContractRejectedEmail = {
  subject: string;
  html: string;
  text: string;
};

export function buildContractRejectedEmail(
  input: ContractRejectedEmailInput,
): ContractRejectedEmail {
  const firstName = input.coordinatorName?.trim().split(/\s+/)[0] || null;
  const by = input.rejectedBy ? ` by ${input.rejectedBy}` : "";
  const subject = `Contract needs changes: ${input.contractName} (${input.eventName})`;
  const notes = input.notes?.trim() || null;

  const text = [
    `Hi${firstName ? ` ${firstName}` : ""},`,
    "",
    `${input.contractName} for ${input.eventName} was rejected in PandaDoc's approval step${by}.`,
    "",
    notes ? `Notes from the manager:\n${notes}` : "No notes were added with the rejection.",
    "",
    `Open the event's contracts: ${input.contractsUrl}`,
    "",
    "Next: edit the contract in the portal and re-send it. It goes back through approval before the client can sign.",
  ].join("\n");

  const html = `
<div style="margin:0 auto;max-width:520px;padding:32px 24px;font-family:-apple-system,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;color:#0f172a;">
  <p style="margin:0;font-size:12px;font-weight:600;letter-spacing:0.25em;text-transform:uppercase;color:#64748b;">Event Portal</p>
  <h1 style="margin:12px 0 0;font-size:24px;line-height:1.3;color:#020617;">Contract needs changes</h1>
  <p style="margin:16px 0 0;font-size:15px;line-height:1.6;color:#334155;">
    Hi${firstName ? ` ${escapeHtml(firstName)}` : ""}, <strong>${escapeHtml(input.contractName)}</strong> for ${escapeHtml(input.eventName)} was rejected in PandaDoc's approval step${escapeHtml(by)}.
  </p>
  ${
    notes
      ? `<div style="margin:20px 0 0;padding:14px 16px;border-left:3px solid #b45309;background:#fffbeb;border-radius:0 8px 8px 0;">
    <p style="margin:0 0 6px;font-size:12px;font-weight:600;letter-spacing:0.1em;text-transform:uppercase;color:#92400e;">Notes from the manager</p>
    <p style="margin:0;font-size:14px;line-height:1.6;color:#0f172a;white-space:pre-wrap;">${escapeHtml(notes)}</p>
  </div>`
      : `<p style="margin:20px 0 0;font-size:14px;line-height:1.6;color:#64748b;">No notes were added with the rejection.</p>`
  }
  <p style="margin:28px 0;">
    <a href="${escapeHtml(input.contractsUrl)}"
       style="display:inline-block;padding:12px 28px;border-radius:9999px;background:#020617;color:#ffffff;font-size:14px;font-weight:600;text-decoration:none;">
      Open the contracts
    </a>
  </p>
  <p style="margin:0;font-size:13px;line-height:1.6;color:#64748b;">
    Next: edit the contract in the portal and re-send it. It goes back
    through approval before the client can sign.
  </p>
  <p style="margin:20px 0 0;font-size:12px;line-height:1.6;color:#94a3b8;word-break:break-all;">
    Button not working? Paste this link into your browser:<br />
    ${escapeHtml(input.contractsUrl)}
  </p>
</div>`.trim();

  return { subject, html, text };
}

function escapeHtml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}
