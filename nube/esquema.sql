-- Colita · copia compartida entre los equipos de una misma persona (v3.1)
-- El servidor guarda solo bloques cifrados: la llave sale del código de emparejamiento y nunca llega aquí.
-- Nadie lee las tablas directamente (RLS sin políticas); todo pasa por estas cuatro funciones.

create table if not exists public.colita_spaces (
  space text primary key check (space ~ '^[0-9a-f]{64}$'),
  ver bigint not null default 0,
  bytes bigint not null default 0,
  created_at timestamptz not null default now(),
  last_seen timestamptz not null default now()
);
create table if not exists public.colita_sync (
  space text not null references public.colita_spaces(space) on delete cascade,
  id text not null check (id ~ '^[0-9a-f]{40}$'),
  ver bigint not null,
  data bytea,
  deleted boolean not null default false,
  updated_at timestamptz not null default now(),
  primary key (space, id)
);
create index if not exists colita_sync_ver on public.colita_sync (space, ver);
comment on table public.colita_sync is 'Colita: datos cifrados en el equipo (AES-GCM). Acceso solo por colita_open / colita_pull / colita_put / colita_wipe.';
alter table public.colita_spaces enable row level security;
alter table public.colita_sync enable row level security;
revoke all on public.colita_spaces, public.colita_sync from anon, authenticated;

-- abre un espacio; con p_create lo crea si no existe
create or replace function public.colita_open(p_space text, p_create boolean default false)
returns jsonb language plpgsql security definer set search_path to '' as $$
declare s public.colita_spaces;
begin
  if p_space is null or p_space !~ '^[0-9a-f]{64}$' then return jsonb_build_object('ok', false, 'err', 'id'); end if;
  update public.colita_spaces set last_seen = now() where space = p_space returning * into s;
  if found then return jsonb_build_object('ok', true, 'nuevo', false, 'ver', s.ver, 'bytes', s.bytes); end if;
  if not p_create then return jsonb_build_object('ok', false, 'err', 'no-existe'); end if;
  if (select count(*) from public.colita_spaces) >= 40 then return jsonb_build_object('ok', false, 'err', 'lleno'); end if;
  insert into public.colita_spaces(space) values (p_space) on conflict do nothing;
  return jsonb_build_object('ok', true, 'nuevo', true, 'ver', 0, 'bytes', 0);
end $$;

-- lo que cambió después de p_since, por tandas de alrededor de 1 MB (para que avance con poca señal)
create or replace function public.colita_pull(p_space text, p_since bigint default 0)
returns jsonb language plpgsql stable security definer set search_path to '' as $$
declare s public.colita_spaces; r jsonb; hasta bigint; n int; total int;
begin
  select * into s from public.colita_spaces where space = p_space;
  if not found then return jsonb_build_object('ok', false, 'err', 'no-existe'); end if;
  if s.ver <= p_since then return jsonb_build_object('ok', true, 'rows', '[]'::jsonb, 'more', false, 'upto', s.ver, 'bytes', s.bytes); end if;
  with c as (
    select id, ver, deleted, data, sum(coalesce(length(data), 0)) over (order by ver) acc, row_number() over (order by ver) rn
    from public.colita_sync where space = p_space and ver > p_since and ver <= s.ver),
  e as (select * from c where rn = 1 or (acc <= 1000000 and rn <= 300))
  select (select count(*) from e), (select count(*) from c), (select max(ver) from e),
         (select jsonb_agg(jsonb_build_object('id', id, 'ver', ver, 'del', deleted, 'data', translate(encode(data, 'base64'), E'\n', '')) order by ver) from e)
    into n, total, hasta, r;
  return jsonb_build_object('ok', true, 'rows', coalesce(r, '[]'::jsonb), 'more', total > n, 'upto', case when total > n then hasta else s.ver end, 'bytes', s.bytes);
end $$;

-- guarda una tanda [{id, base, data|null, del}]; cada fila entra solo si nadie la cambió desde «base»
create or replace function public.colita_put(p_space text, p_rows jsonb)
returns jsonb language plpgsql security definer set search_path to '' as $$
declare s public.colita_spaces; f jsonb; o public.colita_sync; d bytea; dif bigint; v bigint; res jsonb := '[]'::jsonb; borra boolean; antes bigint; otros bigint;
begin
  if jsonb_typeof(p_rows) is distinct from 'array' or jsonb_array_length(p_rows) > 200 then return jsonb_build_object('ok', false, 'err', 'filas'); end if;
  select * into s from public.colita_spaces where space = p_space for update;
  if not found then return jsonb_build_object('ok', false, 'err', 'no-existe'); end if;
  antes := s.ver; v := s.ver; select coalesce(sum(bytes), 0) into otros from public.colita_spaces where space <> p_space;
  for f in select * from jsonb_array_elements(p_rows) loop
    if coalesce(f->>'id', '') !~ '^[0-9a-f]{40}$' or length(coalesce(f->>'data', '')) > 7000000 then res := res || jsonb_build_object('id', f->>'id', 'ok', false, 'err', 'fila'); continue; end if;
    borra := coalesce((f->>'del')::boolean, false); d := case when borra then null else decode(coalesce(f->>'data', ''), 'base64') end;
    if not borra and length(d) < 29 then res := res || jsonb_build_object('id', f->>'id', 'ok', false, 'err', 'fila'); continue; end if;
    o := null; select * into o from public.colita_sync where space = p_space and id = f->>'id';
    if coalesce(o.ver, 0) <> coalesce((f->>'base')::bigint, 0) then res := res || jsonb_build_object('id', f->>'id', 'ok', false, 'err', 'conflicto'); continue; end if;
    dif := coalesce(length(d), 0) - coalesce(length(o.data), 0);
    if dif > 0 and (s.bytes + dif > 120000000 or otros + s.bytes + dif > 180000000) then res := res || jsonb_build_object('id', f->>'id', 'ok', false, 'err', 'lleno'); continue; end if;
    v := v + 1; s.bytes := s.bytes + dif;
    insert into public.colita_sync(space, id, ver, data, deleted, updated_at) values (p_space, f->>'id', v, d, borra, now())
      on conflict (space, id) do update set ver = excluded.ver, data = excluded.data, deleted = excluded.deleted, updated_at = now();
    res := res || jsonb_build_object('id', f->>'id', 'ok', true, 'ver', v);
  end loop;
  update public.colita_spaces set ver = v, bytes = s.bytes, last_seen = now() where space = p_space;
  return jsonb_build_object('ok', true, 'antes', antes, 'ver', v, 'res', res, 'bytes', s.bytes);
end $$;

-- borra el espacio entero (cambiar de código o dejar de sincronizar)
create or replace function public.colita_wipe(p_space text)
returns jsonb language plpgsql security definer set search_path to '' as $$
begin
  delete from public.colita_spaces where space = p_space;
  return jsonb_build_object('ok', found);
end $$;

revoke all on function public.colita_open(text, boolean), public.colita_pull(text, bigint), public.colita_put(text, jsonb), public.colita_wipe(text) from public;
grant execute on function public.colita_open(text, boolean), public.colita_pull(text, bigint), public.colita_put(text, jsonb), public.colita_wipe(text) to anon, authenticated, service_role;
