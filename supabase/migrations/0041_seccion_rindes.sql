-- Sección Rindes (rindes oficiales por departamento y simulador por punto). Es información
-- pública, sin datos de lotes ni clientes. Arranca visible solo para el administrador; los
-- demás roles se habilitan desde Administración.
insert into permisos_rol (rol, clave, permitido) values
  ('admin', 'seccion:rindes', true),
  ('perito', 'seccion:rindes', false),
  ('cliente', 'seccion:rindes', false),
  ('lectura', 'seccion:rindes', false)
on conflict (rol, clave) do nothing;
