-- Eventos de tiempo severo informados por la prensa (granizo, viento, heladas,
-- inundaciones...). Una vez por día /api/noticias/actualizar busca titulares en
-- Google Noticias, Claude decide cuáles cuentan un evento que ya pasó y en qué
-- localidad, y Georef (API oficial de nombres geográficos) la ubica.
--
-- Una noticia puede dar varias filas: una por cada localidad afectada.
create table if not exists noticia_evento (
  id bigint generated always as identity primary key,
  enlace text not null,
  titulo text not null,
  medio text,
  publicada_en timestamptz not null,
  fecha_evento date,
  tipo text not null check (tipo in (
    'granizo', 'viento', 'tormenta', 'helada', 'inundacion', 'tornado', 'sequia', 'incendio', 'otro'
  )),
  severidad smallint not null default 1 check (severidad between 1 and 3),
  resumen text not null,
  lugar text not null,
  provincia text,
  -- Qué tan fino es el punto: la localidad nombrada, su departamento, la
  -- provincia entera o, si la nota no dice dónde, la ciudad del medio.
  precision text not null check (precision in ('localidad', 'departamento', 'provincia', 'medio')),
  lat double precision not null,
  lon double precision not null,
  creado_en timestamptz not null default now(),
  unique (enlace, lugar)
);

create index if not exists noticia_evento_publicada_idx on noticia_evento (publicada_en desc);

alter table noticia_evento enable row level security;

-- Son noticias públicas: cualquier usuario autenticado las ve. Escribe solo el
-- servidor con la clave de servicio (que no pasa por RLS); borra un admin.
drop policy if exists "noticia_evento_select" on noticia_evento;
create policy "noticia_evento_select" on noticia_evento for select
  using (auth.uid() is not null);

drop policy if exists "noticia_evento_delete_admin" on noticia_evento;
create policy "noticia_evento_delete_admin" on noticia_evento for delete
  using (auth_role() = 'admin');

-- Titulares que ya leyó Claude, para no volver a mandarlos (y pagarlos) en la
-- corrida siguiente. Solo lo usa el servidor: RLS activo y sin políticas.
create table if not exists noticia_titular_visto (
  enlace text primary key,
  visto_en timestamptz not null default now()
);

alter table noticia_titular_visto enable row level security;
