create extension if not exists btree_gist;

create table prestations (
  id uuid primary key default gen_random_uuid(),
  categorie text not null check (categorie in ('Mariée', 'Maquillage invitée', 'Beauté du regard', 'Cours')),
  nom text not null, description text,
  prix_cents int not null check (prix_cents >= 0),
  duree_min int not null check (duree_min > 0),
  arrhes_cents int not null default 0 check (arrhes_cents >= 0 and arrhes_cents <= prix_cents),
  reservable boolean not null default true,
  ordre int not null default 0,
  actif boolean not null default true
);
create table horaires (
  id bigint generated always as identity primary key,
  jour_semaine smallint not null check (jour_semaine between 1 and 7),
  debut time not null, fin time not null, check (debut < fin)
);
create table jours_bloques (
  id bigint generated always as identity primary key,
  debut date not null, fin date not null, motif text, check (debut <= fin)
);
create table reglages (
  id smallint primary key default 1 check (id = 1),
  delai_min_h int not null default 24, horizon_mois int not null default 12,
  pas_min int not null default 30 check (pas_min > 0), pause_min int not null default 0 check (pause_min >= 0),
  email_notif text
);
create table admins (email text primary key);

create type statut_resa as enum ('en_attente', 'confirmee', 'annulee', 'expiree', 'conflit');
create table reservations (
  id uuid primary key default gen_random_uuid(),
  prestation_id uuid not null references prestations (id),
  debut timestamptz not null, fin timestamptz not null, -- fin inclut la pause
  statut statut_resa not null default 'en_attente',
  source text not null default 'en_ligne' check (source in ('en_ligne', 'manuel')),
  mode_paiement text check (mode_paiement in ('arrhes', 'total')),
  prix_cents int not null, montant_paye_cents int not null default 0,
  prenom text not null, nom text not null default '', email text, tel text, message text,
  stripe_session_id text unique, stripe_payment_intent text,
  expire_at timestamptz, rappel_envoye boolean not null default false,
  created_at timestamptz not null default now(),
  check (debut < fin),
  constraint pas_de_chevauchement exclude using gist (tstzrange(debut, fin) with &&) where (statut in ('en_attente', 'confirmee'))
);
create index reservations_debut on reservations (debut);

create function est_admin() returns boolean language sql stable security definer set search_path = public
as $$ select exists (select 1 from admins where email = auth.jwt() ->> 'email') $$;

alter table prestations enable row level security;
alter table horaires enable row level security;
alter table jours_bloques enable row level security;
alter table reglages enable row level security;
alter table admins enable row level security;
alter table reservations enable row level security;
create policy lecture_publique on prestations for select using (actif);
create policy admin on prestations for all to authenticated using (est_admin()) with check (est_admin());
create policy admin on horaires for all to authenticated using (est_admin()) with check (est_admin());
create policy admin on jours_bloques for all to authenticated using (est_admin()) with check (est_admin());
create policy admin on reglages for all to authenticated using (est_admin()) with check (est_admin());
create policy admin on admins for select to authenticated using (est_admin());
create policy admin on reservations for all to authenticated using (est_admin()) with check (est_admin());

-- Réservation en ligne : expire les attentes périmées puis insère, en une transaction
create function creer_reservation(p_prestation uuid, p_debut timestamptz, p_fin timestamptz, p_mode text, p_prix int,
  p_prenom text, p_nom text, p_email text, p_tel text, p_message text, p_expire timestamptz)
returns uuid language plpgsql security definer set search_path = public as $$
declare v_id uuid;
begin
  update reservations set statut = 'expiree' where statut = 'en_attente' and expire_at < now();
  insert into reservations (prestation_id, debut, fin, mode_paiement, prix_cents, prenom, nom, email, tel, message, expire_at)
  values (p_prestation, p_debut, p_fin, p_mode, p_prix, p_prenom, p_nom, p_email, p_tel, p_message, p_expire)
  returning id into v_id;
  return v_id;
end $$;

-- Paiement reçu : confirme, ou « conflit » si le créneau a été repris entre-temps. Idempotent.
create function confirmer_reservation(p_id uuid, p_session text, p_pi text, p_montant int)
returns text language plpgsql security definer set search_path = public as $$
declare v_statut statut_resa;
begin
  select statut into v_statut from reservations where id = p_id for update;
  if v_statut is null then return 'introuvable'; end if;
  if v_statut in ('confirmee', 'conflit') then return 'deja'; end if;
  if v_statut = 'annulee' then
    update reservations set statut = 'conflit', stripe_payment_intent = p_pi, montant_paye_cents = p_montant where id = p_id;
    return 'conflit';
  end if;
  begin
    update reservations set statut = 'confirmee', stripe_session_id = p_session, stripe_payment_intent = p_pi,
      montant_paye_cents = p_montant, expire_at = null where id = p_id;
    return 'confirmee';
  exception when exclusion_violation then
    update reservations set statut = 'conflit', stripe_payment_intent = p_pi, montant_paye_cents = p_montant where id = p_id;
    return 'conflit';
  end;
end $$;

-- Créneaux occupés (sans données personnelles) pour le calcul public
create function creneaux_occupes(p_de timestamptz, p_a timestamptz)
returns table (debut timestamptz, fin timestamptz) language sql stable security definer set search_path = public as $$
  select debut, fin from reservations
  where (statut = 'confirmee' or (statut = 'en_attente' and expire_at > now()))
    and tstzrange(debut, fin) && tstzrange(p_de, p_a)
$$;

revoke execute on function creer_reservation, confirmer_reservation, creneaux_occupes from public, anon, authenticated;
