import Link from "next/link";

import {
  formatEventDates,
  formatVenueTimeRange,
  venueDay,
  VENUE_TIME_ZONE,
} from "@/lib/dates/event-dates";
import { pandaDocDocumentUrl } from "@/lib/pandadoc/documents";
import {
  salesforceDocumentStatusLabel,
  type SalesforceEventInfo,
} from "@/lib/salesforce/event-import";

// An event imported from Salesforce (no GHL records yet): what Salesforce
// knew, and a reminder of the follow-up that import can't see. PandaDoc
// links and totals are managers-only, like the rest of the PandaDoc links.
export function SalesforceEventSection({
  info,
  isManager,
}: {
  info: SalesforceEventInfo;
  isManager: boolean;
}) {
  const rental =
    info.rentalStart && info.rentalEnd
      ? `${formatEventDates(venueDay(info.rentalStart), null)}, ${formatVenueTimeRange(info.rentalStart, info.rentalEnd)}`
      : null;
  const rows: [string, React.ReactNode][] = [
    ["Salesforce owner", info.owner ?? "—"],
    [
      "Company",
      info.accountName ? (
        isManager && info.accountId ? (
          <Link
            className="font-medium text-slate-900 underline-offset-2 hover:underline"
            href={`/admin/companies/${info.accountId}`}
          >
            {info.accountName}
          </Link>
        ) : (
          info.accountName
        )
      ) : (
        "—"
      ),
    ],
    ["Salesforce stage", info.stage ?? "—"],
    ["Venue", info.facility ?? "—"],
    ["Rental time", rental ?? "—"],
    ["Activities", info.adventures ?? "—"],
  ];
  return (
    <section className="rounded-xl border border-sky-200 bg-sky-50/60 p-5 sm:p-6">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="text-lg font-semibold text-slate-950">From Salesforce</h2>
        {info.refreshedAt ? (
          <p className="text-xs text-slate-500">
            Salesforce details as of{" "}
            {new Intl.DateTimeFormat("en-US", {
              timeZone: VENUE_TIME_ZONE,
              dateStyle: "medium",
            }).format(new Date(info.refreshedAt))}
          </p>
        ) : null}
      </div>
      {info.won ? null : (
        <p className="mt-3 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-800">
          This event is no longer booked in Salesforce
          {info.stage ? ` (stage: ${info.stage})` : ""}. Check with the client
          before doing more work on it.
        </p>
      )}
      <p className="mt-2 text-sm text-slate-700">
        Booked in Salesforce and brought into the portal. It has no GoHighLevel
        contact or deal yet, so Conversations, Notes and Tasks aren&apos;t
        available. Most booked events still need follow-up: final headcount,
        remaining balance, catering and rooms.
      </p>
      <dl className="mt-4 grid gap-x-6 gap-y-2 text-sm sm:grid-cols-2">
        {rows.map(([label, value]) => (
          <div className="grid grid-cols-3 gap-3" key={label}>
            <dt className="font-semibold text-slate-500">{label}</dt>
            <dd className="col-span-2 text-slate-800">{value}</dd>
          </div>
        ))}
      </dl>
      <h3 className="mt-5 text-sm font-semibold text-slate-700">PandaDoc documents</h3>
      {info.documents.length === 0 ? (
        <p className="mt-1 text-sm text-slate-500">None linked in Salesforce.</p>
      ) : (
        <ul className="mt-2 divide-y divide-sky-100 rounded-lg border border-sky-100 bg-white text-sm">
          {info.documents.map((doc, index) => (
            <li
              className="flex flex-wrap items-center justify-between gap-2 px-3 py-2"
              key={doc.uuid ?? index}
            >
              <span className="min-w-0 flex-1 truncate text-slate-800">
                {isManager && doc.uuid ? (
                  <a
                    className="font-medium underline-offset-2 hover:underline"
                    href={pandaDocDocumentUrl(doc.uuid)}
                    rel="noopener noreferrer"
                    target="_blank"
                  >
                    {doc.name ?? "Untitled document"}
                  </a>
                ) : (
                  (doc.name ?? "Untitled document")
                )}
              </span>
              <span className="text-xs text-slate-600">
                {salesforceDocumentStatusLabel(doc.status)}
                {isManager && doc.total !== null
                  ? ` · ${new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" }).format(doc.total)}`
                  : ""}
              </span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
