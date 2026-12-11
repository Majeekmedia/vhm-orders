# Discovery notes — VHM Orders
Interview date: 2026-12-11
Interviewer: agent · Interviewee: project owner (VHM)

> This file is the **audit trail of raw answers and reasoning**. It is not the
> specification. `requirements.md` is the contract. Do not let the requirements
> document be rewritten from memory — correct it here first.

---

## 1. Original brief (verbatim intent)

A platform for restaurants, bars, hotels and similar businesses to take orders:
- Customer visits a link directly, or scans a QR code on the table.
- Customer sees menu items and places orders.
- Staff see orders, customer details and table number, and process orders.
- Three surfaces: **customer**, **staff dashboard**, **admin dashboard** for the
  owner to monitor and track inventory.
- Web and mobile eventually; **web first, urgently**.
- "Powered by Village Headmaster" — businesses use the platform for **their own
  brand**, like GoHighLevel or Shopify. VHM is the super admin.
- A **management dashboard** for the business: delegate tasks to staff, customise
  the customer-facing details, activate bonuses for customers.

## 2. My interpretation (confirmed by the owner)

This is **not** a restaurant app. It is a **multi-tenant white-label SaaS**. The
correct mental model is Shopify, not a POS.

```
VHM (platform owner, super admin)
 └── Business (tenant, owns brand + data)
      └── Venue (restaurant / bar / hotel / court)
           └── Service point (table / room / court)
```

## 3. Confirmed decisions, with the reasoning

| # | Decision | Value chosen | Why / what it rules out |
|---|---|---|---|
| 1 | Tenant addressing | Subdomain now, custom domain phase 2 | Wildcard DNS + cert; fastest launch; strongest branding per unit of work |
| 2 | Stack | Next.js + Postgres/Supabase on Vercel | Realtime order updates without a socket server; RLS for tenant isolation; free tier viable |
| 3 | Tenancy | One business → many venues → service points | First client is a compound; "table" is too narrow a primitive |
| 4 | Order state | Two independent tracks (fulfilment + payment) | Prepaid-online and pay-later must both work without corrupting each other |
| 5 | Roles | Custom roles from permission checkboxes + 5 cloned presets | Owner wanted granularity; presets stop them building an unsafe role |
| 6 | Inventory | Item-level stock + low-stock alerts; recipe/BOM in phase 2 | Recipe setup is the #1 reason these platforms are abandoned |
| 7 | Menu | Item → required variants → optional modifier groups → reusable groups | Stops 40 near-duplicate items and makes reporting survivable |
| 8 | Court | Bookable resource, slots, hourly + peak/off-peak; memberships phase 2 | Court is a resource with time, not a table with a bill |
| 9 | Table sessions | Guest chooses: join table bill or order separately | Owner's choice; risk noted (checkout merging complexity) |
| 10 | Table activation | Staff must activate a point before ordering | Kills prank/remote orders from a shared QR photo |
| 11 | Kitchen routing | By product category → stations (Bar / Kitchen / Hotel Kitchen) | One board in a compound means the bartender gets burger tickets |
| 12 | Staff notification | Web kitchen display **and** phone web push with sound | Owner cannot guarantee a kitchen tablet but is sure of staff phones |
| 13 | Offline | Read from cache + queue writes; no offline-first | Honest compromise; full offline sync is weeks of edge cases |
| 14 | Onboarding | VHM marketing landing page + signup form; super admin approves and provisions | No self-serve billing needed for launch |
| 15 | Branding | Theme controls + choice of 3 menu layouts; VHM badge non-removable | Shopify-like without becoming a website builder |
| 16 | Guest data | Name + phone required, email optional | Enough to identify an order at the counter; NDPR applies |
| 17 | Payments | VHM is merchant of record; funds land in VHM Paystack; wallet per business | Owner's explicit model |
| 18 | Revenue | Tiered %: 5% to ₦20k of an order, 2.5% above, cap ₦2,000; business bears gateway fee | Profitable at all order sizes; cap protects large hotel bills |
| 19 | Cash orders | Recorded in platform, commission ₦0 | Otherwise reports and stock are fiction |
| 20 | Payout | On request after T+1 settlement; daily auto after 30 clean days; min ₦5,000; 5% reserve 7 days | Protects VHM from float and chargeback loss |
| 21 | Bonuses | Loyalty points + discount codes with limits | Concrete and buildable |
| 22 | Tasks | Shift checklists with tick-off + timestamps, plus one-off assignments | Matches "manager delegates to staff" |
| 23 | Launch | 4–6 weeks, full v1 | Payments/wallet/payouts included |

## 4. Corrections made during the interview

### 4.1 "Deduct commission per withdrawal" — rejected
The owner proposed taking 5% when a business withdraws instead of per order.
They believed the two were equivalent. They are not:

| | Per transaction | Per withdrawal |
|---|---|---|
| Business sees | net balance | gross balance, then a shock reduction |
| VHM revenue | immediate | only if the business withdraws |
| Refunds after payout | clean reversal | VHM owes commission back |
| Perception | agreed fee per order | looks like a hidden withdrawal tax |

Total is only equal when 100% of balance is always withdrawn. Chosen:
**per transaction, as a visible ledger line.** Funds flow is unchanged — VHM
receives, wallet credits, VHM pays out.

### 4.2 "Money will always be available" — corrected
Paystack settles at T+1, so funds are **not** instantly available. Paying out on
order would mean VHM lending its own cash. Payouts are limited to settled funds.

### 4.3 "Commission on prepaid online only" — corrected
The owner first chose commission on prepaid online only, then moved to VHM holding
all funds. Once VHM holds all online funds, commission applies to every online
payment, not only prepaid. Final model is the wallet above.

### 4.4 "Restaurants and bars only for v1" — overridden by the same answer
The owner ticked "restaurants and bars only" and then selected hotel rooms and
court booking, because the first client has all four. Resolved by making the
**service point** the primitive so a table, room and court are the same concept
with different attributes.

### 4.5 "Web push to the customer" — accepted with a written caveat
iOS Safari only permits web push when the site is installed to the home screen
(iOS 16.4+). A QR-scanning guest will not do that. Web push is therefore
**best-effort**; the live order status page is the authoritative channel. WhatsApp
is the phase-2 answer.

## 5. Raised but unresolved (carried into `requirements.md`)

- **Paystack terms.** Holding third-party funds and paying out may breach
  Paystack's merchant terms; Split Payments exists for this. Must be confirmed in
  writing. This blocks the payment milestone. → Q1
- **Tax/service charge numbers.** Owner will confirm with the client. Model as
  configurable, default off. → Q2
- **Legal entity** for privacy policy and Paystack onboarding. → Q3
- **Refund authority and limits.** → Q4
- **Court commission treatment.** → Q7
- **Whether the compound is one legal business or several.** → Q8

## 6. Explicit non-goals re-confirmed by the owner

Web first, mobile later. No self-serve billing at launch. No page builder. No
recipe-level inventory yet. No memberships yet. No delivery dispatch.

## 7. What I would still push back on, if I were the client's adviser

1. **Revenue floor.** Online-only commission means a business that takes cash
   pays VHM nothing. Consider a small subscription floor once past the pilot.
2. **"Separate orders per scan" will hurt at the till.** The chosen
   guest-chooses model is better, but four friends ordering separately is still
   four bills to merge for one table. Watch it in the pilot.
3. **Compound owner reporting** is the real differentiator versus single-venue
   competitors — prioritise it in the management dashboard rather than decorating
   the customer menu.
4. **One client is not a business.** The second tenant is the true test of the
   tenancy model, and it should be onboarded within weeks of the first, not months.
