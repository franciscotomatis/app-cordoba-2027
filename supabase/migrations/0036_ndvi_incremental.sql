-- Serie de NDVI incremental.
--
-- Hasta ahora, cada vez que se abría un lote con la serie vencida se volvía a
-- pedir el año entero a Copernicus (73 tramos de 5 días) aunque lo nuevo fuera
-- una sola pasada del satélite. Ahora se pide solo lo que falta desde la última
-- vez. Para eso hace falta recordar contra qué se midió la nubosidad.
--
-- El filtro de nubes compara los píxeles válidos de cada fecha contra la fecha
-- más despejada. En un pedido chico de dos o tres tramos esa referencia sale
-- sesgada (si todas están nubladas, la "más despejada" también lo está y pasa
-- el filtro). Por eso se guarda la referencia de la serie completa.
alter table ndvi_consulta
  add column if not exists validos_referencia integer;
