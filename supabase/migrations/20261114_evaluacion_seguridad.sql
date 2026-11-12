-- Evaluación ciega: dos validaciones añadidas.
-- 1) Errores de cada conclusión frente al dictado (auditoría de las reglas).
-- 2) Clasificación de cada hallazgo por el radiólogo (validación de las
--    etiquetas de gravedad y de la referencia automática).
alter table evaluacion_respuestas add column if not exists errores text[];

create table if not exists evaluacion_hallazgos (
  evaluador_id uuid not null references evaluacion_evaluadores(id) on delete cascade,
  caso_id text not null,
  idx integer not null,
  gravedad text check (gravedad in ('grave', 'relevante', 'incidental')),
  en_conclusion boolean,
  actualizado timestamptz not null default now(),
  primary key (evaluador_id, caso_id, idx)
);
alter table evaluacion_hallazgos enable row level security;
