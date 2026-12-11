---
inclusion: always
---

# Product context — VHM Orders

## What it is

A multi-tenant, white-label ordering platform operated by **Village Headmaster
(VHM)**. Each business (restaurant, bar, hotel, leisure facility) gets its own
branded customer ordering site on its own subdomain of `order.vhm.ng`. Customers
order by scanning a QR code at a table, room or court, or by opening the link
directly. Staff process orders on live station boards. Managers configure the
business, delegate shift tasks and read sales, stock and booking reports. VHM sits
above every business as super administrator and platform owner.

The commercial shape is Shopify-like: VHM provides the machinery and the payment
rail; the business owns its brand and its customers.

## Who uses it

| User | Goal | Frequency |
|---|---|---|
| Customer (guest) | See the menu and place an order in seconds, from a table | Once per visit |
| Customer (registered) | Reorder, track loyalty, see history | Repeat visits |
| Waiter | Take and serve orders for their venue only | Constant during a shift |
| Kitchen / bar staff | See the queue, mark preparing and ready | Constant during a shift |
| Cashier | Record cash payment, close bills | Per bill |
| Front desk | Manage rooms, court bookings and arrivals | Per booking |
| Manager | Run the venue: menu, staff, tasks, service points, reports | Daily |
| Business owner | Watch all venues and money, request payouts, set branding | Daily / weekly |
| VHM super admin | Provision businesses, set commission, approve payouts, read audit | Platform-wide |

## What success looks like

1. The first client's restaurant, bar, hotel and court all take live customer
   orders through the platform.
2. Every online payment appears in the business wallet with commission shown as a
   separate line, and VHM can pay the business out.
3. VHM can provision a second business end to end without touching a database.

## Commercial rules the agent cannot infer

- **A customer-facing service fee of ₦50 flat is charged at checkout**, shown as
  its own line. Per-business configurable, including to zero. This is what makes
  small orders profitable — commission on the receiver alone does not cover the
  Paystack charge on a ₦2,000 order.
- **Commission is 5% of the first ₦20,000 of an online order's commissionable
  value, plus 2.5% of the remainder, capped at ₦2,000.** Configurable per business
  by super admin.
- **The service fee is NOT commissionable.** Charging commission on our own fee is
  double-dipping and will be spotted.
- **Cash orders earn VHM ₦0 commission.** They are recorded, reported, and never
  billed. Do not "helpfully" compute commission on cash.
- **Commission is never charged on tax or service charge**, and is computed after
  discounts.
- **The Paystack gateway fee is borne by the business**, shown as its own ledger
  line. Commission is computed on gross, not net of the fee.
- **VHM is merchant of record.** Customer money lands in VHM's Paystack account and
  is credited to the business wallet, less commission and fee, less a 5% reserve
  held 7 days.
- **Payouts** require an available balance of at least ₦5,000, settled (T+1) funds
  and no open dispute.
- **The "Powered by Village Headmaster" badge is mandatory** on every
  customer-facing page and no business setting removes it.
- **VHM never edits a business's menu content** and never places orders as a
  business.

## Reference implementation — read this before reinventing it

VHM already runs a production platform in the same stack at
`C:\Users\HP\Desktop\community.vhm.ng` (`community.vhm.ng`): Next.js + Supabase
monorepo, customer money held in VHM's Paystack account, wallet balances, and
withdrawal payouts through Paystack transfer recipients.

| Concern | Read this |
|---|---|
| Withdrawal request, KYC gate, bank-account approval, balance deduction | `apps/web/src/app/api/wallet/withdraw/route.ts` |
| Fee and commission maths, all pure and unit-tested | `packages/core/src/wallet.ts`, `packages/core/src/marketplace.ts` |
| Paystack webhook handling | `apps/web/src/app/api/paystack/webhook/route.ts` |
| Escrow release and platform revenue split | `apps/web/src/app/api/admin/marketplace/disbursements/[rentalId]/release/route.ts` |

**Reuse the pure fee functions. Do not copy the mutable-balance storage pattern** —
that platform stores `wallets.balance` as the authority and deducts on request;
this one derives the balance from an append-only ledger for auditability across
tenants. See `design.md` → "Rejected: storing no ledger".

## Vocabulary
| Term | Means exactly |
|---|---|
| **Business** (tenant) | The commercial entity that owns the brand, the wallet and the staff. One owner login. |
| **Venue** | An operating unit inside a business: restaurant, bar, hotel, court. Has its own hours, staff and reporting line. |
| **Service point** | What a customer scans. A table, a room, a court or a counter. Belongs to exactly one venue. |
| **Station** | Where work is done: bar, kitchen, hotel kitchen, or a custom name. Orders split into tickets per station. |
| **Session** | The open occupancy of one service point. Orders attach to it; it closes when the party leaves. |
| **Order** | The purchase. Has two independent tracks — fulfilment and payment — never one status column. |
| **Ticket** | The slice of an order that one station must produce. |
| **Commission** | VHM's fee on an online order, per the tiered schedule. |
| **Gateway fee** | Paystack's charge, borne by the business, never by VHM. |
| **Reserve** | 5% of each online payment held 7 days to absorb refunds and chargebacks. |
| **Wallet** | The business's running balance, derived from the ledger, never a stored number. |
| **Ledger** | The append-only record of every money movement. The only source of truth for balances. |
| **Payout** | A transfer from VHM's Paystack balance to the business's bank account. |
| **Commissionable value** | Order subtotal after discount, excluding tax and service charge. The base for commission. |
| **Resource** | A bookable thing with time slots — a court or a room. Distinct from a service point. |
| **Provisioning** | VHM creating a business and its owner, preset roles and invite. Not self-serve. |

## What this product deliberately does not do

- No self-serve signup with card billing. Signup is a request that a human approves.
- No custom domains per business in v1 — subdomains only.
- No drag-and-drop page builder, custom CSS or arbitrary fonts.
- No recipe or ingredient-level inventory deduction.
- No gym or court memberships with recurring billing.
- No native iOS or Android app in v1.
- No full offline-first sync; cache reads and queue writes only.
- No delivery dispatch or driver assignment; an address and a fee are recorded only.
- No multi-currency; Naira only.
- No accounting-system integration.
- No customer-to-business chat.
- No thermal kitchen printing in v1.
- No hotel PMS integration — no folios, no charge-to-room.

