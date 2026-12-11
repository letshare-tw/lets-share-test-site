
begin;
select set_config('test.owner','80fcf7ae-101f-41b3-bcf2-9212706ac733',true),set_config('test.code','ROLLBACK-'||gen_random_uuid(),true),set_config('test.source','LOCAL-ITEM-'||gen_random_uuid(),true);
insert into lx_artisan_private.workspaces(owner_id) values(current_setting('test.owner')::uuid) on conflict do nothing;
insert into lx_artisan_private.test_bags(owner_id,bag_code,clothing_count,status,received_at) values(current_setting('test.owner')::uuid,current_setting('test.code'),1,'received',now());
set local role authenticated;
select set_config('request.jwt.claim.sub',current_setting('test.owner'),true);
do $$declare payload jsonb;denied boolean:=false;r jsonb;begin
payload:=jsonb_build_object('bag',current_setting('test.code'),'items',jsonb_build_array(jsonb_build_object('id',current_setting('test.source'),'name','回滾上架驗證','category','上衣','chestCm',48,'lengthCm',62,'location','001','photos',jsonb_build_array(jsonb_build_object('view','正面','data','data:image/jpeg;base64,/9j/')))));
r:=public.lx_commerce_test_gateway('import_bag',payload);
r:=public.lx_commerce_test_gateway('import_bag',payload);
if (select count(*) from jsonb_array_elements(public.lx_commerce_test_gateway('market')->'products') p where p->>'bag_code'=current_setting('test.code'))<>1 then raise exception 'TEST_DUPLICATE_IMPORT';end if;
begin perform public.lx_commerce_test_gateway('import_bag',jsonb_set(payload,'{bag}','"NOT-RECEIVED"'));exception when others then if sqlerrm='COMMERCE_BAG_NOT_RECEIVED' then denied:=true;else raise;end if;end;
if not denied then raise exception 'TEST_UNRECEIVED_BAG';end if;
denied:=false;
begin perform public.lx_commerce_test_gateway('import_bag',jsonb_set(payload,'{items}','[]'));exception when others then if sqlerrm='COMMERCE_BAG_COUNT_MISMATCH' then denied:=true;else raise;end if;end;
if not denied then raise exception 'TEST_ITEM_COUNT';end if;
end;$$;
reset role;
select jsonb_build_object('import','PASS','idempotent_import','PASS','unreceived_bag_denial','PASS','item_count_denial','PASS') as tests;
rollback;