// Diagnóstico de seguridad: contesta lo mismo que el linter de Supabase, pero
// contra la base real. Es de solo lectura, no escribe nada.
//
//   node scripts/chequeo-rls.mjs
import { Client } from "pg";

process.loadEnvFile?.(".env.local");

const db = new Client({ connectionString: process.env.MIGRATION_DB_URL });
await db.connect();

const q = async (titulo, sql) => {
  const { rows } = await db.query(sql);
  console.log(`\n=== ${titulo} ===`);
  if (!rows.length) console.log("  (nada)");
  else for (const r of rows) console.log("  " + JSON.stringify(r));
};

await q("TABLAS PUBLIC SIN RLS", `
  select c.relname as tabla, c.relrowsecurity as rls, pg_get_userbyid(c.relowner) as dueno
  from pg_class c join pg_namespace n on n.oid = c.relnamespace
  where n.nspname = 'public' and c.relkind = 'r' and not c.relrowsecurity
  order by 1`);

await q("TABLAS CON RLS PERO SIN NINGUNA POLITICA", `
  select c.relname as tabla
  from pg_class c join pg_namespace n on n.oid = c.relnamespace
  where n.nspname = 'public' and c.relkind = 'r' and c.relrowsecurity
    and not exists (select 1 from pg_policy p where p.polrelid = c.oid)
  order by 1`);

await q("VISTAS SIN security_invoker", `
  select c.relname as vista
  from pg_class c join pg_namespace n on n.oid = c.relnamespace
  where n.nspname = 'public' and c.relkind = 'v'
    and coalesce(array_to_string(c.reloptions, ','), '') not like '%security_invoker=true%'
  order by 1`);

await q("PERMISOS DE anon SOBRE TABLAS SIN RLS", `
  select g.table_name as tabla, string_agg(distinct g.privilege_type, ', ') as permisos
  from information_schema.role_table_grants g
  join pg_class c on c.relname = g.table_name
  join pg_namespace n on n.oid = c.relnamespace and n.nspname = 'public'
  where g.table_schema = 'public' and g.grantee = 'anon' and not c.relrowsecurity
  group by 1 order by 1`);

await db.end();
