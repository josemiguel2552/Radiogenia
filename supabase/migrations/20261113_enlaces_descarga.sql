-- Enlaces de descarga de la versión local (radiogen.ai/descarga/<token>).
-- Cada enlace vale 30 días desde la primera descarga. Solo se guarda el
-- hash del token. Sin políticas: solo el servidor (service role) accede.
create table if not exists public.descarga_enlaces (
  id uuid primary key default gen_random_uuid(),
  token_hash text not null unique,
  etiqueta text not null,
  creado timestamptz not null default now(),
  primera_descarga timestamptz,
  ultima_descarga timestamptz,
  descargas integer not null default 0,
  dias integer not null default 30,
  revocado boolean not null default false
);
alter table public.descarga_enlaces enable row level security;
