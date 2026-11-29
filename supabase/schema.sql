create extension if not exists "pgcrypto";

create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  display_name text,
  avatar_url text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.categories (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  name text not null,
  color text not null,
  icon text,
  created_at timestamptz not null default now()
);

create table if not exists public.places (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  name text not null,
  description text not null default '',
  latitude double precision not null check (latitude between -90 and 90),
  longitude double precision not null check (longitude between -180 and 180),
  category_id uuid references public.categories(id) on delete set null,
  visited_at date,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.photos (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  place_id uuid not null references public.places(id) on delete cascade,
  storage_path text not null,
  name text not null,
  caption text not null default '',
  captured_at timestamptz,
  created_at timestamptz not null default now()
);

create table if not exists public.models_3d (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  place_id uuid not null references public.places(id) on delete cascade,
  storage_path text not null,
  name text not null,
  format text not null,
  size_bytes bigint not null,
  created_at timestamptz not null default now()
);

alter table public.profiles enable row level security;
alter table public.categories enable row level security;
alter table public.places enable row level security;
alter table public.photos enable row level security;
alter table public.models_3d enable row level security;

create policy "Own profiles" on public.profiles for all using (auth.uid() = id) with check (auth.uid() = id);
create policy "Own categories" on public.categories for all using (auth.uid() = user_id) with check (auth.uid() = user_id);
create policy "Own places" on public.places for all using (auth.uid() = user_id) with check (auth.uid() = user_id);
create policy "Own photos" on public.photos for all using (auth.uid() = user_id) with check (auth.uid() = user_id);
create policy "Own 3D models" on public.models_3d for all using (auth.uid() = user_id) with check (auth.uid() = user_id);
