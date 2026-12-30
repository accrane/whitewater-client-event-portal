// "A contract needs your approval" email content. Kept free of runtime
// imports so the template can be exercised directly in tests.

export type ContractApprovalEmailInput = {
  contractName: string;
  eventName: string;
  // Login email of whoever created or last edited it, when known.
  submittedBy: string | null;
  // Formatted total, or null when unknown.
  total: string | null;
  // The document in PandaDoc, where it is approved.
  pandadocUrl: string | null;
  // Absolute link to the event's Contracts tab.
  contractsUrl: string;
};

export function buildContractApprovalEmail(input: ContractApprovalEmailInput): {
  subject: string;
  html: string;
  text: string;
} {
  const subject = `Contract needs approval: ${input.contractName} (${input.eventName})`;
  const by = input.submittedBy ? ` It was submitted by ${input.submittedBy}.` : "";
  const total = input.total ? ` The total is ${input.total}.` : "";
  const buttonUrl = input.pandadocUrl ?? input.contractsUrl;
  const buttonLabel = input.pandadocUrl ? "Review in PandaDoc" : "Open the contracts";
  const next =
    "Once it's approved, the portal opens it for signing and emails the event's coordinator.";

  const text = [
    `${input.contractName} for ${input.eventName} is waiting for a manager's approval.${by}${total}`,
    "",
    ...(input.pandadocUrl ? [`Review in PandaDoc: ${input.pandadocUrl}`] : []),
    `See it in the portal: ${input.contractsUrl}`,
    "",
    next,
  ].join("\n");

  const html = `
<div style="margin:0 auto;max-width:520px;padding:32px 24px;font-family:-apple-system,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;color:#0f172a;">
  <p style="margin:0;font-size:12px;font-weight:600;letter-spacing:0.25em;text-transform:uppercase;color:#64748b;">Event Portal</p>
  <h1 style="margin:12px 0 0;font-size:24px;line-height:1.3;color:#020617;">Contract needs approval</h1>
  <p style="margin:16px 0 0;font-size:15px;line-height:1.6;color:#334155;">
    <strong>${escapeHtml(input.contractName)}</strong> for ${escapeHtml(input.eventName)} is waiting for a manager's approval.${escapeHtml(by)}${escapeHtml(total)}
  </p>
  <p style="margin:28px 0;">
    <a href="${escapeHtml(buttonUrl)}"
       style="display:inline-block;padding:12px 28px;border-radius:9999px;background:#020617;color:#ffffff;font-size:14px;font-weight:600;text-decoration:none;">
      ${buttonLabel}
    </a>
  </p>
  <p style="margin:0;font-size:13px;line-height:1.6;color:#64748b;">${next}</p>
  <p style="margin:20px 0 0;font-size:12px;line-height:1.6;color:#94a3b8;word-break:break-all;">
    See it in the portal:<br />
    <a href="${escapeHtml(input.contractsUrl)}" style="color:#64748b;">${escapeHtml(input.contractsUrl)}</a>
  </p>
</div>`.trim();

  return { subject, html, text };
}

// "a@x.com, b@x.com" as a list; anything that isn't an address is dropped.
export function parseEmailList(value: string): string[] {
  return [
    ...new Set(
      value
        .split(/[,;\s]+/)
        .map((entry) => entry.trim().toLowerCase())
        .filter((entry) => /^[^@]+@[^@]+\.[^@]+$/.test(entry)),
    ),
  ];
}

function escapeHtml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}
