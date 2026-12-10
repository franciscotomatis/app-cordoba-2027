-- App "Riesgo de lote" (para bancos y aseguradoras): convive en el mismo proyecto que
-- Multirriesgo pero con tablas propias (prefijo rl_) y su propio permiso de entrada.
-- Cada usuario ve solo sus lotes; el administrador ve todos.

insert into permisos_rol (rol, clave, permitido) values
  ('admin', 'app:riesgo', true),
  ('perito', 'app:riesgo', false),
  ('cliente', 'app:riesgo', false),
  ('lectura', 'app:riesgo', false)
on conflict (rol, clave) do nothing;

create or replace function rl_puede() returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce((select permitido from permisos_rol
                   where rol = auth_role() and clave = 'app:riesgo'), false)
$$;

create table if not exists rl_lote (
  id uuid primary key default gen_random_uuid(),
  usuario_id uuid not null default auth.uid() references auth.users on delete cascade,
  nombre text not null check (length(nombre) between 1 and 120),
  titular text,
  cuit text,
  notas text,
  geom geometry(MultiPolygon, 4326) not null,
  hectareas numeric generated always as (round((st_area(geom::geography) / 10000)::numeric, 1)) stored,
  creado timestamptz not null default now()
);
create index if not exists rl_lote_usuario on rl_lote (usuario_id);

create table if not exists rl_informe (
  id uuid primary key default gen_random_uuid(),
  lote_id uuid not null references rl_lote on delete cascade,
  estado text not null default 'pendiente' check (estado in ('pendiente', 'procesando', 'listo', 'error')),
  pedido timestamptz not null default now(),
  iniciado timestamptz,
  terminado timestamptz,
  avance text,
  error text,
  resultado jsonb,
  capas jsonb
);
create index if not exists rl_informe_lote on rl_informe (lote_id, pedido desc);
create index if not exists rl_informe_pendiente on rl_informe (pedido) where estado = 'pendiente';

alter table rl_lote enable row level security;
alter table rl_informe enable row level security;

drop policy if exists rl_lote_propios on rl_lote;
create policy rl_lote_propios on rl_lote for all
  using (rl_puede() and (usuario_id = auth.uid() or auth_role() = 'admin'))
  with check (rl_puede() and usuario_id = auth.uid());

drop policy if exists rl_informe_ver on rl_informe;
create policy rl_informe_ver on rl_informe for select
  using (exists (select 1 from rl_lote l where l.id = lote_id));

-- Desde la web solo se piden informes; los completa el procesador con su propia conexión.
drop policy if exists rl_informe_pedir on rl_informe;
create policy rl_informe_pedir on rl_informe for insert
  with check (estado = 'pendiente' and resultado is null and capas is null
              and exists (select 1 from rl_lote l where l.id = lote_id));

-- Lotes con la geometría en GeoJSON, para el mapa.
create or replace view rl_lote_vista with (security_invoker = true) as
  select l.id, l.nombre, l.titular, l.cuit, l.notas, l.hectareas, l.creado, l.usuario_id,
         st_asgeojson(l.geom)::jsonb as geojson,
         i.estado as informe_estado, i.pedido as informe_pedido, i.terminado as informe_terminado
  from rl_lote l
  left join lateral (select estado, pedido, terminado from rl_informe
                     where lote_id = l.id order by pedido desc limit 1) i on true;

-- Alta de un lote desde un GeoJSON (dibujado o subido); devuelve el id y pide el primer informe.
create or replace function rl_crear_lote(p_nombre text, p_titular text, p_cuit text, p_geojson jsonb)
returns uuid language plpgsql security invoker set search_path = public as $$
declare
  g geometry;
  nuevo uuid;
begin
  g := st_multi(st_collectionextract(st_makevalid(st_setsrid(st_geomfromgeojson(p_geojson::text), 4326)), 3));
  if g is null or st_isempty(g) then
    raise exception 'La geometría no es un polígono válido';
  end if;
  if st_area(g::geography) > 200000000 then
    raise exception 'El lote supera las 20.000 ha';
  end if;
  insert into rl_lote (nombre, titular, cuit, geom) values (p_nombre, p_titular, p_cuit, st_force2d(g))
    returning id into nuevo;
  insert into rl_informe (lote_id) values (nuevo);
  return nuevo;
end $$;

grant select on rl_lote_vista to authenticated;
grant execute on function rl_crear_lote(text, text, text, jsonb) to authenticated;
