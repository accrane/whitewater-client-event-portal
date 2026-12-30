// "Your contract was approved" email content. Kept free of runtime imports so
// the template can be exercised directly in tests.

export type ContractApprovedEmailInput = {
  coordinatorName: string | null;
  contractName: string;
  eventName: string;
  // Absolute link to the event's Contracts tab.
  contractsUrl: string;
};

export function buildContractApprovedEmail(input: ContractApprovedEmailInput): {
  subject: string;
  html: string;
  text: string;
} {
  const firstName = input.coordinatorName?.trim().split(/\s+/)[0] || null;
  const subject = `Contract approved: ${input.contractName} (${input.eventName})`;
  // The portal opens the document for signing without emailing the client, so
  // telling them is the coordinator's job.
  const next =
    "Next: let the client know. Launch their portal if you haven't yet, then send them the link from Conversations. The client isn't emailed automatically.";

  const text = [
    `Hi${firstName ? ` ${firstName}` : ""},`,
    "",
    `${input.contractName} for ${input.eventName} was approved in PandaDoc and is ready for the client to sign.`,
    "",
    next,
    "",
    `Open the event's contracts: ${input.contractsUrl}`,
  ].join("\n");

  const html = `
<div style="margin:0 auto;max-width:520px;padding:32px 24px;font-family:-apple-system,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;color:#0f172a;">
  <p style="margin:0;font-size:12px;font-weight:600;letter-spacing:0.25em;text-transform:uppercase;color:#64748b;">Event Portal</p>
  <h1 style="margin:12px 0 0;font-size:24px;line-height:1.3;color:#020617;">Contract approved</h1>
  <p style="margin:16px 0 0;font-size:15px;line-height:1.6;color:#334155;">
    Hi${firstName ? ` ${escapeHtml(firstName)}` : ""}, <strong>${escapeHtml(input.contractName)}</strong> for ${escapeHtml(input.eventName)} was approved in PandaDoc and is ready for the client to sign.
  </p>
  <p style="margin:16px 0 0;font-size:15px;line-height:1.6;color:#334155;">${next}</p>
  <p style="margin:28px 0;">
    <a href="${escapeHtml(input.contractsUrl)}"
       style="display:inline-block;padding:12px 28px;border-radius:9999px;background:#020617;color:#ffffff;font-size:14px;font-weight:600;text-decoration:none;">
      Open the contracts
    </a>
  </p>
  <p style="margin:0;font-size:12px;line-height:1.6;color:#94a3b8;word-break:break-all;">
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
