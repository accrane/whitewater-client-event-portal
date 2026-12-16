-- A coordinator can mark a signed contract's first payment by hand in two
-- ways, both of which book the event's held rooms (pay_by_check_at):
--   'check'          the client pays outside PandaDoc;
--   'first_payment'  the client is on a PandaDoc payment plan (installments)
--                    and paid the first one. PandaDoc keeps such a document
--                    in waiting_pay until the last installment, and its API
--                    doesn't report single installments.
alter table public.event_contracts
  add column if not exists manual_payment_kind text
    check (manual_payment_kind in ('check', 'first_payment'));

update public.event_contracts
   set manual_payment_kind = 'check'
 where pay_by_check_at is not null
   and manual_payment_kind is null;

comment on column public.event_contracts.manual_payment_kind is
  'How pay_by_check_at was marked: check (paid outside PandaDoc) or first_payment (first installment of a PandaDoc payment plan).';
