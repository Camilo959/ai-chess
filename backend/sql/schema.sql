-- Esquema de AI Chess. Ejecutar con: npx tsx scripts/migrate-db.ts
-- Se puede ejecutar las veces que haga falta: solo añade lo que falte.
create table if not exists games (
  id uuid primary key,
  created_at timestamptz not null,
  finished_at timestamptz,
  moves jsonb not null default '[]',
  move_reasonings jsonb not null default '[]',
  status text not null default 'ACTIVE',
  winner text check (winner in ('white', 'black', 'draw')),
  white_provider_id text,
  black_provider_id text,
  outcome jsonb
);

-- Etapa 8: modo de las IAs (con o sin lista de legales) y partidas en pausa.
alter table games add column if not exists ai_mode text check (ai_mode in ('guided', 'unguided'));
alter table games add column if not exists pause jsonb;
-- Hasta la Etapa 8 todas las IAs recibían la lista de legales.
update games set ai_mode = 'guided'
  where ai_mode is null and white_provider_id is not null and black_provider_id is not null;

-- Etapa 11: valoraciones de Stockfish y resumen por bando.
alter table games add column if not exists analysis jsonb;

-- Etapa 13: torneos. La tabla solo la usa el backend, que se conecta como dueño:
-- con RLS activado y sin políticas, la API pública de Supabase no la puede leer.
create table if not exists tournaments (
  id uuid primary key,
  created_at timestamptz not null,
  data jsonb not null
);
alter table tournaments enable row level security;
alter table games add column if not exists tournament_id uuid;
create index if not exists games_tournament_idx on games (tournament_id) where tournament_id is not null;

create index if not exists games_created_at_idx on games (created_at desc);
create index if not exists games_status_idx on games (status);
create index if not exists games_white_provider_idx on games (white_provider_id);
create index if not exists games_black_provider_idx on games (black_provider_id);
