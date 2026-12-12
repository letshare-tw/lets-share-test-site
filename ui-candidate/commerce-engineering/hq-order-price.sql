alter table lx_commerce_private.orders drop constraint orders_amount_check; alter table lx_commerce_private.orders add constraint orders_amount_check check(amount between 50 and 1000 and amount%10=0);
-- Verification (rolled back)
begin;
select set_config('request.jwt.claim.sub',(select id::text from auth.users where lower(email)='sys@yougo.com.tw'),true);
do $$declare pid uuid;result jsonb;begin
 select id into pid from lx_commerce_private.products where state='pending_review' order by created_at limit 1;
 perform public.lx_hq_test_gateway('approve',jsonb_build_object('product_id',pid,'command_id',gen_random_uuid(),'price',300,'confirmed',true));
 result:=public.lx_commerce_test_gateway('checkout',jsonb_build_object('confirm_test_only',true,'items',jsonb_build_array(jsonb_build_object('product_id',pid,'command_id',gen_random_uuid()))));
 if (result->'orders'->0->>'amount')::int<>300 then raise exception 'TEST_CHECKOUT_PRICE_FAILED';end if;
 if (select state from lx_commerce_private.products where id=pid)<>'reserved' then raise exception 'TEST_CHECKOUT_RESERVATION_FAILED';end if;
end;$$;
rollback;
select 'PASS approved NT$300 checkout uses server price and reserves product; all writes rolled back' as result;