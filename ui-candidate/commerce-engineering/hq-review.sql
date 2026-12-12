-- HQ-TEST-01. Only the independent test project.
alter table lx_commerce_private.products drop constraint products_price_check;
alter table lx_commerce_private.products add constraint products_price_check check(price between 50 and 1000 and price%10=0);
alter table lx_commerce_private.products drop constraint products_state_check;
alter table lx_commerce_private.products add constraint products_state_check check(state in ('pending_review','rejected','listed','reserved','shipped'));
alter table lx_commerce_private.products alter column state set default 'pending_review';
alter table lx_commerce_private.products add column reviewed_by uuid references auth.users(id),add column reviewed_at timestamptz,add column review_note text,add column listed_at timestamptz;
create table lx_commerce_private.pricing_staff(user_id uuid primary key references auth.users(id),enabled boolean not null default true);
alter table lx_commerce_private.pricing_staff enable row level security;
revoke all on lx_commerce_private.pricing_staff from public,anon,authenticated;
insert into lx_commerce_private.pricing_staff(user_id) select id from auth.users where lower(email)='sys@yougo.com.tw' and email_confirmed_at is not null;
create table lx_commerce_private.product_reviews(
 command_id uuid primary key,product_id uuid not null references lx_commerce_private.products(id),
 reviewer_id uuid not null references auth.users(id),action text not null check(action in ('approve','reject')),
 price integer,note text not null,created_at timestamptz not null default now(),unique(product_id));
alter table lx_commerce_private.product_reviews enable row level security;
revoke all on lx_commerce_private.product_reviews from public,anon,authenticated;
-- Only previously available and unpurchased fixtures enter the initial review queue.
update lx_commerce_private.products p set state='pending_review' where p.state='listed' and not exists(select 1 from lx_commerce_private.orders o where o.product_id=p.id);
create function lx_commerce_private.hq_gateway(action text,payload jsonb default '{}') returns jsonb language plpgsql security definer set search_path='' as $$
declare uid uuid:=auth.uid();p lx_commerce_private.products;r lx_commerce_private.product_reviews;pid uuid;cmd uuid;amount integer;note text;items jsonb;
begin
 if uid is null then raise exception 'HQ_LOGIN_REQUIRED';end if;
 if not exists(select 1 from lx_commerce_private.pricing_staff s where s.user_id=uid and s.enabled) then raise exception 'HQ_FORBIDDEN';end if;
 if not lx_registration_private.is_registration_test_user(uid) or not exists(select 1 from public.profiles where id=uid and registration_completed_at is not null) then raise exception 'HQ_FORBIDDEN';end if;
 if payload is null or jsonb_typeof(payload)<>'object' or octet_length(payload::text)>4000 then raise exception 'HQ_INVALID_INPUT';end if;
 if action='list' then
 select coalesce(jsonb_agg(jsonb_build_object('id',x.id,'product_code',x.product_code,'name',x.name,'category',x.category,'bag_code',x.bag_code,'chest',x.chest,'length_cm',x.length_cm,'condition',x.condition,'location',x.location,'photos',x.photos,'state',x.state,'price',x.price,'created_at',x.created_at,'reviewed_at',x.reviewed_at,'review_note',x.review_note,'artisan_name',coalesce(pr.display_name,'樂享職人')) order by x.created_at,x.id),'[]'::jsonb) into items from lx_commerce_private.products x left join public.profiles pr on pr.id=x.artisan_id;
 return jsonb_build_object('user_id',uid,'products',items);
 elsif action in ('approve','reject') then
 if payload->>'confirmed' is distinct from 'true' then raise exception 'HQ_CONFIRM_REQUIRED';end if;
 pid:=(payload->>'product_id')::uuid;cmd:=(payload->>'command_id')::uuid;note:=btrim(coalesce(payload->>'note',''));
 if pid is null or cmd is null or length(note)>300 then raise exception 'HQ_INVALID_INPUT';end if;
 if action='approve' then
 if coalesce(payload->>'price','') !~ '^[0-9]{2,4}$' then raise exception 'HQ_INVALID_PRICE';end if;
 amount:=(payload->>'price')::int;
 if amount not between 50 and 1000 or amount%10<>0 then raise exception 'HQ_INVALID_PRICE';end if;
 end if;
 perform pg_advisory_xact_lock(hashtextextended(cmd::text,0));
 select * into r from lx_commerce_private.product_reviews where command_id=cmd;
 if found then
 if r.product_id<>pid or r.reviewer_id<>uid or r.action<>action or r.price is distinct from amount or r.note<>note then raise exception 'HQ_COMMAND_REUSED';end if;
 return jsonb_build_object('ok',true,'user_id',uid,'product_id',pid);
 end if;
 select * into p from lx_commerce_private.products where id=pid for update;
 if not found or p.state<>'pending_review' or exists(select 1 from lx_commerce_private.orders where product_id=pid) then raise exception 'HQ_ALREADY_REVIEWED';end if;
 insert into lx_commerce_private.product_reviews(command_id,product_id,reviewer_id,action,price,note) values(cmd,pid,uid,action,amount,note);
 update lx_commerce_private.products set state=case when action='approve' then 'listed' else 'rejected' end,price=coalesce(amount,price),reviewed_by=uid,reviewed_at=now(),review_note=note,listed_at=case when action='approve' then now() end where id=pid;
 return jsonb_build_object('ok',true,'user_id',uid,'product_id',pid);
 else raise exception 'HQ_ACTION_NOT_ALLOWED';end if;
end;$$;
revoke all on function lx_commerce_private.hq_gateway(text,jsonb) from public,anon;
grant execute on function lx_commerce_private.hq_gateway(text,jsonb) to authenticated;
create function public.lx_hq_test_gateway(p_action text,p_payload jsonb default '{}') returns jsonb language sql security invoker set search_path='' as $$select lx_commerce_private.hq_gateway(p_action,p_payload)$$;
revoke all on function public.lx_hq_test_gateway(text,jsonb) from public,anon;
grant execute on function public.lx_hq_test_gateway(text,jsonb) to authenticated;
