
create or replace function lx_commerce_private.checkout(payload jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare uid uuid:=auth.uid();item jsonb;results jsonb:='[]';n int;
begin
 if uid is null then raise exception 'COMMERCE_LOGIN_REQUIRED';end if;
 if not lx_registration_private.is_registration_test_user(uid) then raise exception 'COMMERCE_TEST_ACCOUNT_ONLY';end if;
 if not exists(select 1 from public.profiles where id=uid and registration_completed_at is not null) then raise exception 'COMMERCE_REGISTRATION_REQUIRED';end if;
 if payload is null or jsonb_typeof(payload)<>'object' or octet_length(payload::text)>10000 or payload->>'confirm_test_only' is distinct from 'true' or jsonb_typeof(payload->'items') is distinct from 'array' then raise exception 'COMMERCE_INVALID_INPUT';end if;
 n:=jsonb_array_length(payload->'items');
 if n not between 1 and 10 or (select count(distinct v->>'product_id') from jsonb_array_elements(payload->'items') v)<>n or (select count(distinct v->>'command_id') from jsonb_array_elements(payload->'items') v)<>n then raise exception 'COMMERCE_CART_INVALID';end if;
 for item in select v from jsonb_array_elements(payload->'items') v order by v->>'product_id' loop
  results:=results||jsonb_build_array(lx_commerce_private.gateway('order',item||jsonb_build_object('confirm_test_only',true)));
 end loop;
 return jsonb_build_object('orders',results,'user_id',uid);
end;$$;
revoke all on function lx_commerce_private.checkout(jsonb) from public,anon;
grant execute on function lx_commerce_private.checkout(jsonb) to authenticated;
create or replace function public.lx_commerce_test_gateway(p_action text,p_payload jsonb default '{}')
returns jsonb language sql security invoker set search_path='' as $$
select case when p_action='checkout' then lx_commerce_private.checkout(p_payload) else lx_commerce_private.gateway(p_action,p_payload) end;$$;
