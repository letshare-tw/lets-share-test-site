# COMMERCE-TEST-01
Test only: project rfwqcrvxyjhtmafnbuyy; repository letshare-tw/lets-share-test-site.

Existing browser IndexedDB completed bags -> explicit sync -> private test DB products -> fixed NT$100 COD order -> artisan pack -> simulated shipping.
No synthetic products seeded. No real payment, carrier labels, headquarters approval, pricing, settlement, COD collection or rider dispatch. Test price is not formal valuation. Source local originals retained.

Entry: ui-candidate/test-market.html?v=COMMERCE-TEST-01. Same Google account and original browser/device required for first upload. Completed bag source: letshare-artisan-catalog-v1/bags, key [owner,bag]. Import only owner-matched version 1 records. Photo copies resized <=720px and JPEG <=140000 data URL chars; local originals unchanged. Max request 4.5MB. A large bag exceeding this limit fails without changing source records.

Database: lx_commerce_private products/orders; RLS enabled, no table grants/policies (deny direct access). Public SECURITY INVOKER wrapper calls private SECURITY DEFINER gateway with empty search_path, auth.uid(), existing four-account registration whitelist, completed member requirement, received-bag ownership/count checks, per-bag advisory lock. Private gateway is intentionally executable by authenticated; not exposed schema. Orders read by buyer or product owner, packing/shipping restricted to owner. Each product unique order; product row locked. Buyer command UUID persisted locally for uncertain-result retries. Price and COD/unpaid fixed server-side. Import is immutable insert-on-conflict; cannot overwrite reserved or shipped products.

Shipping UI: order list includes name, source bag, storage location, photo, amount, COD unpaid. Slide confirmation for packing (checkbox required) and simulated handover. Ship requires packed. Repeated commands idempotent. Buyer can be same account for end-to-end test. No address collected because this phase does not create a real delivery.

Validation: commerce-test.cjs checks account filtering, preserved original Blob, dimensions/location/photo views, changed-account block, HTML escaping. SQL transaction tests cover import/reimport, wrong bag/count, COD defaults, repeat order, sold-out denial, cross-owner denial, pack-before-ship, repeated ship, anon execute denied and direct table writes denied. Test fixtures inserted only inside ROLLBACK; no test items persist. Security advisors: no new WARN from commerce; INFO for private deny-all RLS tables expected. Existing project registration/password WARNs not modified.

Rollback frontend: restore pre-change source from main commit 69c3d29ea5ce801addfa91a05a4e8e29853a255f. Preserve database orders/products and browser IndexedDB; do not wipe user data. Disable public RPC grant to authenticated to halt commerce if necessary. Original receiving/catalog forms retained; only stock adds sync/link and shipping preview replaced.

Limitation: no user's Google session was impersonated in browser, no real photos uploaded on user's behalf. First actual upload must be triggered in original device/browser. Database live tests executed via authenticated role in rolled-back transactions.
