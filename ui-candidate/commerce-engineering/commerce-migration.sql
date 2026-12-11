
create schema if not exists lx_commerce_private;
revoke all on schema lx_commerce_private from public,anon,authenticated;
create table lx_commerce_private.products(
 id uuid primary key default gen_random_uuid(),
 artisan_id uuid not null references auth.users(id),
 source_id text not null,
 bag_code text not null,
 name text not null check(length(name) between 1 and 60),
 category text not null check(category in ('上衣','外套')),
 chest numeric not null check(chest between 25 and 90 and mod(chest,.5)=0),
 length_cm numeric not null check(length_cm between 35 and 140 and mod(length_cm,.5)=0),
 location text not null check(length(location) between 1 and 60),
 condition text not null check(length(condition)<=300),
 photos jsonb not null,
 price integer not null default 100 check(price=100),
 state text not null default 'listed' check(state in ('listed','reserved','shipped')),
 created_at timestamptz not null default now(),
 unique(artisan_id,source_id)
);
create table lx_commerce_private.orders(
 id uuid primary key default gen_random_uuid(),
 buyer_id uuid not null references auth.users(id),
 product_id uuid not null unique references lx_commerce_private.products(id),
 command_id uuid not null,
 amount integer not null check(amount=100),
 payment_method text not null default 'cod' check(payment_method='cod'),
 payment_status text not null default 'unpaid' check(payment_status='unpaid'),
 status text not null default 'ordered' check(status in ('ordered','packed','shipped')),
 created_at timestamptz not null default now(),
 packed_at timestamptz, shipped_at timestamptz,
 unique(buyer_id,command_id)
);
alter table lx_commerce_private.products enable row level security;
alter table lx_commerce_private.orders enable row level security;
revoke all on all tables in schema lx_commerce_private from public,anon,authenticated;
create or replace function lx_commerce_private.gateway(action text,payload jsonb default '{}')
returns jsonb language plpgsql security definer set search_path='' as $$
declare uid uuid:=auth.uid(); rowp lx_commerce_private.products; rowo lx_commerce_private.orders;
 item jsonb; photo jsonb; code text; n int; cmd uuid; pid uuid; oid uuid; result jsonb;
begin
 if uid is null then raise exception 'COMMERCE_LOGIN_REQUIRED';end if;
 if not lx_registration_private.is_registration_test_user(uid) then raise exception 'COMMERCE_TEST_ACCOUNT_ONLY';end if;
 if not exists(select 1 from public.profiles where id=uid and registration_completed_at is not null) then raise exception 'COMMERCE_REGISTRATION_REQUIRED';end if;
 if payload is null or jsonb_typeof(payload)<>'object' or octet_length(payload::text)>4500000 then raise exception 'COMMERCE_INVALID_INPUT';end if;
 if action='import_bag' then
  if not exists(select 1 from lx_artisan_private.workspaces where owner_id=uid and enabled) then raise exception 'COMMERCE_ARTISAN_REQUIRED';end if;
  code:=payload->>'bag';
  select (b->>'count')::int into n from jsonb_array_elements(lx_artisan_private.receiving_snapshot()) b where b->>'id'=code and b->>'state'='received';
  if n is null then raise exception 'COMMERCE_BAG_NOT_RECEIVED';end if;
  if jsonb_typeof(payload->'items') is distinct from 'array' or jsonb_array_length(payload->'items')<>n or n>30 then raise exception 'COMMERCE_BAG_COUNT_MISMATCH';end if;
  perform pg_advisory_xact_lock(hashtextextended(uid::text||code,0));
  if (select count(distinct v->>'id') from jsonb_array_elements(payload->'items') v)<>n then raise exception 'COMMERCE_DUPLICATE_ITEM';end if;
  if exists(select 1 from lx_commerce_private.products p where p.artisan_id=uid and p.bag_code=code and not exists(select 1 from jsonb_array_elements(payload->'items') v where v->>'id'=p.source_id)) then raise exception 'COMMERCE_BAG_ALREADY_IMPORTED';end if;
  for item in select * from jsonb_array_elements(payload->'items') loop
   if item->>'id' !~ '^LOCAL-ITEM-[0-9a-f-]{36}$' or item->>'id' is null or jsonb_typeof(item->'photos') is distinct from 'array' then raise exception 'COMMERCE_ITEM_INVALID';end if;
   if jsonb_array_length(item->'photos') not between 1 and 3 then raise exception 'COMMERCE_PHOTO_REQUIRED';end if;
   for photo in select * from jsonb_array_elements(item->'photos') loop
    if photo->>'data' is null or length(photo->>'data')>140000 or photo->>'data' !~ '^data:image/jpeg;base64,[A-Za-z0-9+/=]+$' or photo->>'view' not in ('正面','反面','背面','瑕疵') then raise exception 'COMMERCE_PHOTO_INVALID';end if;
   end loop;
   insert into lx_commerce_private.products(artisan_id,source_id,bag_code,name,category,chest,length_cm,location,condition,photos)
   values(uid,item->>'id',code,btrim(item->>'name'),item->>'category',(item->>'chestCm')::numeric,(item->>'lengthCm')::numeric,btrim(item->>'location'),coalesce(nullif(btrim(item->>'condition'),''),'一無一'),item->'photos')
   on conflict(artisan_id,source_id) do nothing;
   if exists(select 1 from lx_commerce_private.products where artisan_id=uid and source_id=item->>'id' and bag_code<>code) then raise exception 'COMMERCE_SOURCE_CONFLICT';end if;
  end loop;
  return jsonb_build_object('imported',n,'user_id',uid);
 elsif action='order' then
  if payload->>'confirm_test_only' is distinct from 'true' then raise exception 'COMMERCE_CONFIRM_REQUIRED';end if;
  cmd:=(payload->>'command_id')::uuid;pid:=(payload->>'product_id')::uuid;
  if cmd is null or pid is null then raise exception 'COMMERCE_INVALID_INPUT';end if;
  perform pg_advisory_xact_lock(hashtextextended(uid::text||cmd::text,0));
  select * into rowo from lx_commerce_private.orders where buyer_id=uid and command_id=cmd;
  if found then
   if rowo.product_id<>pid then raise exception 'COMMERCE_COMMAND_REUSED';end if;
   return to_jsonb(rowo);
  end if;
  select * into rowp from lx_commerce_private.products where id=pid for update;
  if not found or rowp.state<>'listed' then raise exception 'COMMERCE_SOLD_OUT';end if;
  insert into lx_commerce_private.orders(buyer_id,product_id,command_id,amount) values(uid,pid,cmd,rowp.price) returning * into rowo;
  update lx_commerce_private.products set state='reserved' where id=pid;
  return to_jsonb(rowo);
 elsif action in ('pack','ship') then
  if payload->>'confirmed' is distinct from 'true' then raise exception 'COMMERCE_CONFIRM_REQUIRED';end if;
  oid:=(payload->>'order_id')::uuid;
  select o.* into rowo from lx_commerce_private.orders o join lx_commerce_private.products p on p.id=o.product_id where o.id=oid and p.artisan_id=uid for update of o;
  if not found then raise exception 'COMMERCE_ORDER_NOT_ALLOWED';end if;
  if action='pack' then
   if rowo.status='ordered' then update lx_commerce_private.orders set status='packed',packed_at=now() where id=oid;end if;
  else
   if rowo.status='ordered' then raise exception 'COMMERCE_PACK_FIRST';end if;
   if rowo.status='packed' then
    update lx_commerce_private.orders set status='shipped',shipped_at=now() where id=oid;
    update lx_commerce_private.products set state='shipped' where id=rowo.product_id;
   end if;
  end if;
  return jsonb_build_object('ok',true);
 elsif action='market' then
  select coalesce(jsonb_agg(to_jsonb(p)-'artisan_id'-'source_id'-'location' order by p.created_at desc),'[]') into result from lx_commerce_private.products p where state='listed';
  return jsonb_build_object('products',result,'user_id',uid,'test_only',true);
 elsif action in ('my_orders','shipping') then
  select coalesce(jsonb_agg(jsonb_build_object('id',o.id,'amount',o.amount,'status',o.status,'payment_method',o.payment_method,'payment_status',o.payment_status,'created_at',o.created_at,'product_id',p.id,'name',p.name,'photo',p.photos->0->>'data','bag',case when action='shipping' then p.bag_code end,'location',case when action='shipping' then p.location end,'source_id',case when action='shipping' then p.source_id end) order by o.created_at desc),'[]') into result
  from lx_commerce_private.orders o join lx_commerce_private.products p on p.id=o.product_id where (action='my_orders' and o.buyer_id=uid) or (action='shipping' and p.artisan_id=uid);
  return jsonb_build_object('orders',result,'user_id',uid);
 else raise exception 'COMMERCE_ACTION_NOT_ALLOWED';end if;
end;$$;
revoke all on function lx_commerce_private.gateway(text,jsonb) from public,anon;
grant usage on schema lx_commerce_private to authenticated;
grant execute on function lx_commerce_private.gateway(text,jsonb) to authenticated;
create or replace function public.lx_commerce_test_gateway(p_action text,p_payload jsonb default '{}')
returns jsonb language sql security invoker set search_path='' as $$select lx_commerce_private.gateway(p_action,p_payload);$$;
revoke all on function public.lx_commerce_test_gateway(text,jsonb) from public,anon;
grant execute on function public.lx_commerce_test_gateway(text,jsonb) to authenticated;
