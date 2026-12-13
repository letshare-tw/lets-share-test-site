# HUB-01
Independent test project only. Merchant-managed 7-ELEVEN store pickup COD flow.
Artisan: needs_pack → ready → transit (manual acknowledgment of rider pickup; does not auto-create rider tasks).
HQ: transit → received → picked → whole-order packed → manual shipment registration. Products reserved until HQ ships; COD remains unpaid, no settlement implementation.
Existing shipped records unchanged; existing unshipped packed lines migrate to ready, other unshipped lines needs_pack. Legacy orders lack destinations and cannot ship; no fabricated buyer data.
New checkout requires recipient/phone/store6digit/name/address via hub RPC; one checkout across artisans. Test shipping fee not configured, COD only merchandise sum. Store lookup opens official public map; currently manual fill, no official selection callback or carrier API. Tracking is manually recorded after physical shipment. No real carrier label, pickup notification, payment callback, reconciliation, returns, or automatic rider tasks claimed.
Private tables RLS no direct grants; authorized principal same HQ staff; artisan owns line; buyer sees own order. Transitions serialized per checkout, no partial pack, COD match enforced. Old artisan public direct shipping/checkout actions fail closed. Original shipping history retained.
Tests run transaction and rollback fixtures, no actual shipment or financial event.
