-- Ranking do Frente de Ferro.
-- As tabelas ficam no esquema `ffr`, que a API não expõe. O jogo só fala com as funções ffr_* abaixo:
-- é o servidor que decide os pontos, então o aplicativo não consegue gravar uma pontuação direto.
-- Identidade: uma chave aleatória criada no aparelho. O banco guarda apenas o hash dela; não há e-mail nem senha.
create schema if not exists ffr;
revoke all on schema ffr from public;

create table ffr.players (
  id uuid primary key default gen_random_uuid(),
  key_hash bytea not null unique,
  name text not null,
  name_key text not null unique,
  faction text not null check (faction in ('solar', 'ferro', 'boreal', 'viboras', 'uk', 'italia')),
  points int not null default 0,
  wins int not null default 0, losses int not null default 0,
  online_wins int not null default 0, online_losses int not null default 0,
  kills int not null default 0, missions int not null default 0,
  play_secs bigint not null default 0,
  created_at timestamptz not null default now(), seen_at timestamptz not null default now()
);
create index on ffr.players (points desc);
create index on ffr.players (created_at);

create table ffr.results (
  id uuid primary key,
  player uuid not null references ffr.players on delete cascade,
  kind text not null check (kind in ('skirmish', 'mission', 'online')),
  ref text not null default '', stars int not null default 0,
  won boolean not null, points int not null, secs int not null, kills int not null,
  created_at timestamptz not null default now()
);
create index on ffr.results (player, created_at);
create index on ffr.results (created_at);

create table ffr.online (
  match uuid not null, player uuid not null references ffr.players on delete cascade,
  alliance int not null, won boolean, started_at timestamptz not null default now(),
  primary key (match, player)
);

create table ffr.reports (
  player uuid not null references ffr.players on delete cascade,
  reporter uuid not null references ffr.players on delete cascade,
  created_at timestamptz not null default now(), primary key (player, reporter)
);

-- trechos proibidos em nomes; acrescente linhas quando precisar
create table ffr.blocked (word text primary key);
insert into ffr.blocked values ('hitler'), ('nazi'), ('nazist'), ('himmler'), ('goebbels'), ('fuhrer'), ('siegheil'), ('gestapo'),
  ('caralh'), ('porra'), ('buceta'), ('fdp'), ('filhodaputa'), ('viado'), ('cuzao'), ('arromb'), ('estupr'), ('pedofil'),
  ('fuck'), ('nigg'), ('faggot'), ('cunt'), ('whore'), ('rapist'), ('admin'), ('moderador');

alter table ffr.players enable row level security; alter table ffr.results enable row level security;
alter table ffr.online enable row level security; alter table ffr.reports enable row level security;
alter table ffr.blocked enable row level security;

-- nome sem acento, espaço ou "números no lugar de letras": impede duplicatas quase iguais e disfarces
create function ffr.norm(t text) returns text language sql immutable set search_path = '' as $$
  select pg_catalog.regexp_replace(pg_catalog.translate(pg_catalog.lower(t),
    'áàâãäéèêëíìîïóòôõöúùûüçñ013457@$', 'aaaaaeeeeiiiiooooouuuucnoieastas'), '[^a-z0-9]', '', 'g') $$;

create function ffr.me(p_key text) returns ffr.players language plpgsql stable set search_path = '' as $$
declare r ffr.players;
begin
  select * into r from ffr.players where key_hash = pg_catalog.sha256(pg_catalog.convert_to(p_key, 'UTF8'));
  if r.id is null then raise exception 'sem_perfil'; end if;
  return r;
end $$;

-- nome mostrado aos outros: some depois de 3 denúncias de jogadores diferentes
create function ffr.shown(p ffr.players) returns text language sql stable set search_path = '' as $$
  select case when (select count(*) from ffr.reports r where r.player = (p).id) >= 3
    then 'Soldado ' || pg_catalog.upper(pg_catalog.left((p).id::text, 4)) else (p).name end $$;

create function ffr.card(p ffr.players) returns jsonb language sql stable set search_path = '' as $$
  select pg_catalog.jsonb_build_object('id', (p).id, 'name', ffr.shown(p), 'faction', (p).faction, 'points', (p).points,
    'pos', case when (p).points > 0 then (select count(*) + 1 from ffr.players q where q.points > (p).points) end,
    'wins', (p).wins, 'losses', (p).losses, 'onlineWins', (p).online_wins, 'onlineLosses', (p).online_losses,
    'kills', (p).kills, 'missions', (p).missions, 'secs', (p).play_secs, 'since', (p).created_at) $$;

create function public.ffr_register(p_key text, p_name text, p_faction text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare h bytea := pg_catalog.sha256(pg_catalog.convert_to(p_key, 'UTF8')); r ffr.players;
  n text := pg_catalog.btrim(pg_catalog.regexp_replace(p_name, '\s+', ' ', 'g')); k text := ffr.norm(p_name);
begin
  if p_key is null or pg_catalog.length(p_key) not between 32 and 80 then raise exception 'chave_invalida'; end if;
  if n is null or n !~ '^[A-Za-z0-9À-ÖØ-öø-ÿ _.-]{3,16}$' or pg_catalog.length(k) < 2 then raise exception 'nome_invalido'; end if;
  if exists (select 1 from ffr.blocked b where pg_catalog.strpos(k, b.word) > 0) then raise exception 'nome_proibido'; end if;
  if exists (select 1 from ffr.players p where p.name_key = k and p.key_hash <> h) then raise exception 'nome_em_uso'; end if;
  update ffr.players set name = n, name_key = k, faction = p_faction, seen_at = now() where key_hash = h returning * into r;
  if r.id is null then
    -- freio contra cadastro em massa por robôs
    if (select count(*) from ffr.players where created_at > now() - interval '1 hour') >= 3000 then raise exception 'muitos_cadastros'; end if;
    insert into ffr.players (key_hash, name, name_key, faction) values (h, n, k, p_faction) returning * into r;
  end if;
  return ffr.card(r);
exception when unique_violation then raise exception 'nome_em_uso';
end $$;

create function public.ffr_online_start(p_key text, p_match uuid, p_alliance int) returns void
language plpgsql security definer set search_path = '' as $$
declare r ffr.players := ffr.me(p_key);
begin
  if (select count(*) from ffr.online where match = p_match) >= 4 then return; end if;
  insert into ffr.online (match, player, alliance) values (p_match, r.id, p_alliance) on conflict do nothing;
end $$;

create function public.ffr_submit(p_key text, p_id uuid, p_kind text, p_ref text, p_won boolean, p_stars int, p_secs int, p_kills int) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare r ffr.players; pts int := 0; best int; st int := greatest(0, least(3, coalesce(p_stars, 0)));
  kl int; o ffr.online; v_ref text := pg_catalog.left(coalesce(p_ref, ''), 60); novo boolean := false;
begin
  r := ffr.me(p_key);
  select * into r from ffr.players where id = r.id for update;
  if exists (select 1 from ffr.results where id = p_id) then return ffr.card(r); end if;
  if p_secs is null or p_secs < 60 or p_secs > 21600 then return ffr.card(r); end if;
  -- ninguém joga mais tempo do que passou desde que criou o perfil (1.5 cobre a velocidade rápida)
  if r.play_secs + p_secs > extract(epoch from now() - r.created_at) * 1.5 + 1800 then raise exception 'tempo_invalido'; end if;
  kl := greatest(0, least(coalesce(p_kills, 0), p_secs / 2));

  if p_kind = 'skirmish' then
    pts := case when not p_won then 2 when p_secs < 90 then 0 when v_ref = 'death' then 60 when v_ref = 'hard' then 35 when v_ref = 'normal' then 20 else 10 end;
  elsif p_kind = 'mission' then
    if v_ref !~ '^[a-z]{0,2}[0-9]{1,2}$' then raise exception 'missao_invalida'; end if;
    select max(stars) into best from ffr.results where player = r.id and kind = 'mission' and results.ref = v_ref and won;
    novo := p_won and best is null and r.missions < 40;
    st := case when p_won then greatest(1, st) else 0 end;
    pts := case when not p_won then 0 when novo or best is not null then greatest(5, (st - coalesce(best, 0)) * 15) else 0 end;
  elsif p_kind = 'online' then
    select * into o from ffr.online where match = v_ref::uuid and player = r.id for update;
    if o.match is null or o.won is not null then return ffr.card(r); end if;
    -- a vitória só vale se havia um adversário registrado e se nenhuma outra equipe já venceu esta partida
    if p_won and (p_secs < 120 or not exists (select 1 from ffr.online x where x.match = o.match and x.alliance <> o.alliance)
      or exists (select 1 from ffr.online x where x.match = o.match and x.alliance <> o.alliance and x.won)) then return ffr.card(r); end if;
    update ffr.online set won = p_won where match = o.match and player = r.id;
    pts := case when p_won then 50 else 10 end;
  else raise exception 'tipo_invalido'; end if;

  -- a partir da 60ª partida do dia o resultado conta nas estatísticas, mas não dá pontos
  if (select count(*) from ffr.results where player = r.id and created_at > now() - interval '1 day') >= 60 then pts := 0; end if;
  insert into ffr.results (id, player, kind, ref, stars, won, points, secs, kills) values (p_id, r.id, p_kind, v_ref, st, p_won, pts, p_secs, kl);
  update ffr.players set points = points + pts, kills = kills + kl, play_secs = play_secs + p_secs, seen_at = now(),
    missions = missions + novo::int,
    wins = wins + (p_kind <> 'mission' and p_won)::int, losses = losses + (p_kind <> 'mission' and not p_won)::int,
    online_wins = online_wins + (p_kind = 'online' and p_won)::int, online_losses = online_losses + (p_kind = 'online' and not p_won)::int
    where id = r.id returning * into r;
  return ffr.card(r);
end $$;

-- os 100 primeiros e a posição de quem pergunta; `week` conta de segunda a domingo (horário de Brasília)
create function public.ffr_board(p_key text, p_period text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare ini timestamptz := pg_catalog.date_trunc('week', now() at time zone 'America/Sao_Paulo') at time zone 'America/Sao_Paulo'; out jsonb;
  h bytea := pg_catalog.sha256(pg_catalog.convert_to(coalesce(p_key, ''), 'UTF8'));
begin
  with s as (select p.id, p.points as pts from ffr.players p where p_period <> 'week' and p.points > 0
      union all select x.player, sum(x.points)::int from ffr.results x where p_period = 'week' and x.created_at >= ini group by x.player having sum(x.points) > 0),
    n as (select s.id, s.pts, rank() over (order by s.pts desc) as pos from s),
    j as (select n.pos, n.pts, p.key_hash = h as mine, p.seen_at, pg_catalog.jsonb_build_object('id', p.id, 'pos', n.pos, 'points', n.pts, 'total', p.points,
      'name', ffr.shown(p), 'faction', p.faction, 'wins', p.wins, 'losses', p.losses, 'me', p.key_hash = h) as v
      from n join ffr.players p on p.id = n.id where p.key_hash = h or n.pos <= 100)
  select pg_catalog.jsonb_build_object('total', (select count(*) from n),
    'top', coalesce((select pg_catalog.jsonb_agg(t.v order by t.pos, t.seen_at) from (select * from j where pos <= 100 order by pos, seen_at limit 100) t), '[]'::jsonb),
    'me', (select j.v from j where j.mine)) into out;
  return out;
end $$;

create function public.ffr_player(p_id uuid) returns jsonb language sql stable security definer set search_path = '' as $$
  select ffr.card(p) from ffr.players p where p.id = p_id $$;

create function public.ffr_report(p_key text, p_id uuid) returns void language plpgsql security definer set search_path = '' as $$
declare r ffr.players := ffr.me(p_key);
begin
  if r.id = p_id or r.play_secs < 60 then return; end if;
  insert into ffr.reports (player, reporter) select p.id, r.id from ffr.players p where p.id = p_id on conflict do nothing;
end $$;

-- apaga o perfil e tudo o que está ligado a ele
create function public.ffr_delete(p_key text) returns void language plpgsql security definer set search_path = '' as $$
declare r ffr.players := ffr.me(p_key);
begin delete from ffr.players where id = r.id; end $$;

revoke execute on all functions in schema ffr from public;
do $$ declare f text; begin
  foreach f in array array['ffr_register(text,text,text)', 'ffr_online_start(text,uuid,int)', 'ffr_submit(text,uuid,text,text,boolean,int,int,int)',
    'ffr_board(text,text)', 'ffr_player(uuid)', 'ffr_report(text,uuid)', 'ffr_delete(text)'] loop
    execute format('revoke execute on function public.%s from public', f);
    execute format('grant execute on function public.%s to anon, authenticated', f);
  end loop;
end $$;
