-- Sección Tiempo (tope nuboso y noticias del tiempo). Es información pública
-- de la región, sin datos de lotes ni clientes: la ven todos los roles.
-- Como el resto, se puede apagar por rol desde Administración.
insert into permisos_rol (rol, clave, permitido) values
  ('admin', 'seccion:tiempo', true),
  ('perito', 'seccion:tiempo', true),
  ('cliente', 'seccion:tiempo', true),
  ('lectura', 'seccion:tiempo', true)
on conflict (rol, clave) do nothing;
