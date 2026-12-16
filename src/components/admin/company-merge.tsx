import Link from "next/link";

import {
  mergeCompanyAction,
  unmergeCompanyAction,
} from "@/app/admin/companies/actions";
import { buttonClasses } from "@/components/ui/button";
import { StatusBadge } from "@/components/ui/status-badge";
import type {
  DomainMatch,
  MergedName,
  MergeTarget,
} from "@/lib/admin/company-merges";

// Merge controls on a company page (/admin/companies/[id]). Server-rendered:
// the "Merge into" search is a plain GET form, each merge or undo a form
// posting to a server action.

function companyHref(id: string): string {
  return `/admin/companies/${encodeURIComponent(id)}`;
}

function SourceBadge({ source }: { source: string }) {
  return (
    <StatusBadge tone={source === "ghl" ? "info" : "neutral"}>
      {source === "ghl" ? "GoHighLevel" : "Salesforce"}
    </StatusBadge>
  );
}

function MergeButton({
  fromKey,
  fromName,
  intoKey,
  label,
  returnTo,
}: {
  fromKey: string;
  fromName: string;
  intoKey: string;
  label: string;
  returnTo: string;
}) {
  return (
    <form action={mergeCompanyAction}>
      <input name="fromKey" type="hidden" value={fromKey} />
      <input name="fromName" type="hidden" value={fromName} />
      <input name="intoKey" type="hidden" value={intoKey} />
      <input name="returnTo" type="hidden" value={returnTo} />
      <button className={buttonClasses("secondary", "sm")} type="submit">
        {label}
      </button>
    </form>
  );
}

/** Names merged into this company, each with an undo. */
export function MergedNamesSection({
  mergedNames,
  returnTo,
}: {
  mergedNames: MergedName[];
  returnTo: string;
}) {
  if (mergedNames.length === 0) return null;
  return (
    <section className="rounded-xl border border-slate-200 bg-white">
      <header className="border-b border-slate-200 px-5 py-4">
        <h2 className="text-lg font-semibold text-slate-950">Merged names</h2>
        <p className="mt-0.5 text-sm text-slate-600">
          Inquiries with these company names are counted here, including new
          ones.
        </p>
      </header>
      <ul className="divide-y divide-slate-200">
        {mergedNames.map((merged) => {
          const label = merged.example ?? merged.fromKey;
          return (
            <li
              className="flex flex-wrap items-center justify-between gap-3 px-5 py-3"
              key={merged.fromKey}
            >
              <div className="min-w-0">
                <p className="font-semibold text-slate-950">&ldquo;{label}&rdquo;</p>
                <p className="text-sm text-slate-600">
                  {merged.inquiryCount.toLocaleString()} inquir
                  {merged.inquiryCount === 1 ? "y" : "ies"} · merged{" "}
                  {formatDate(merged.createdAt)}
                  {merged.mergedBy ? ` by ${merged.mergedBy}` : ""}
                </p>
              </div>
              <form action={unmergeCompanyAction}>
                <input name="fromKey" type="hidden" value={merged.fromKey} />
                <input name="fromName" type="hidden" value={label} />
                <input name="returnTo" type="hidden" value={returnTo} />
                <button className={buttonClasses("ghost", "sm")} type="submit">
                  Undo merge
                </button>
              </form>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

/**
 * Other companies whose people share an email domain with this one. On a
 * GoHighLevel-only company: merge this one into the match. On a Salesforce
 * company: merge the (GoHighLevel-only) match here.
 */
export function DomainMatchesSection({
  matches,
  company,
  returnTo,
}: {
  matches: DomainMatch[];
  company: { nameKey: string; name: string; source: "salesforce" | "ghl" };
  returnTo: string;
}) {
  if (matches.length === 0) return null;
  return (
    <section className="rounded-xl border border-amber-200 bg-amber-50">
      <header className="border-b border-amber-200 px-5 py-4">
        <h2 className="text-lg font-semibold text-amber-950">
          Possibly the same company
        </h2>
        <p className="mt-0.5 text-sm text-amber-900">
          People at these companies use the same work email domain. Merge only
          if they really are one company: an event planner&apos;s domain can
          cover several clients.
        </p>
      </header>
      <ul className="divide-y divide-amber-200">
        {matches.map((match) => (
          <li
            className="flex flex-wrap items-center justify-between gap-3 px-5 py-3"
            key={match.nameKey}
          >
            <div className="min-w-0">
              <p className="flex flex-wrap items-center gap-2">
                <Link
                  className="font-semibold text-slate-950 underline underline-offset-4"
                  href={companyHref(match.id)}
                >
                  {match.name || "(unnamed company)"}
                </Link>
                <SourceBadge source={match.source} />
              </p>
              <p className="text-sm text-amber-900">
                {match.domains.map((domain) => `@${domain}`).join(", ")} ·{" "}
                {match.people.toLocaleString()} {match.people === 1 ? "person" : "people"}
              </p>
            </div>
            {company.source === "ghl" ? (
              <MergeButton
                fromKey={company.nameKey}
                fromName={company.name}
                intoKey={match.nameKey}
                label="Merge this company into it"
                returnTo={returnTo}
              />
            ) : match.source === "ghl" ? (
              <MergeButton
                fromKey={match.nameKey}
                fromName={match.name || "The company"}
                intoKey={company.nameKey}
                label="Merge it into this company"
                returnTo={returnTo}
              />
            ) : null}
          </li>
        ))}
      </ul>
    </section>
  );
}

/** "Merge into another company" on a GoHighLevel-only company page. */
export function MergeIntoSection({
  company,
  search,
  results,
  returnTo,
}: {
  company: { nameKey: string; name: string };
  search: string;
  results: MergeTarget[];
  returnTo: string;
}) {
  return (
    <details
      className="group rounded-xl border border-slate-200 bg-white"
      open={search ? true : undefined}
    >
      <summary className="cursor-pointer list-none px-5 py-4 [&::-webkit-details-marker]:hidden">
        <span className="text-lg font-semibold text-slate-950">
          Merge into another company
        </span>
        <span className="mt-0.5 block text-sm text-slate-600">
          For the same company written differently (&ldquo;BofA&rdquo; and Bank
          of America). Its inquiries, and future ones typed this way, move to
          the other company. You can undo it there.
        </span>
      </summary>
      <div className="border-t border-slate-200 px-5 py-4">
        <form action={returnTo} className="flex flex-wrap gap-2" method="get">
          <input
            aria-label="Company to merge into"
            className="h-9 min-w-64 flex-1 rounded-md border border-slate-300 px-3 text-sm"
            defaultValue={search}
            name="mergeSearch"
            placeholder="Search companies by name"
            type="search"
          />
          <button className={buttonClasses("secondary")} type="submit">
            Search
          </button>
        </form>
        {search ? (
          results.length > 0 ? (
            <ul className="mt-3 divide-y divide-slate-200 rounded-lg border border-slate-200">
              {results.map((target) => (
                <li
                  className="flex flex-wrap items-center justify-between gap-3 px-4 py-2.5"
                  key={target.nameKey}
                >
                  <div className="min-w-0">
                    <p className="flex flex-wrap items-center gap-2">
                      <Link
                        className="font-semibold text-slate-950 underline-offset-4 hover:underline"
                        href={companyHref(target.id)}
                      >
                        {target.name || "(unnamed company)"}
                      </Link>
                      <SourceBadge source={target.source} />
                    </p>
                    <p className="text-sm text-slate-600">
                      {target.wonCount.toLocaleString()} booked ·{" "}
                      {target.inquiryCount.toLocaleString()} GoHighLevel inquir
                      {target.inquiryCount === 1 ? "y" : "ies"}
                    </p>
                  </div>
                  <MergeButton
                    fromKey={company.nameKey}
                    fromName={company.name}
                    intoKey={target.nameKey}
                    label="Merge into this"
                    returnTo={returnTo}
                  />
                </li>
              ))}
            </ul>
          ) : (
            <p className="mt-3 text-sm text-slate-600">
              No other company matches &ldquo;{search}&rdquo;.
            </p>
          )
        ) : null}
      </div>
    </details>
  );
}

function formatDate(timestamp: string): string {
  return new Intl.DateTimeFormat("en-US", { dateStyle: "medium" }).format(
    new Date(timestamp),
  );
}
