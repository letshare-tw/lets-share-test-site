create table lx_commerce_private.rider_collections (
 checkout_id uuid references lx_commerce_private.checkouts(id), artisan_id uuid not null,
 workspace_id uuid not null references lx_rider_private.workspaces(id), rider_key text not null,
 vehicle_id uuid not null, primary key(checkout_id, artisan_id)
);
alter table lx_commerce_private.rider_collections enable row level security;
revoke all on lx_commerce_private.rider_collections from public, anon, authenticated;

create function lx_commerce_private.rider_collection(action text, payload jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
 uid uuid := lx_commerce_private.require_user();
 w uuid; rider text := payload->>'rider'; vehicle uuid := (payload->>'vehicle')::uuid;
 cid uuid := (payload->>'order_id')::uuid; artisan uuid := (payload->>'artisan')::uuid;
 item uuid := (payload->>'line_id')::uuid; result jsonb;
begin
 select id into w from lx_rider_private.workspaces where owner_id=uid and enabled;
 if w is null or rider is null or vehicle is null or not lx_rider_private.qualified(w,rider,vehicle) then raise exception 'HUB_FORBIDDEN'; end if;
 if action='rider_queue' then
 select coalesce(jsonb_agg(to_jsonb(q) order by q.order_id),'[]') into result from (
 select o.checkout_id order_id,p.artisan_id artisan,c.workspace_id is not null mine,
 jsonb_agg(jsonb_build_object('id',o.id,'name',p.name,'code',p.product_code,'bag',p.bag_code) order by o.id) items
 from lx_commerce_private.hub_items h join lx_commerce_private.orders o on o.id=h.line_id
 join lx_commerce_private.products p on p.id=o.product_id
 left join lx_commerce_private.rider_collections c on c.checkout_id=o.checkout_id and c.artisan_id=p.artisan_id
 where h.stage='ready' and (c.workspace_id is null or (c.workspace_id=w and c.rider_key=rider))
 group by o.checkout_id,p.artisan_id,c.workspace_id) q;
 return jsonb_build_object('user_id',uid,'tasks',result);
 end if;
 perform 1 from lx_commerce_private.checkouts where id=cid for update;
 if action='rider_claim' then
 if not exists(select 1 from lx_commerce_private.orders o join lx_commerce_private.products p on p.id=o.product_id join lx_commerce_private.hub_items h on h.line_id=o.id where o.checkout_id=cid and p.artisan_id=artisan and h.stage='ready') then raise exception 'HUB_STAGE_MISMATCH'; end if;
 insert into lx_commerce_private.rider_collections values(cid,artisan,w,rider,vehicle) on conflict do nothing;
 end if;
 if not exists(select 1 from lx_commerce_private.rider_collections c where c.checkout_id=cid and c.artisan_id=artisan and c.workspace_id=w and c.rider_key=rider) then raise exception 'HUB_FORBIDDEN'; end if;
 if action='rider_pickup' then
 update lx_commerce_private.hub_items h set stage='transit',actor=uid,updated_at=now()
 from lx_commerce_private.orders o join lx_commerce_private.products p on p.id=o.product_id
 where h.line_id=o.id and o.id=item and o.checkout_id=cid and p.artisan_id=artisan and h.stage='ready' and upper(trim(payload->>'code'))=p.product_code;
 if not found then raise exception 'HUB_ITEM_MISMATCH'; end if;
 insert into lx_commerce_private.hub_events(line_id,action,actor) values(item,'rider_pickup',uid);
 elsif action<>'rider_claim' then raise exception 'HUB_FORBIDDEN'; end if;
 return jsonb_build_object('user_id',uid,'ok',true);
end $$;
revoke all on function lx_commerce_private.rider_collection(text,jsonb) from public,anon;
grant execute on function lx_commerce_private.rider_collection(text,jsonb) to authenticated;
create or replace function public.lx_hub_test_gateway(p_action text,p_payload jsonb default '{}') returns jsonb language plpgsql security invoker set search_path='' as $$
begin
 if p_action in ('rider_queue','rider_claim','rider_pickup') then return lx_commerce_private.rider_collection(p_action,p_payload); end if;
 if p_action='artisan_handover' then raise exception 'HUB_FORBIDDEN'; end if;
 return lx_commerce_private.hub_gateway(p_action,p_payload);
end $$;