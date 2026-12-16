import Link from "next/link";

import { EmptyState } from "@/components/ui/empty-state";
import { StatusBadge } from "@/components/ui/status-badge";
import type { GhlInquiryRow } from "@/lib/admin/companies";

// Inquiries from this company through GoHighLevel, newest first, each
// linking to its event in the portal.
export function GhlInquiriesSection({
  companyName,
  inquiries,
}: {
  companyName: string | null;
  inquiries: GhlInquiryRow[];
}) {
  return (
    <section className="rounded-xl border border-slate-200 bg-white">
      <header className="flex flex-wrap items-baseline justify-between gap-2 border-b border-slate-200 px-5 py-4">
        <h2 className="flex items-center gap-2 text-lg font-semibold text-slate-950">
          Inquiries
          <StatusBadge tone="info">GoHighLevel</StatusBadge>
        </h2>
        <p className="text-sm text-slate-500">
          {inquiries.length.toLocaleString()} inquir
          {inquiries.length === 1 ? "y" : "ies"}, every stage
        </p>
      </header>
      {inquiries.length > 0 ? (
        <ul className="divide-y divide-slate-200">
          {inquiries.map((inquiry) => (
            <GhlInquiryRowItem
              companyName={companyName}
              inquiry={inquiry}
              key={inquiry.event_id}
            />
          ))}
        </ul>
      ) : (
        <div className="p-5">
          <EmptyState
            description="The inquiries for this company have been deleted or renamed."
            title="No inquiries"
          />
        </div>
      )}
    </section>
  );
}

function GhlInquiryRowItem({
  inquiry,
  companyName,
}: {
  inquiry: GhlInquiryRow;
  companyName: string | null;
}) {
  // How the inquiry was matched, when it wasn't by the company's own name:
  // no name given (matched by email domain), or a name typed differently.
  const matchedByDomain =
    inquiry.matched_by === "domain" && inquiry.email_domain
      ? inquiry.email_domain
      : null;
  const enteredAs =
    inquiry.company_name &&
    inquiry.company_name.trim().toLowerCase() !== (companyName ?? "").trim().toLowerCase()
      ? inquiry.company_name
      : null;
  const facts = [
    inquiry.event_date ? formatDate(inquiry.event_date) : "No date yet",
    [inquiry.contact_name, inquiry.contact_email].filter(Boolean).join(", ") || null,
    inquiry.coordinator_name ?? "Unassigned",
    `Inquired ${formatDate(inquiry.created_at.slice(0, 10))}`,
  ].filter(Boolean);

  return (
    <li className="grid gap-1 px-5 py-3 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center sm:gap-4">
      <div className="min-w-0">
        <Link
          className="block truncate font-semibold text-slate-950 underline-offset-2 hover:underline"
          href={`/admin/events/${inquiry.event_id}/steps`}
        >
          {inquiry.event_name || "(unnamed event)"}
        </Link>
        <p className="truncate text-sm text-slate-600">{facts.join(" · ")}</p>
        {matchedByDomain ? (
          <p className="truncate text-xs text-slate-500">
            No company given; matched by the email domain @{matchedByDomain}
          </p>
        ) : null}
        {enteredAs ? (
          <p className="truncate text-xs text-slate-500">
            Company entered as &ldquo;{enteredAs}&rdquo;
          </p>
        ) : null}
      </div>
      <StatusBadge tone={inquiry.booked ? "success" : "neutral"}>
        {inquiry.booked ? "Booked" : "Inquiry"}
      </StatusBadge>
    </li>
  );
}


function formatDate(date: string): string {
  return new Intl.DateTimeFormat("en-US", { dateStyle: "medium" }).format(
    new Date(`${date}T00:00:00`),
  );
}
