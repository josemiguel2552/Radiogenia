-- El formulario de contacto pasa a ser la única entrada al producto: se
-- acabaron las suscripciones individuales y solo se atiende a clínicas y
-- hospitales. Pide más datos para poder preparar una propuesta. Todas las
-- columnas son opcionales: los contactos anteriores no las tienen.
alter table public.enterprise_inquiries
  add column if not exists role text,
  add column if not exists phone text,
  add column if not exists institution text,
  add column if not exists country text,
  add column if not exists radiologists text,
  add column if not exists local_interest boolean not null default false;
