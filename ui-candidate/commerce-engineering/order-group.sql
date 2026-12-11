
create table lx_commerce_private.checkouts(
 id uuid primary key default gen_random_uuid(),
 buyer_id uuid not null references auth.users(id),
 checkout_key text not null,
 created_at timestamptz not null default now(),
 unique(buyer_id,checkout_key)
);
alter table lx_commerce_private.checkouts enable row level security;
revoke all on lx_commerce_private.checkouts from public,anon,authenticated;
alter table lx_commerce_private.orders add column checkout_id uuid references lx_commerce_private.checkouts(id);
create index orders_checkout_id_idx on lx_commerce_private.orders(checkout_id);
-- Existing two lines have identical buyer and transaction timestamp; user confirmed one checkout.
insert into lx_commerce_private.checkouts(buyer_id,checkout_key,created_at)
select buyer_id,'legacy:'||created_at::text,created_at from lx_commerce_private.orders group by buyer_id,created_at;
update lx_commerce_private.orders o set checkout_id=c.id from lx_commerce_private.checkouts c where c.buyer_id=o.buyer_id and c.checkout_key='legacy:'||o.created_at::text;
create function lx_commerce_private.require_user() returns uuid language plpgsql security definer set search_path='' as $$
declare uid uuid:=auth.uid();begin
 if uid is null then raise exception 'COMMERCE_LOGIN_REQUIRED';end if;
 if not lx_registration_private.is_registration_test_user(uid) then raise exception 'COMMERCE_TEST_ACCOUNT_ONLY';end if;
 if not exists(select 1 from public.profiles where id=uid and registration_completed_at is not null) then raise exception 'COMMERCE_REGISTRATION_REQUIRED';end if;
 return uid;
end;$$;
revoke all on function lx_commerce_private.require_user() from public,anon,authenticated;
create or replace function lx_commerce_private.checkout(payload jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare uid uuid:=lx_commerce_private.require_user();item jsonb;results jsonb:='[]';n int;key text;header uuid;line jsonb;
begin
 if payload is null or jsonb_typeof(payload)<>'object' or octet_length(payload::text)>10000 or payload->>'confirm_test_only' is distinct from 'true' or jsonb_typeof(payload->'items') is distinct from 'array' then raise exception 'COMMERCE_INVALID_INPUT';end if;
 n:=jsonb_array_length(payload->'items');
 if n not between 1 and 10 or (select count(distinct v->>'product_id') from jsonb_array_elements(payload->'items') v)<>n or (select count(distinct v->>'command_id') from jsonb_array_elements(payload->'items') v)<>n then raise exception 'COMMERCE_CART_INVALID';end if;
 select md5(jsonb_agg(jsonb_build_object('product_id',v->>'product_id','command_id',v->>'command_id') order by v->>'product_id')::text) into key from jsonb_array_elements(payload->'items') v;
 perform pg_advisory_xact_lock(hashtextextended(uid::text||key,0));
 insert into lx_commerce_private.checkouts(buyer_id,checkout_key) values(uid,key) on conflict(buyer_id,checkout_key) do nothing;
 select id into header from lx_commerce_private.checkouts where buyer_id=uid and checkout_key=key;
 for item in select v from jsonb_array_elements(payload->'items') v order by v->>'product_id' loop
  line:=lx_commerce_private.gateway('order',item||jsonb_build_object('confirm_test_only',true));
  if exists(select 1 from lx_commerce_private.orders where id=(line->>'id')::uuid and checkout_id is not null and checkout_id<>header) then raise exception 'COMMERCE_CHECKOUT_REUSED';end if;
  update lx_commerce_private.orders set checkout_id=header where id=(line->>'id')::uuid;
  results:=results||jsonb_build_array(line||jsonb_build_object('checkout_id',header));
 end loop;
 return jsonb_build_object('order_id',header,'orders',results,'user_id',uid);
end;$$;
create function lx_commerce_private.order_snapshot(mode text)
returns jsonb language plpgsql security definer set search_path='' as $$
declare uid uuid:=lx_commerce_private.require_user();result jsonb;begin
 if mode not in ('my_orders','shipping') then raise exception 'COMMERCE_ACTION_NOT_ALLOWED';end if;
 select coalesce(jsonb_agg(q.obj order by q.created_at desc),'[]') into result from (
 select c.created_at,jsonb_build_object(
 'id',c.id,'created_at',c.created_at,'amount',sum(o.amount),
 'order_total',(select sum(x.amount) from lx_commerce_private.orders x where x.checkout_id=c.id),
 'payment_method','cod','payment_status','unpaid',
 'status',case when bool_or(o.status='ordered') then 'ordered' when bool_or(o.status='picked') then 'picked' when bool_or(o.status='packed') then 'packed' else 'shipped' end,
 'all_picked',bool_and(o.status<>'ordered'),
 'other_artisans',exists(select 1 from lx_commerce_private.orders x join lx_commerce_private.products y on y.id=x.product_id where x.checkout_id=c.id and y.artisan_id<>uid),
 'items',jsonb_agg(jsonb_build_object('id',o.id,'product_id',p.id,'name',p.name,'photo',p.photos->0->>'data','amount',o.amount,'status',o.status,
 'bag',case when mode='shipping' then p.bag_code end,'location',case when mode='shipping' then p.location end) order by o.created_at,o.id)) obj
 from lx_commerce_private.checkouts c join lx_commerce_private.orders o on o.checkout_id=c.id join lx_commerce_private.products p on p.id=o.product_id
 where (mode='my_orders' and c.buyer_id=uid) or (mode='shipping' and p.artisan_id=uid)
 group by c.id,c.created_at
 ) q;
 return jsonb_build_object('orders',result,'user_id',uid);
end;$$;
revoke all on function lx_commerce_private.order_snapshot(text) from public,anon;
grant execute on function lx_commerce_private.order_snapshot(text) to authenticated;
create function lx_commerce_private.fulfil_order(action text,payload jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare uid uuid:=lx_commerce_private.require_user();header uuid;ids uuid[];begin
 if action not in ('pack_order','ship_order') or payload->>'confirmed' is distinct from 'true' then raise exception 'COMMERCE_CONFIRM_REQUIRED';end if;
 header:=(payload->>'order_id')::uuid;
 -- Header lock serializes package transitions for this checkout.
 perform 1 from lx_commerce_private.checkouts where id=header for update;
 select array_agg(o.id order by o.id) into ids from lx_commerce_private.orders o join lx_commerce_private.products p on p.id=o.product_id where o.checkout_id=header and p.artisan_id=uid;
 if ids is null then raise exception 'COMMERCE_ORDER_NOT_ALLOWED';end if;
 perform 1 from lx_commerce_private.orders where id=any(ids) order by id for update;
 if exists(select 1 from lx_commerce_private.orders where id=any(ids) and status='ordered') then raise exception 'COMMERCE_PICK_ALL_FIRST';end if;
 if action='pack_order' then
  update lx_commerce_private.orders set status='packed',packed_at=now() where id=any(ids) and status='picked';
 else
  if exists(select 1 from lx_commerce_private.orders where id=any(ids) and status='picked') then raise exception 'COMMERCE_PACK_FIRST';end if;
  update lx_commerce_private.orders set status='shipped',shipped_at=now() where id=any(ids) and status='packed';
  update lx_commerce_private.products set state='shipped' where id in (select product_id from lx_commerce_private.orders where id=any(ids) and status='shipped');
 end if;
 return jsonb_build_object('ok',true,'order_id',header);
end;$$;
revoke all on function lx_commerce_private.fulfil_order(text,jsonb) from public,anon;
grant execute on function lx_commerce_private.fulfil_order(text,jsonb) to authenticated;
create or replace function public.lx_commerce_test_gateway(p_action text,p_payload jsonb default '{}')
returns jsonb language plpgsql security invoker set search_path='' as $$
begin
 if p_action='checkout' then return lx_commerce_private.checkout(p_payload);
 elsif p_action in ('shipping','my_orders') then return lx_commerce_private.order_snapshot(p_action);
 elsif p_action in ('pack_order','ship_order') then return lx_commerce_private.fulfil_order(p_action,p_payload);
 elsif p_action in ('pack','ship','order') then raise exception 'COMMERCE_USE_CHECKOUT_ORDER';
 else return lx_commerce_private.gateway(p_action,p_payload);end if;
end;$$;
