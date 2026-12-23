# Backend handoff: milk dashboard, grocery delivery and Foodie slots

Status: prepared code, not deployed. No production database changes were executed. App test success is not production release approval.

## Changes in this branch

- DailyMilkStatus/Dashboard now resolves the exact booking, partner, shift and most recent quantity adjustment for each calendar day. Zero adjustments are retained; cancelled quantities are not charged; free/pregnancy quantities remain distinct. Default dates use India time. Files: DailyMilkStatus.js and milkDashboardRows.js.
- ProductOrder/partner/current includes paid Packed unassigned fast groceries. Driver acceptance atomically sets assignment and Out for Delivery using the authenticated driver identity. Competing claims return 409; delivery requires the assigned driver. Admin confirms/packs; drivers cannot prepare orders. Files: ProductOrder.js, groceryDelivery.js and middleware/authorizeRequest.js.
- These changes use existing tables/columns; no new grocery-assignment migration is included.

## Maintainer actions before deployment

1. Review this diff and back up the database using your normal process. Validate against a non-production SQL Server first.
2. Confirm fn_DailyMilkDashboard output and the booking/status columns used in the new joins. Check Morning/Evening/Other, reassignment, adjusted quantity 0, extras, cancellations, free quantities and date boundaries. Confirm the latest same-date adjustment wins without duplicate dashboard rows.
3. Verify existing payment, stock, return and milk migrations under src/routes/dearbasket/sql have already been applied in the correct environment. Do not rerun blindly.
4. Test paid Packed grocery discovery with two driver accounts: both initially see the pickup; exactly one concurrent claim succeeds; mappedpartnerid and orderoutofdeliveryby match that driver's authenticated identity; the losing driver cannot finish it. Check customer/kitchen rejection, admin prep, unpaid/cancelled/delivered exclusion, mapped milk-route groceries, history and one payout only. Concurrent tests here use an in-memory DB fixture, not real SQL locking.
5. Deploy reviewed backend code through the approved maintainer process, restart/reload the service, and repeat the API smoke tests. Coordinate the new Admin/Partner app rollout. No backend deployment was performed by the assistant.

## Foodie time-range save error: still unresolved in production

Recorded production response: SQL truncation in db_dearbasket.dbo.tbl_dk_timeslots.slottime when saving 21:30 - 22:30. The Partner picker/UI fix did not change that database field. The approved 21:30 start-only slot is a fallback, not a saved full window.

- Inspect the actual slottime column type, length, nullability, collation, indexes and dependent procedure parameters/order fields in the target database.
- Prepare and review a migration widening it enough for full range labels (for example NVARCHAR(50), preserving existing nullability and relevant schema properties). The current HH:MM - HH:MM payload needs 13 characters. Check downstream storage as well as the catalogue table; do not truncate the value.
- Verify create, update, list, order placement and old single-time slots in a non-production database before applying the reviewed migration to production. A widened field alone does not verify end-time/capacity enforcement: current availability uses the slot START time.
- The Partner source enables SLOT_RANGE_SUPPORTED=true and mentions migration 011, but no slot-widening 011 SQL file exists in this backend checkout. That comment is not evidence of deployment. No slot schema migration is included or claimed applied in this branch.
- After migration, create 21:30 - 22:30 in the real Partner form, read back the exact full value, select it in customer checkout, place a synthetic no-charge order and complete the kitchen/driver handoff. Existing 21:30 fallback has no stored 22:30 end.

## Current API / APK compatibility

The apps keep the normal production API endpoints and do not contain the fixture endpoint or temporary web Lottie stub. The offers Back/UI fix and customer reminder/filter UI need no backend deployment. Existing endpoints/payloads are retained by the new backend code.

Against the existing production API, exact milk shift/latest-adjustment responses and paid unassigned grocery discovery/claiming remain unresolved until this backend is deployed. Full Foodie range saves remain incompatible until the database migration is applied. Do not call the APKs fully compatible or production-ready for those flows merely because they compile.

The latest Admin offers APK includes current Admin changes. The previous Partner pickup/dedup APK does NOT include the later grocery action-label/role UI changes; rebuild Partner from the pushed source for coordinated rollout. No APK was installed or executed during this verification; native layout, real animation, real SQL integration and new payment/payout correctness remain unverified.

## Verification

All 140 repository tests across Admin, Partner and backend passed before publishing; Admin release-regression.cjs also passed when run from its repository root. Tests use synthetic/in-memory data and provider doubles, not real charges. No production data or order status was changed during publishing.
