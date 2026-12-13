alter table lx_commerce_private.hub_items add column rider_delivered_at timestamptz;
create function lx_commerce_private.rider_delivery(action text,payload jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
 uid uuid:=lx_commerce_private.require_user();
 w uuid; rider text:=payload->>'rider'; result jsonb;
begin
 select id into w from lx_rider_private.workspaces where owner_id=uid and enabled;
 if w is null or rider not in ('rider1','rider2') or rider is null then raise exception 'HUB_FORBIDDEN'; end if;
 if action='rider_deliver' then
 update lx_commerce_private.hub_items h set rider_delivered_at=now()
 from lx_commerce_private.orders o join lx_commerce_private.products p on p.id=o.product_id
 join lx_commerce_private.rider_collections c on c.checkout_id=o.checkout_id and c.artisan_id=p.artisan_id
 where h.line_id=o.id and o.id=(payload->>'line_id')::uuid and h.stage='transit' and h.rider_delivered_at is null and c.workspace_id=w and c.rider_key=rider;
 if not found then raise exception 'HUB_STAGE_MISMATCH';end if;
 insert into lx_commerce_private.hub_events(line_id,action,actor) values((payload->>'line_id')::uuid,action,uid);
 elsif action<>'rider_deliveries' then raise exception 'HUB_FORBIDDEN';end if;
 select coalesce(jsonb_agg(jsonb_build_object('id',o.id,'order_id',o.checkout_id,'code',p.product_code,'name',p.name,'delivered',h.rider_delivered_at is not null) order by o.checkout_id,o.id),'[]') into result
 from lx_commerce_private.hub_items h join lx_commerce_private.orders o on o.id=h.line_id join lx_commerce_private.products p on p.id=o.product_id join lx_commerce_private.rider_collections c on c.checkout_id=o.checkout_id and c.artisan_id=p.artisan_id
 where h.stage='transit' and c.workspace_id=w and c.rider_key=rider;
 return jsonb_build_object('user_id',uid,'items',result);
end $$;
revoke all on function lx_commerce_private.rider_delivery(text,jsonb) from public, anon;
grant execute on function lx_commerce_private.rider_delivery(text,jsonb) to authenticated;
create or replace function public.lx_hub_test_gateway(p_action text,p_payload jsonb default '{}') returns jsonb language plpgsql security invoker set search_path='' as $$
begin
 if p_action in ('rider_deliveries','rider_deliver') then return lx_commerce_private.rider_delivery(p_action,p_payload);end if;
 if p_action in ('rider_queue','rider_claim','rider_pickup') then return lx_commerce_private.rider_collection(p_action,p_payload); end if;
 if p_action='artisan_handover' then raise exception 'HUB_FORBIDDEN'; end if;
 return lx_commerce_private.hub_gateway(p_action,p_payload);
end $$;