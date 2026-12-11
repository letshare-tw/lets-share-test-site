
create table lx_commerce_private.product_codes(
 serial_num bigint generated always as identity primary key,
 owner_id uuid not null references auth.users(id),
 source_id text not null,
 product_code text generated always as ('LS-'||lpad(serial_num::text,greatest(8,length(serial_num::text)),'0')) stored unique,
 created_at timestamptz not null default now(),
 unique(owner_id,source_id)
);
alter table lx_commerce_private.product_codes enable row level security;
revoke all on lx_commerce_private.product_codes from public,anon,authenticated;
revoke all on sequence lx_commerce_private.product_codes_serial_num_seq from public,anon,authenticated;
insert into lx_commerce_private.product_codes(owner_id,source_id) select artisan_id,source_id from lx_commerce_private.products order by created_at,id;
alter table lx_commerce_private.products add column product_code text;
update lx_commerce_private.products p set product_code=c.product_code from lx_commerce_private.product_codes c where c.owner_id=p.artisan_id and c.source_id=p.source_id;
alter table lx_commerce_private.products alter column product_code set not null;
alter table lx_commerce_private.products add constraint products_product_code_key unique(product_code);
create function lx_commerce_private.assign_product_code() returns trigger language plpgsql security definer set search_path='' as $$
begin
 insert into lx_commerce_private.product_codes(owner_id,source_id) values(new.artisan_id,new.source_id) on conflict(owner_id,source_id) do nothing;
 select c.product_code into new.product_code from lx_commerce_private.product_codes c where c.owner_id=new.artisan_id and c.source_id=new.source_id;
 return new;
end;$$;
revoke all on function lx_commerce_private.assign_product_code() from public,anon,authenticated;
create trigger assign_product_code before insert on lx_commerce_private.products for each row execute function lx_commerce_private.assign_product_code();
create function lx_commerce_private.reserve_item_code(payload jsonb) returns jsonb language plpgsql security definer set search_path='' as $$
declare uid uuid:=lx_commerce_private.require_user();source text:=payload->>'source_id';code text;
begin
 if source is null or source !~ '^LOCAL-ITEM-[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' or octet_length(payload::text)>1000 then raise exception 'COMMERCE_ITEM_INVALID';end if;
 if not exists(select 1 from lx_artisan_private.workspaces where owner_id=uid and enabled) then raise exception 'COMMERCE_ARTISAN_REQUIRED';end if;
 insert into lx_commerce_private.product_codes(owner_id,source_id) values(uid,source) on conflict(owner_id,source_id) do nothing;
 select product_code into code from lx_commerce_private.product_codes where owner_id=uid and source_id=source;
 return jsonb_build_object('user_id',uid,'source_id',source,'product_code',code);
end;$$;
revoke all on function lx_commerce_private.reserve_item_code(jsonb) from public,anon;
grant execute on function lx_commerce_private.reserve_item_code(jsonb) to authenticated;
CREATE OR REPLACE FUNCTION lx_commerce_private.order_snapshot(mode text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
 'items',jsonb_agg(jsonb_build_object('id',o.id,'product_id',p.id,'product_code',p.product_code,'name',p.name,'photo',p.photos->0->>'data','amount',o.amount,'status',o.status,
 'bag',case when mode='shipping' then p.bag_code end,'location',case when mode='shipping' then p.location end) order by o.created_at,o.id)) obj
 from lx_commerce_private.checkouts c join lx_commerce_private.orders o on o.checkout_id=c.id join lx_commerce_private.products p on p.id=o.product_id
 where (mode='my_orders' and c.buyer_id=uid) or (mode='shipping' and p.artisan_id=uid)
 group by c.id,c.created_at
 ) q;
 return jsonb_build_object('orders',result,'user_id',uid);
end;$function$;
create or replace function public.lx_commerce_test_gateway(p_action text,p_payload jsonb default '{}')
returns jsonb language plpgsql security invoker set search_path='' as $$
begin
 if p_action='reserve_item_code' then return lx_commerce_private.reserve_item_code(p_payload);
 elsif p_action='checkout' then return lx_commerce_private.checkout(p_payload);
 elsif p_action='pick_batch' then return lx_commerce_private.pick_batch(p_payload);
 elsif p_action in ('shipping','my_orders') then return lx_commerce_private.order_snapshot(p_action);
 elsif p_action in ('pack_order','ship_order') then return lx_commerce_private.fulfil_order(p_action,p_payload);
 elsif p_action in ('pack','ship','order') then raise exception 'COMMERCE_USE_CHECKOUT_ORDER';
 else return lx_commerce_private.gateway(p_action,p_payload);end if;
end;$$;