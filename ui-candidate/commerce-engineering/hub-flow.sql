create table lx_commerce_private.hub_destinations(
 checkout_id uuid primary key references lx_commerce_private.checkouts(id),recipient text not null check(length(recipient) between 2 and 30),
 phone text not null check(phone ~ '^09[0-9]{8}$'),store_code text not null check(store_code ~ '^[0-9]{6}$'),
 store_name text not null check(length(store_name) between 1 and 60),store_address text not null check(length(store_address) between 1 and 160),
 shipping_method text not null default '711_cod' check(shipping_method='711_cod'),created_at timestamptz not null default now());
create table lx_commerce_private.hub_items(
 line_id uuid primary key references lx_commerce_private.orders(id),stage text not null default 'needs_pack' check(stage in ('needs_pack','ready','transit','received','picked','packed','shipped')),
 updated_at timestamptz not null default now(),actor uuid references auth.users(id));
create table lx_commerce_private.hub_events(id bigint generated always as identity primary key,line_id uuid references lx_commerce_private.orders(id),action text not null,actor uuid not null,created_at timestamptz not null default now());
create table lx_commerce_private.hub_shipments(checkout_id uuid primary key references lx_commerce_private.checkouts(id),tracking text not null unique check(tracking ~ '^[A-Za-z0-9-]{6,40}$'),cod_amount integer not null,actor uuid not null,created_at timestamptz not null default now());
alter table lx_commerce_private.hub_destinations enable row level security;
alter table lx_commerce_private.hub_items enable row level security;
alter table lx_commerce_private.hub_events enable row level security;
alter table lx_commerce_private.hub_shipments enable row level security;
revoke all on lx_commerce_private.hub_destinations,lx_commerce_private.hub_items,lx_commerce_private.hub_events,lx_commerce_private.hub_shipments from public,anon,authenticated;
insert into lx_commerce_private.hub_items(line_id,stage) select id,case when status='packed' then 'ready' else 'needs_pack' end from lx_commerce_private.orders where status<>'shipped';
create function lx_commerce_private.hub_gateway(action text,payload jsonb default '{}') returns jsonb language plpgsql security definer set search_path='' as $$
declare uid uuid:=lx_commerce_private.require_user();hq boolean;pid uuid;cid uuid;stage text;old_stage text;next_stage text;result jsonb;line record;dest jsonb;answer jsonb;tracking text;total integer;
begin
 hq:=exists(select 1 from lx_commerce_private.pricing_staff where user_id=uid and enabled);
 if payload is null or jsonb_typeof(payload)<>'object' or octet_length(payload::text)>16000 then raise exception 'HUB_INVALID_INPUT';end if;
 if action='checkout_711' then
 dest:=payload->'destination';
 if jsonb_typeof(dest) is distinct from 'object' or length(btrim(coalesce(dest->>'recipient',''))) not between 2 and 30 or coalesce(dest->>'phone','') !~ '^09[0-9]{8}$' or coalesce(dest->>'store_code','') !~ '^[0-9]{6}$' or length(btrim(coalesce(dest->>'store_name',''))) not between 1 and 60 or length(btrim(coalesce(dest->>'store_address',''))) not between 1 and 160 then raise exception 'HUB_DESTINATION_REQUIRED';end if;
 answer:=lx_commerce_private.checkout(payload);
 cid:=(answer->>'order_id')::uuid;
 insert into lx_commerce_private.hub_destinations(checkout_id,recipient,phone,store_code,store_name,store_address) values(cid,btrim(dest->>'recipient'),dest->>'phone',dest->>'store_code',btrim(dest->>'store_name'),btrim(dest->>'store_address')) on conflict do nothing;
 if not exists(select 1 from lx_commerce_private.hub_destinations where checkout_id=cid and recipient=btrim(dest->>'recipient') and phone=dest->>'phone' and store_code=dest->>'store_code' and store_name=btrim(dest->>'store_name') and store_address=btrim(dest->>'store_address')) then raise exception 'HUB_DESTINATION_CHANGED';end if;
 insert into lx_commerce_private.hub_items(line_id) select id from lx_commerce_private.orders where checkout_id=cid on conflict do nothing;
 return answer;
 elsif action in ('artisan_snapshot','hq_snapshot','buyer_snapshot') then
 if action='hq_snapshot' and not hq then raise exception 'HUB_FORBIDDEN';end if;
 select coalesce(jsonb_agg(q.obj order by q.created_at),'[]') into result from(
 select c.created_at,jsonb_build_object('id',c.id,'created_at',c.created_at,'amount',sum(o.amount),'payment_method','cod','payment_status','unpaid',
 'destination',case when action<>'artisan_snapshot' then (select to_jsonb(d)-'checkout_id' from lx_commerce_private.hub_destinations d where checkout_id=c.id) end,
 'shipment',case when action<>'artisan_snapshot' then (select jsonb_build_object('tracking',s.tracking,'cod_amount',s.cod_amount,'created_at',s.created_at) from lx_commerce_private.hub_shipments s where checkout_id=c.id) end,
 'items',jsonb_agg(jsonb_build_object('id',o.id,'product_id',p.id,'product_code',p.product_code,'name',p.name,'photo',p.photos->0->>'data','amount',o.amount,'status',coalesce(h.stage,'legacy_shipped'),
 'bag',case when action<>'buyer_snapshot' then p.bag_code end,'location',case when action<>'buyer_snapshot' then p.location end) order by o.id)) obj
 from lx_commerce_private.checkouts c join lx_commerce_private.orders o on o.checkout_id=c.id join lx_commerce_private.products p on p.id=o.product_id left join lx_commerce_private.hub_items h on h.line_id=o.id
 where (action='hq_snapshot' and hq) or (action='artisan_snapshot' and p.artisan_id=uid) or (action='buyer_snapshot' and c.buyer_id=uid)
 group by c.id,c.created_at) q;
 return jsonb_build_object('orders',result,'user_id',uid);
 end if;
 if payload->>'confirmed' is distinct from 'true' then raise exception 'HUB_CONFIRM_REQUIRED';end if;
 if action in ('artisan_pack','artisan_handover','hq_receive','hq_pick') then
 pid:=(payload->>'line_id')::uuid;
 -- Header lock also serializes whole-order pack and shipment.
 select o.checkout_id into cid from lx_commerce_private.orders o join lx_commerce_private.products p on p.id=o.product_id where o.id=pid and ((action like 'artisan_%' and p.artisan_id=uid) or (action like 'hq_%' and hq));
 if cid is null then raise exception 'HUB_FORBIDDEN';end if;
 perform 1 from lx_commerce_private.checkouts where id=cid for update;
 select h.stage into old_stage from lx_commerce_private.hub_items h where h.line_id=pid for update;
 stage:=case action when 'artisan_pack' then 'needs_pack' when 'artisan_handover' then 'ready' when 'hq_receive' then 'transit' else 'received' end;
 next_stage:=case action when 'artisan_pack' then 'ready' when 'artisan_handover' then 'transit' when 'hq_receive' then 'received' else 'picked' end;
 if old_stage=next_stage then return jsonb_build_object('ok',true,'user_id',uid);end if;
 if old_stage is distinct from stage then raise exception 'HUB_STAGE_MISMATCH';end if;
 update lx_commerce_private.hub_items set stage=next_stage,updated_at=now(),actor=uid where line_id=pid;
 insert into lx_commerce_private.hub_events(line_id,action,actor) values(pid,action,uid);
 return jsonb_build_object('ok',true,'user_id',uid);
 elsif action in ('hq_pack','hq_ship') then
 if not hq then raise exception 'HUB_FORBIDDEN';end if;
 cid:=(payload->>'order_id')::uuid;
 perform 1 from lx_commerce_private.checkouts where id=cid for update;
 if not found then raise exception 'HUB_ORDER_NOT_FOUND';end if;
 if exists(select 1 from lx_commerce_private.hub_shipments where checkout_id=cid) then
 if action='hq_ship' and exists(select 1 from lx_commerce_private.hub_shipments where checkout_id=cid and hub_shipments.tracking=payload->>'tracking') then return jsonb_build_object('ok',true,'user_id',uid);end if;
 raise exception 'HUB_ALREADY_SHIPPED';end if;
 if not exists(select 1 from lx_commerce_private.orders where checkout_id=cid) or exists(select 1 from lx_commerce_private.orders o left join lx_commerce_private.hub_items h on h.line_id=o.id where o.checkout_id=cid and (h.stage is null or h.stage<>case when action='hq_pack' then 'picked' else 'packed' end)) then raise exception 'HUB_ORDER_NOT_READY';end if;
 if action='hq_ship' then
 if not exists(select 1 from lx_commerce_private.hub_destinations where checkout_id=cid) then raise exception 'HUB_DESTINATION_REQUIRED';end if;
 tracking:=btrim(coalesce(payload->>'tracking',''));
 if tracking !~ '^[A-Za-z0-9-]{6,40}$' then raise exception 'HUB_TRACKING_REQUIRED';end if;
 select sum(amount) into total from lx_commerce_private.orders where checkout_id=cid;
 if coalesce(payload->>'cod_amount','') !~ '^[0-9]+$' or (payload->>'cod_amount')::int<>total then raise exception 'HUB_COD_MISMATCH';end if;
 insert into lx_commerce_private.hub_shipments(checkout_id,tracking,cod_amount,actor) values(cid,tracking,total,uid);
 update lx_commerce_private.orders set status='shipped',shipped_at=now() where checkout_id=cid;
 update lx_commerce_private.products set state='shipped' where id in(select product_id from lx_commerce_private.orders where checkout_id=cid);
 end if;
 update lx_commerce_private.hub_items set stage=case when action='hq_pack' then 'packed' else 'shipped' end,updated_at=now(),actor=uid where line_id in(select id from lx_commerce_private.orders where checkout_id=cid);
 insert into lx_commerce_private.hub_events(line_id,action,actor) select id,action,uid from lx_commerce_private.orders where checkout_id=cid;
 return jsonb_build_object('ok',true,'user_id',uid);
 else raise exception 'HUB_ACTION_NOT_ALLOWED';end if;
end;$$;
revoke all on function lx_commerce_private.hub_gateway(text,jsonb) from public,anon;
grant execute on function lx_commerce_private.hub_gateway(text,jsonb) to authenticated;
create function public.lx_hub_test_gateway(p_action text,p_payload jsonb default '{}') returns jsonb language sql security invoker set search_path='' as $$select lx_commerce_private.hub_gateway(p_action,p_payload)$$;
revoke all on function public.lx_hub_test_gateway(text,jsonb) from public,anon;
grant execute on function public.lx_hub_test_gateway(text,jsonb) to authenticated;
-- Close old direct-to-buyer endpoints, including private-schema execute grants.
revoke execute on function lx_commerce_private.fulfil_order(text,jsonb),lx_commerce_private.pick_batch(jsonb),lx_commerce_private.checkout(jsonb) from authenticated;
create or replace function public.lx_commerce_test_gateway(p_action text,p_payload jsonb default '{}') returns jsonb language plpgsql security invoker set search_path='' as $$
begin
 if p_action='reserve_item_code' then return lx_commerce_private.reserve_item_code(p_payload);
 elsif p_action in ('checkout','pick_batch','pack_order','ship_order','pack','ship','order','pick') then raise exception 'COMMERCE_HUB_FLOW_REQUIRED';
 elsif p_action='my_orders' then return lx_commerce_private.hub_gateway('buyer_snapshot','{}');
 elsif p_action='shipping' then return lx_commerce_private.hub_gateway('artisan_snapshot','{}');
 else return lx_commerce_private.gateway(p_action,p_payload);end if;
end;$$;
