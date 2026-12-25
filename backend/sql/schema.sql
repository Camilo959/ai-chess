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

-- Etapa 14: login. Quién creó cada partida y si contó en su límite diario.
alter table games add column if not exists owner_id uuid;
alter table games add column if not exists server_quota boolean not null default false;
-- El frontend lleva la clave pública de Supabase, que da acceso a su API: con RLS
-- activado y sin políticas, esa API no puede leer ni escribir ninguna tabla.
alter table games enable row level security;

-- Claves de API propias, cifradas por el backend (USER_KEYS_SECRET).
create table if not exists user_keys (
  user_id uuid not null,
  service text not null,
  secret text not null,
  saved_at timestamptz not null default now(),
  primary key (user_id, service)
);
alter table user_keys enable row level security;

-- Partidas de cada persona con la cuota del servidor, por día (UTC).
create table if not exists daily_games (
  user_id uuid not null,
  day date not null,
  games int not null,
  primary key (user_id, day)
);
alter table daily_games enable row level security;

-- Etapa 16: partidas entre dos personas (sitios, reloj, tablas y revancha).
alter table games add column if not exists duel jsonb;

-- Etapa 17: la IA de una persona contra la de otra (modelo, estrategia y cuota de cada lado).
alter table games add column if not exists ai_duel jsonb;

-- Apodo público de cada persona. Dos no pueden tener el mismo, sin mirar mayúsculas.
create table if not exists players (
  user_id uuid primary key,
  alias text not null
);
create unique index if not exists players_alias_idx on players (lower(alias));
alter table players enable row level security;

-- Etapa 18: en qué partidas se usó cada clave propia. Se guarda 90 días.
create table if not exists key_uses (
  user_id uuid not null,
  game_id uuid not null,
  provider_id text not null,
  requests int not null,
  last_at timestamptz not null,
  primary key (user_id, game_id, provider_id)
);
create index if not exists key_uses_last_at_idx on key_uses (last_at);
alter table key_uses enable row level security;

-- Partidas de hoy de quien borró su cuenta, para que volver a entrar no dé otras. La huella
-- no permite saber de quién es, y la fila se elimina al día siguiente.
create table if not exists deleted_quota (
  fingerprint text not null,
  day date not null,
  games int not null,
  primary key (fingerprint, day)
);
alter table deleted_quota enable row level security;

create index if not exists games_created_at_idx on games (created_at desc);
create index if not exists games_status_idx on games (status);
create index if not exists games_white_provider_idx on games (white_provider_id);
create index if not exists games_black_provider_idx on games (black_provider_id);
