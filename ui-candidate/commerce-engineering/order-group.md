# ORDER-GROUP-01

One cart checkout now creates one checkouts header with child records in the existing orders table (retained as item lines). Stable key is md5 of canonical product_id + per-line command_id list, ordered by product UUID; retries retain header. Stock reservation remains atomic and one product cannot be sold twice. Source data preserved.

Existing live test data: exactly two rows, identical buyer and transaction created_at; user explicitly confirmed same cart checkout. Backfilled one header for this transaction, total NT$200; original line IDs and ordered/packed states retained. No records deleted or statuses reset. Generic migration groups legacy buyer+identical timestamp transactions; no approximate date grouping.

Buyer snapshot returns parent orders with items array. Shipping snapshot filters items to requesting artisan; parent ID remains same for different artisans. Picking remains per-item/location; packaging and shipping now per parent and requesting artisan's items, all own lines must be picked. Own partial order cannot pack; old public order/pack/ship routes reject to prevent bypass. New pack_order/ship_order transaction locks parent and all own child rows. Other artisans' details never returned; this workstation subtotal shown if multiple artisans. Full real recipient/transport/COD collection remain unimplemented test scope.

Frontend parent card shows one number and total; original cart product reconciliation flattens items. Existing local carts/per-line command IDs preserved, no storage key changes. New checkouts table private, RLS deny-all, no direct table grants; auth + registered four-account whitelist enforced. Empty search_path, explicit private grants. No new commerce security WARNs.

Tests in ROLLBACK: two-item header/200 total, stable retry, foreign owner denial, partial-picked packaging denied, old per-item packing bypass denied, atomic whole-order ship and retry, unpaid COD. Node UI test: parent heading once, amount sum, no outbound when incomplete, pack uses header ID. No test products left in DB.
