
begin;
select set_config('test.owner','80fcf7ae-101f-41b3-bcf2-9212706ac733',true),set_config('test.buyer','fde806fd-659d-4456-940b-0dc46fdf398e',true),set_config('test.product',gen_random_uuid()::text,true),set_config('test.command',gen_random_uuid()::text,true);
insert into lx_commerce_private.products(id,artisan_id,source_id,bag_code,name,category,chest,length_cm,location,condition,photos)
values(current_setting('test.product')::uuid,current_setting('test.owner')::uuid,'LOCAL-ITEM-'||gen_random_uuid(),'ROLLBACK-ONLY','交易回滾驗證','上衣',48,62,'TEST','一無一','[{"view":"正面","data":"data:image/jpeg;base64,/9j/"}]');
set local role authenticated;
select set_config('request.jwt.claim.sub',current_setting('test.buyer'),true);
do $$
declare first_order jsonb; second_order jsonb; denied boolean:=false;
begin
first_order:=public.lx_commerce_test_gateway('order',jsonb_build_object('product_id',current_setting('test.product'),'command_id',current_setting('test.command'),'confirm_test_only',true));
second_order:=public.lx_commerce_test_gateway('order',jsonb_build_object('product_id',current_setting('test.product'),'command_id',current_setting('test.command'),'confirm_test_only',true));
if first_order->>'id'<>second_order->>'id' or first_order->>'payment_method'<>'cod' or first_order->>'payment_status'<>'unpaid' or (first_order->>'amount')::int<>100 then raise exception 'TEST_IDEMPOTENCY_COD_FAILED';end if;
perform set_config('test.order',first_order->>'id',true);
begin perform public.lx_commerce_test_gateway('pack',jsonb_build_object('order_id',first_order->>'id','confirmed',true));exception when others then if sqlerrm='COMMERCE_ORDER_NOT_ALLOWED' then denied:=true;else raise;end if;end;
if not denied then raise exception 'TEST_CROSS_OWNER_FAILED';end if;
denied:=false;
begin perform public.lx_commerce_test_gateway('order',jsonb_build_object('product_id',current_setting('test.product'),'command_id',gen_random_uuid(),'confirm_test_only',true));exception when others then if sqlerrm='COMMERCE_SOLD_OUT' then denied:=true;else raise;end if;end;
if not denied then raise exception 'TEST_OVERSALE_FAILED';end if;
if jsonb_array_length(public.lx_commerce_test_gateway('shipping')->'orders')<>0 then
 if exists(select 1 from jsonb_array_elements(public.lx_commerce_test_gateway('shipping')->'orders') x where x->>'id'=current_setting('test.order')) then raise exception 'TEST_PRIVATE_ORDER_LEAK';end if;end if;
end;$$;
select set_config('request.jwt.claim.sub',current_setting('test.owner'),true);
do $$declare denied boolean:=false;begin
begin perform public.lx_commerce_test_gateway('ship',jsonb_build_object('order_id',current_setting('test.order'),'confirmed',true));exception when others then if sqlerrm='COMMERCE_PACK_FIRST' then denied:=true;else raise;end if;end;
if not denied then raise exception 'TEST_SKIP_PACK_FAILED';end if;
perform public.lx_commerce_test_gateway('pack',jsonb_build_object('order_id',current_setting('test.order'),'confirmed',true));
perform public.lx_commerce_test_gateway('ship',jsonb_build_object('order_id',current_setting('test.order'),'confirmed',true));
perform public.lx_commerce_test_gateway('ship',jsonb_build_object('order_id',current_setting('test.order'),'confirmed',true));
if not exists(select 1 from jsonb_array_elements(public.lx_commerce_test_gateway('shipping')->'orders') x where x->>'id'=current_setting('test.order') and x->>'status'='shipped' and x->>'payment_status'='unpaid') then raise exception 'TEST_SHIP_COD_FAILED';end if;
end;$$;
reset role;
select jsonb_build_object('cod','PASS','idempotent_order','PASS','oversale_denial','PASS','cross_owner_denial','PASS','pack_before_ship','PASS','ship_retry','PASS','anon_execute_denied',not has_function_privilege('anon','public.lx_commerce_test_gateway(text,jsonb)','EXECUTE'),'direct_table_denied',not has_table_privilege('authenticated','lx_commerce_private.products','INSERT')) as tests;
rollback;
