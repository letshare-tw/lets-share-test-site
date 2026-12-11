
begin;
select set_config('test.owner','80fcf7ae-101f-41b3-bcf2-9212706ac733',true),set_config('test.other','fde806fd-659d-4456-940b-0dc46fdf398e',true),set_config('test.h',gen_random_uuid()::text,true),set_config('test.p1',gen_random_uuid()::text,true),set_config('test.p2',gen_random_uuid()::text,true),set_config('test.l1',gen_random_uuid()::text,true),set_config('test.l2',gen_random_uuid()::text,true);
insert into lx_commerce_private.checkouts(id,buyer_id,checkout_key) values(current_setting('test.h')::uuid,current_setting('test.other')::uuid,'ROLLBACK-'||gen_random_uuid());
insert into lx_commerce_private.products(id,artisan_id,source_id,bag_code,name,category,chest,length_cm,location,condition,photos,state)
select p::uuid,current_setting('test.owner')::uuid,'LOCAL-ITEM-'||gen_random_uuid(),'ROLLBACK-ROWS','揀貨回滾測試','上衣',48,62,'001','一無一','[{"view":"正面","data":"data:image/jpeg;base64,/9j/"}]','reserved' from unnest(array[current_setting('test.p1'),current_setting('test.p2')]) p;
insert into lx_commerce_private.orders(id,buyer_id,product_id,command_id,amount,checkout_id)
values(current_setting('test.l1')::uuid,current_setting('test.other')::uuid,current_setting('test.p1')::uuid,gen_random_uuid(),100,current_setting('test.h')::uuid),(current_setting('test.l2')::uuid,current_setting('test.other')::uuid,current_setting('test.p2')::uuid,gen_random_uuid(),100,current_setting('test.h')::uuid);
set local role authenticated;
select set_config('request.jwt.claim.sub',current_setting('test.other'),true);
do $$declare denied boolean:=false;begin
begin perform public.lx_commerce_test_gateway('pick_batch',jsonb_build_object('order_id',current_setting('test.h'),'line_ids',jsonb_build_array(current_setting('test.l1')),'confirmed',true));exception when others then if sqlerrm='COMMERCE_ORDER_NOT_ALLOWED' then denied:=true;else raise;end if;end;
if not denied then raise exception 'TEST_FOREIGN_PICK';end if;end;$$;
select set_config('request.jwt.claim.sub',current_setting('test.owner'),true);
do $$declare denied boolean:=false;h jsonb;begin
begin perform public.lx_commerce_test_gateway('pick_batch',jsonb_build_object('order_id',current_setting('test.h'),'line_ids',jsonb_build_array(current_setting('test.l1'),gen_random_uuid()),'confirmed',true));exception when others then if sqlerrm='COMMERCE_ORDER_NOT_ALLOWED' then denied:=true;else raise;end if;end;
if not denied then raise exception 'TEST_INVALID_ID';end if;
select x into h from jsonb_array_elements(public.lx_commerce_test_gateway('shipping')->'orders') x where x->>'id'=current_setting('test.h');
if exists(select 1 from jsonb_array_elements(h->'items') i where i->>'status'<>'ordered') then raise exception 'TEST_PARTIAL_WRITE';end if;
perform public.lx_commerce_test_gateway('pick_batch',jsonb_build_object('order_id',current_setting('test.h'),'line_ids',jsonb_build_array(current_setting('test.l1'),current_setting('test.l2')),'confirmed',true));
perform public.lx_commerce_test_gateway('pick_batch',jsonb_build_object('order_id',current_setting('test.h'),'line_ids',jsonb_build_array(current_setting('test.l1'),current_setting('test.l2')),'confirmed',true));
select x into h from jsonb_array_elements(public.lx_commerce_test_gateway('shipping')->'orders') x where x->>'id'=current_setting('test.h');
if not (h->>'all_picked')::boolean or exists(select 1 from jsonb_array_elements(h->'items') i where i->>'status'<>'picked') then raise exception 'TEST_BATCH_NOT_SAVED';end if;
end;$$;
reset role;
select 'PASS: own order batch only; invalid item rolls back entire batch; successful two-item pick; repeated save safe' as tests;
rollback;
