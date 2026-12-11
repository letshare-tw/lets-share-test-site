
create function lx_commerce_private.pick_batch(payload jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare uid uuid:=lx_commerce_private.require_user();header uuid;ids uuid[];n int;
begin
 if payload is null or jsonb_typeof(payload)<>'object' or octet_length(payload::text)>10000 or payload->>'confirmed' is distinct from 'true' or jsonb_typeof(payload->'line_ids') is distinct from 'array' then raise exception 'COMMERCE_INVALID_INPUT';end if;
 header:=(payload->>'order_id')::uuid;
 select array_agg(v::uuid order by v::uuid) into ids from jsonb_array_elements_text(payload->'line_ids') v;
 n:=coalesce(array_length(ids,1),0);
 if n not between 1 and 10 or (select count(distinct x) from unnest(ids) x)<>n then raise exception 'COMMERCE_INVALID_INPUT';end if;
 perform 1 from lx_commerce_private.checkouts where id=header for update;
 if (select count(*) from lx_commerce_private.orders o join lx_commerce_private.products p on p.id=o.product_id where o.checkout_id=header and o.id=any(ids) and p.artisan_id=uid)<>n then raise exception 'COMMERCE_ORDER_NOT_ALLOWED';end if;
 perform 1 from lx_commerce_private.orders where id=any(ids) order by id for update;
 update lx_commerce_private.orders set status='picked',picked_at=now() where id=any(ids) and status='ordered';
 return jsonb_build_object('ok',true,'order_id',header,'count',n);
end;$$;
revoke all on function lx_commerce_private.pick_batch(jsonb) from public,anon;
grant execute on function lx_commerce_private.pick_batch(jsonb) to authenticated;
create or replace function public.lx_commerce_test_gateway(p_action text,p_payload jsonb default '{}')
returns jsonb language plpgsql security invoker set search_path='' as $$
begin
 if p_action='checkout' then return lx_commerce_private.checkout(p_payload);
 elsif p_action='pick_batch' then return lx_commerce_private.pick_batch(p_payload);
 elsif p_action in ('shipping','my_orders') then return lx_commerce_private.order_snapshot(p_action);
 elsif p_action in ('pack_order','ship_order') then return lx_commerce_private.fulfil_order(p_action,p_payload);
 elsif p_action in ('pack','ship','order') then raise exception 'COMMERCE_USE_CHECKOUT_ORDER';
 else return lx_commerce_private.gateway(p_action,p_payload);end if;
end;$$;
