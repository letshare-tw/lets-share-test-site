
begin;
select set_config('test.owner','80fcf7ae-101f-41b3-bcf2-9212706ac733',true),set_config('test.buyer','fde806fd-659d-4456-940b-0dc46fdf398e',true),set_config('test.p1',gen_random_uuid()::text,true),set_config('test.p2',gen_random_uuid()::text,true),set_config('test.c1',gen_random_uuid()::text,true),set_config('test.c2',gen_random_uuid()::text,true);
insert into lx_commerce_private.products(id,artisan_id,source_id,bag_code,name,category,chest,length_cm,location,condition,photos)
select p::uuid,current_setting('test.owner')::uuid,'LOCAL-ITEM-'||gen_random_uuid(),'ROLLBACK-CART','購物車回滾驗證','上衣',48,62,'001','一無一','[{"view":"正面","data":"data:image/jpeg;base64,/9j/"}]' from unnest(array[current_setting('test.p1'),current_setting('test.p2')]) p;
set local role authenticated;
select set_config('request.jwt.claim.sub',current_setting('test.buyer'),true);
do $$declare payload jsonb;r jsonb;again jsonb;failed boolean:=false;begin
payload:=jsonb_build_object('confirm_test_only',true,'items',jsonb_build_array(jsonb_build_object('product_id',current_setting('test.p1'),'command_id',current_setting('test.c1')),jsonb_build_object('product_id',gen_random_uuid(),'command_id',gen_random_uuid())));
begin perform public.lx_commerce_test_gateway('checkout',payload);exception when others then if sqlerrm='COMMERCE_SOLD_OUT' then failed:=true;else raise;end if;end;
if not failed then raise exception 'TEST_INVALID_CART_NOT_REJECTED';end if;
if exists(select 1 from jsonb_array_elements(public.lx_commerce_test_gateway('my_orders')->'orders') o where o->>'product_id'=current_setting('test.p1')) then raise exception 'TEST_PARTIAL_ORDER';end if;
payload:=jsonb_build_object('confirm_test_only',true,'items',jsonb_build_array(jsonb_build_object('product_id',current_setting('test.p1'),'command_id',current_setting('test.c1')),jsonb_build_object('product_id',current_setting('test.p2'),'command_id',current_setting('test.c2'))));
r:=public.lx_commerce_test_gateway('checkout',payload);again:=public.lx_commerce_test_gateway('checkout',payload);
if jsonb_array_length(r->'orders')<>2 or r<>again then raise exception 'TEST_BATCH_RETRY';end if;
if exists(select 1 from jsonb_array_elements(r->'orders') o where o->>'payment_method'<>'cod' or o->>'payment_status'<>'unpaid' or (o->>'amount')::int<>100) then raise exception 'TEST_PAYMENT';end if;
end;$$;
reset role;
select 'PASS: atomic multi-item cart, failed cart creates no partial orders, retry does not duplicate, COD unpaid' as tests;
rollback;