-- Jalankan seluruh isi file ini di Supabase: SQL Editor > New query > paste > Run

create table if not exists kraepelin_config (
  id int primary key default 1,
  rows int not null default 36,
  cols int not null default 20,
  col_seconds int not null default 25,
  test_name text not null default 'Tes Kraepelin'
);

insert into kraepelin_config (id) values (1)
on conflict (id) do nothing;

create table if not exists kraepelin_results (
  id uuid primary key default gen_random_uuid(),
  name text,
  position text,
  contact text,
  created_at timestamptz default now(),
  config jsonb,
  col_stats jsonb,
  total_attempted int,
  total_correct int,
  accuracy numeric,
  avg_per_col numeric,
  speed_score numeric,
  stdev numeric,
  cv numeric,
  consistency_score numeric,
  trend text,
  composite_score int
);

-- Supaya app bisa baca/tulis pakai anon key tanpa login (paling sederhana untuk pemula).
-- Catatan: ini berarti siapa pun yang tahu URL & anon key bisa akses data ini.
-- Kalau nanti butuh lebih aman, aktifkan RLS dan tambahkan policy + login HRD.
alter table kraepelin_config disable row level security;
alter table kraepelin_results disable row level security;
