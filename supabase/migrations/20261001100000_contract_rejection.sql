-- A manager can reject a contract in PandaDoc's approval workflow, with a
-- note. PandaDoc reports that as document.rejected with the approver and
-- their message in approval_execution; the sync maps it to the app status
-- 'rejected', keeps the note here so the coordinator can read it in the
-- portal, and emails them once per rejection (rejection_notified_at).
-- Editing and re-sending the contract clears these and starts a fresh
-- approval.
alter table event_contracts drop constraint event_contracts_status_check;
alter table event_contracts add constraint event_contracts_status_check
  check (status in ('draft', 'creating', 'approval', 'rejected', 'sent', 'viewed', 'completed', 'declined', 'voided', 'error'));

alter table event_contracts
  add column review_notes text,
  add column rejected_at timestamptz,
  add column rejected_by text,
  add column rejection_notified_at timestamptz;
