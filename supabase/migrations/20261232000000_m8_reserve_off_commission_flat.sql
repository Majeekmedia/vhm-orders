-- ============================================================================
-- M8 · Client decision 2026-12-22 — reserve OFF, commission flat 2.5% capped ₦5,000
-- ============================================================================
-- Two commercial decisions the client made on 2026-12-22:
--
--   1. **The 5% refund reserve is dropped for now.** It was a hold on the business's
--      money for 7 days. The rule is now: reserve is 0 by default, and a business that
--      wants a reserve can opt in by setting `reserve_pct_bps` to a non-zero rate.
--      `computeReserve` defaults to 0, and `planOnlinePayment` posts no `reserve_hold`
--      entry when the rate is 0 (so no release job is needed either).
--
--   2. **Commission is a flat 2.5%, capped at ₦5,000 per order.** The old schedule was
--      progressive (5% of the first ₦20,000 + 2.5% above, capped ₦2,000). The default
--      lives in `lib/money.ts` (`DEFAULT_COMMISSION`) — no column is involved for the
--      default; `businesses.commission_override` (JSONB) is only a per-business override.
--
-- This migration changes the **column default** for `reserve_pct_bps` from 500 to 0,
-- and sets the existing businesses (all demo/test data on 2026-12-22) to 0 so the
-- application rule and the stored value agree. It does not touch any ledger entry.
-- ============================================================================

alter table businesses
  alter column reserve_pct_bps set default 0;

comment on column businesses.reserve_pct_bps is
  'Refund reserve in basis points held from each online payment. 0 = no reserve (the default, client decision 2026-12-22). Set a non-zero value to opt in.';

-- Resolve the existing businesses to the new default so the stored value matches the
-- rule. Additive and reversible; touches configuration only, never ledger entries.
update businesses
  set reserve_pct_bps = 0
  where reserve_pct_bps = 500;
