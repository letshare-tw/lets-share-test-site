
begin;
select set_config('test.owner','80fcf7ae-101f-41b3-bcf2-9212706ac733',true),set_config('test.buyer','fde806fd-659d-4456-940b-0dc46fdf398e',true),set_config('test.p1',gen_random_uuid()::text,true),set_config('test.p2',gen_random_uuid()::text,true),set_config('test.c1',gen_random_uuid()::text,true),set_config('test.c2',gen_random_uuid()::text,true);
insert into lx_commerce_private.products(id,artisan_id,source_id,bag_code,name,category,chest,length_cm,location,condition,photos)
select p::uuid,current_setting('test.owner')::uuid,'LOCAL-ITEM-'||gen_random_uuid(),'ROLLBACK-GROUP','整單回滾驗證','上衣',48,62,'001','一無一','[{"view":"正面","data":"data:image/jpeg;base64,/9j/"}]' from unnest(array[current_setting('test.p1'),current_setting('test.p2')]) p;
set local role authenticated;
select set_config('request.jwt.claim.sub',current_setting('test.buyer'),true);
do $$declare p jsonb;r jsonb;r2 jsonb;header jsonb;denied boolean:=false;begin
p:=jsonb_build_object('confirm_test_only',true,'items',jsonb_build_array(jsonb_build_object('product_id',current_setting('test.p1'),'command_id',current_setting('test.c1')),jsonb_build_object('product_id',current_setting('test.p2'),'command_id',current_setting('test.c2'))));
r:=public.lx_commerce_test_gateway('checkout',p);r2:=public.lx_commerce_test_gateway('checkout',p);
if r->>'order_id'<>r2->>'order_id' then raise exception 'TEST_RETRY_CHANGED_ORDER';end if;
perform set_config('test.header',r->>'order_id',true);
perform set_config('test.line1',r->'orders'->0->>'id',true);
perform set_config('test.line2',r->'orders'->1->>'id',true);
select x into header from jsonb_array_elements(public.lx_commerce_test_gateway('my_orders')->'orders') x where x->>'id'=r->>'order_id';
if jsonb_array_length(header->'items')<>2 or (header->>'amount')::int<>200 or header->>'payment_status'<>'unpaid' then raise exception 'TEST_GROUP_TOTAL';end if;
begin perform public.lx_commerce_test_gateway('pack_order',jsonb_build_object('order_id',r->>'order_id','confirmed',true));exception when others then if sqlerrm='COMMERCE_ORDER_NOT_ALLOWED' then denied:=true;else raise;end if;end;
if not denied then raise exception 'TEST_FOREIGN_PACK';end if;
end;$$;
select set_config('request.jwt.claim.sub',current_setting('test.owner'),true);
do $$declare denied boolean:=false;h jsonb;begin
perform public.lx_commerce_test_gateway('pick',jsonb_build_object('order_id',current_setting('test.line1'),'confirmed',true));
begin perform public.lx_commerce_test_gateway('pack_order',jsonb_build_object('order_id',current_setting('test.header'),'confirmed',true));exception when others then if sqlerrm='COMMERCE_PICK_ALL_FIRST' then denied:=true;else raise;end if;end;
if not denied then raise exception 'TEST_PARTIAL_PACK';end if;
denied:=false;
begin perform public.lx_commerce_test_gateway('pack',jsonb_build_object('order_id',current_setting('test.line1'),'confirmed',true));exception when others then if sqlerrm='COMMERCE_USE_CHECKOUT_ORDER' then denied:=true;else raise;end if;end;
if not denied then raise exception 'TEST_LEGACY_BYPASS';end if;
perform public.lx_commerce_test_gateway('pick',jsonb_build_object('order_id',current_setting('test.line2'),'confirmed',true));
perform public.lx_commerce_test_gateway('pack_order',jsonb_build_object('order_id',current_setting('test.header'),'confirmed',true));
perform public.lx_commerce_test_gateway('ship_order',jsonb_build_object('order_id',current_setting('test.header'),'confirmed',true));
perform public.lx_commerce_test_gateway('ship_order',jsonb_build_object('order_id',current_setting('test.header'),'confirmed',true));
select x into h from jsonb_array_elements(public.lx_commerce_test_gateway('shipping')->'orders') x where x->>'id'=current_setting('test.header');
if h->>'status'<>'shipped' or (h->>'amount')::int<>200 or exists(select 1 from jsonb_array_elements(h->'items') i where i->>'status'<>'shipped') then raise exception 'TEST_NOT_SHIPPED_TOGETHER';end if;
end;$$;
reset role;
select 'PASS: single checkout header for two items / NT$200; stable retry; owner isolation; partial pick blocks whole-order packing; old per-item packing blocked; whole order shipped atomically; COD unpaid' as tests;
rollback;
