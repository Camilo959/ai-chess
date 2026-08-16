-- Esquema de AI Chess (Etapa 5). Ejecutar con: npx tsx scripts/migrate-db.ts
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

create index if not exists games_created_at_idx on games (created_at desc);
create index if not exists games_status_idx on games (status);
create index if not exists games_white_provider_idx on games (white_provider_id);
create index if not exists games_black_provider_idx on games (black_provider_id);
