
begin;
select set_config('test.owner','80fcf7ae-101f-41b3-bcf2-9212706ac733',true),set_config('test.other','fde806fd-659d-4456-940b-0dc46fdf398e',true),set_config('test.product',gen_random_uuid()::text,true),set_config('test.order',gen_random_uuid()::text,true);
insert into lx_commerce_private.products(id,artisan_id,source_id,bag_code,name,category,chest,length_cm,location,condition,photos,state) values(current_setting('test.product')::uuid,current_setting('test.owner')::uuid,'LOCAL-ITEM-'||gen_random_uuid(),'ROLLBACK-PICK','回滾驗證','上衣',48,62,'001','一無一','[{"view":"正面","data":"data:image/jpeg;base64,/9j/"}]','reserved');
insert into lx_commerce_private.orders(id,buyer_id,product_id,command_id,amount) values(current_setting('test.order')::uuid,current_setting('test.other')::uuid,current_setting('test.product')::uuid,gen_random_uuid(),100);
set local role authenticated;
select set_config('request.jwt.claim.sub',current_setting('test.other'),true);
do $$declare denied boolean:=false;begin
begin perform public.lx_commerce_test_gateway('pick',jsonb_build_object('order_id',current_setting('test.order'),'confirmed',true));exception when others then if sqlerrm='COMMERCE_ORDER_NOT_ALLOWED' then denied:=true;else raise;end if;end;
if not denied then raise exception 'TEST_OWNER_FAILED';end if;end;$$;
select set_config('request.jwt.claim.sub',current_setting('test.owner'),true);
do $$declare denied boolean:=false;begin
begin perform public.lx_commerce_test_gateway('pack',jsonb_build_object('order_id',current_setting('test.order'),'confirmed',true));exception when others then if sqlerrm='COMMERCE_PICK_FIRST' then denied:=true;else raise;end if;end;
if not denied then raise exception 'TEST_PICK_FIRST_FAILED';end if;
perform public.lx_commerce_test_gateway('pick',jsonb_build_object('order_id',current_setting('test.order'),'confirmed',true));
perform public.lx_commerce_test_gateway('pick',jsonb_build_object('order_id',current_setting('test.order'),'confirmed',true));
if not exists(select 1 from jsonb_array_elements(public.lx_commerce_test_gateway('shipping')->'orders') o where o->>'id'=current_setting('test.order') and o->>'status'='picked') then raise exception 'TEST_PICK_NOT_SAVED';end if;
denied:=false;
begin perform public.lx_commerce_test_gateway('ship',jsonb_build_object('order_id',current_setting('test.order'),'confirmed',true));exception when others then if sqlerrm='COMMERCE_PACK_FIRST' then denied:=true;else raise;end if;end;
if not denied then raise exception 'TEST_PACK_FIRST_FAILED';end if;
perform public.lx_commerce_test_gateway('pack',jsonb_build_object('order_id',current_setting('test.order'),'confirmed',true));
perform public.lx_commerce_test_gateway('ship',jsonb_build_object('order_id',current_setting('test.order'),'confirmed',true));
perform public.lx_commerce_test_gateway('pick',jsonb_build_object('order_id',current_setting('test.order'),'confirmed',true));
if not exists(select 1 from jsonb_array_elements(public.lx_commerce_test_gateway('shipping')->'orders') o where o->>'id'=current_setting('test.order') and o->>'status'='shipped' and o->>'payment_status'='unpaid') then raise exception 'TEST_STATE_REGRESSION';end if;
end;$$;
reset role;
select 'PASS: owner-only pick; must pick before pack; pick retry safe; must pack before ship; no regression after shipping; COD remains unpaid' as tests;
rollback;
