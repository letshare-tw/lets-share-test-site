
begin;
select set_config('test.owner','80fcf7ae-101f-41b3-bcf2-9212706ac733',true),set_config('test.source','LOCAL-ITEM-'||gen_random_uuid(),true);
set local role authenticated;
select set_config('request.jwt.claim.sub',current_setting('test.owner'),true);
do $$declare a jsonb;b jsonb;c jsonb;begin
a:=public.lx_commerce_test_gateway('reserve_item_code',jsonb_build_object('source_id',current_setting('test.source')));
b:=public.lx_commerce_test_gateway('reserve_item_code',jsonb_build_object('source_id',current_setting('test.source')));
c:=public.lx_commerce_test_gateway('reserve_item_code',jsonb_build_object('source_id','LOCAL-ITEM-'||gen_random_uuid()));
if a->>'product_code'<>b->>'product_code' or a->>'product_code'=c->>'product_code' or a->>'product_code'!~'^LS-[0-9]{8,}$' then raise exception 'TEST_CODE_RESERVATION';end if;
perform set_config('test.code',a->>'product_code',true);
end;$$;
reset role;
insert into lx_commerce_private.products(artisan_id,source_id,product_code,bag_code,name,category,chest,length_cm,location,condition,photos)
values(current_setting('test.owner')::uuid,current_setting('test.source'),'FAKE-CODE','ROLLBACK-SKU','品號回滾測試','上衣',48,62,'001','一無一','[{"view":"正面","data":"data:image/jpeg;base64,/9j/"}]');
do $$begin
if not exists(select 1 from lx_commerce_private.products where source_id=current_setting('test.source') and product_code=current_setting('test.code')) then raise exception 'TEST_IMPORT_CHANGED_CODE';end if;
end;$$;
select jsonb_build_object('same_item_retry','PASS','different_items_unique','PASS','server_overrides_supplied_code','PASS','reserved_code_retained_on_import','PASS','anon_reserve_denied',not has_function_privilege('anon','public.lx_commerce_test_gateway(text,jsonb)','EXECUTE'),'direct_registry_denied',not has_table_privilege('authenticated','lx_commerce_private.product_codes','SELECT')) as tests;
rollback;
