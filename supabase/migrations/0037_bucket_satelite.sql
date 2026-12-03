-- Imágenes de satélite para las capas del mapa (tope nuboso de GOES-19).
--
-- Es el único bucket público: son derivados de datos abiertos de NOAA, iguales
-- para todos los usuarios, y se renuevan cada 10 minutos. Con un bucket privado
-- habría que firmar una URL por cuadro y por usuario sin ganar nada.
--
-- Escribe solo el proceso de GitHub Actions con la clave de servicio, que no
-- pasa por RLS: por eso no hay políticas de escritura.
insert into storage.buckets (id, name, public)
values ('satelite', 'satelite', true)
on conflict (id) do update set public = true;
