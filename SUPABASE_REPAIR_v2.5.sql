-- Telegram Promo User API v2.5.0
-- Scheduler otomatis di Supabase. Jalankan SEKALI di SQL Editor.
-- Tidak menghapus promo, target, session, atau log lama.

create extension if not exists pg_cron;
create extension if not exists pg_net with schema extensions;

-- Konfigurasi private untuk scheduler otomatis.
create table if not exists public.promo_scheduler_config (
  id smallint primary key default 1 check (id = 1),
  worker_url text,
  scheduler_key text,
  enabled boolean not null default true,
  installed_at timestamptz,
  updated_at timestamptz not null default now()
);

alter table public.promo_scheduler_config add column if not exists worker_url text;
alter table public.promo_scheduler_config add column if not exists scheduler_key text;
alter table public.promo_scheduler_config add column if not exists enabled boolean not null default true;
alter table public.promo_scheduler_config add column if not exists installed_at timestamptz;
alter table public.promo_scheduler_config add column if not exists updated_at timestamptz not null default now();

insert into public.promo_scheduler_config (id, enabled)
values (1, true)
on conflict (id) do nothing;

alter table public.promo_scheduler_config enable row level security;
revoke all on table public.promo_scheduler_config from anon, authenticated;
grant select, insert, update, delete on public.promo_scheduler_config to service_role;

-- Dipanggil oleh pg_cron setiap menit. Request HTTP dilakukan async oleh pg_net.
create or replace function public.promo_scheduler_tick()
returns bigint
language plpgsql
security definer
set search_path = public, extensions, net
as $$
declare
  v_url text;
  v_key text;
  v_enabled boolean;
  v_request_id bigint;
begin
  select worker_url, scheduler_key, enabled
    into v_url, v_key, v_enabled
    from public.promo_scheduler_config
   where id = 1;

  if coalesce(v_enabled, false) is false then
    return null;
  end if;
  if nullif(btrim(v_url), '') is null or nullif(btrim(v_key), '') is null then
    return null;
  end if;

  select net.http_get(
    url := v_url,
    params := '{}'::jsonb,
    headers := jsonb_build_object(
      'X-Setup-Key', v_key,
      'User-Agent', 'Supabase-Promo-Scheduler/2.5'
    ),
    timeout_milliseconds := 15000
  ) into v_request_id;

  return v_request_id;
end;
$$;

-- Dipanggil backend Vercel saat tombol Start ditekan.
create or replace function public.install_promo_scheduler(
  p_worker_url text,
  p_scheduler_key text
)
returns jsonb
language plpgsql
security definer
set search_path = public, cron
as $$
declare
  v_job_id bigint;
begin
  if nullif(btrim(p_worker_url), '') is null or p_worker_url !~ '^https://.+' then
    raise exception 'worker_url harus URL https yang valid';
  end if;
  if nullif(btrim(p_scheduler_key), '') is null then
    raise exception 'scheduler_key kosong';
  end if;

  insert into public.promo_scheduler_config (
    id, worker_url, scheduler_key, enabled, installed_at, updated_at
  ) values (
    1, btrim(p_worker_url), p_scheduler_key, true, now(), now()
  )
  on conflict (id) do update
  set worker_url = excluded.worker_url,
      scheduler_key = excluded.scheduler_key,
      enabled = true,
      installed_at = now(),
      updated_at = now();

  -- Nama job yang sama akan di-update/replace oleh Supabase Cron.
  select cron.schedule(
    'telegram-promo-worker-every-minute',
    '* * * * *',
    'select public.promo_scheduler_tick();'
  ) into v_job_id;

  return jsonb_build_object(
    'ok', true,
    'jobId', v_job_id,
    'jobName', 'telegram-promo-worker-every-minute',
    'schedule', '* * * * *',
    'workerUrl', btrim(p_worker_url)
  );
end;
$$;

-- Tombol Kirim Sekarang: hanya mengantrikan request async ke worker.
create or replace function public.trigger_promo_worker_now()
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_request_id bigint;
begin
  v_request_id := public.promo_scheduler_tick();
  if v_request_id is null then
    raise exception 'scheduler belum dikonfigurasi. Tekan Start terlebih dahulu.';
  end if;
  return jsonb_build_object('ok', true, 'requestId', v_request_id);
end;
$$;

revoke all on function public.promo_scheduler_tick() from public, anon, authenticated;
revoke all on function public.install_promo_scheduler(text, text) from public, anon, authenticated;
revoke all on function public.trigger_promo_worker_now() from public, anon, authenticated;

grant execute on function public.install_promo_scheduler(text, text) to service_role;
grant execute on function public.trigger_promo_worker_now() to service_role;

-- Scheduler internal hanya perlu dapat dipanggil oleh owner function/cron.

update public.promo_settings
set schema_version = '2.5.0', updated_at = now()
where id = 1;

notify pgrst, 'reload schema';
