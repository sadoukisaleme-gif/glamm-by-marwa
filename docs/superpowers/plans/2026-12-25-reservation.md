# Réservation en ligne Glamm by Marwa — plan d'implémentation

> **Pour les agents :** exécuter tâche par tâche (superpowers:executing-plans). Cases `- [ ]` pour le suivi. Spec : `docs/superpowers/specs/2026-12-25-reservation-design.md`.

**Objectif :** page `/reserver/` (créneaux + paiement Stripe arrhes ou total), admin `/admin/` pour Marwa, e-mails, tarifs du site lus depuis la base.

**Architecture :** front statique sur GitHub Pages (JS sans build, bibliothèques dans `vendor/`). Supabase : Postgres (tables, contrainte anti-doublon, RLS, fonctions SQL `creer_reservation` / `confirmer_reservation`), Auth (lien magique admin), Edge Functions Deno (`creneaux`, `reserver`, `stripe-webhook`, `rappels`). Le calcul des créneaux est un module pur (`_shared/creneaux.ts`) partagé par `creneaux` et `reserver`. Rappels et maintien en éveil : une GitHub Action quotidienne appelle `rappels` (remplace pg_cron prévu dans la spec : une seule tâche planifiée, rien à activer dans Postgres).

**Pile :** Supabase CLI (`npx supabase`, Docker pour la pile locale), Deno 2 (tests), Stripe Checkout (`npm:stripe` dans les fonctions), Resend (API HTTP), supabase-js UMD (admin), agent-browser (contrôles visuels).

**Phases :** 1 socle local et 2 fonctions et 3 front se font sans aucun compte. 4 mise en service demande les comptes Supabase, Stripe (test) et Resend de Saléme, puis ceux de Marwa pour le réel.

---

## Fichiers

```
supabase/config.toml                         (npx supabase init)
supabase/migrations/20261225000000_reservation.sql   tables, anti-doublon, RLS, fonctions SQL
supabase/seed.sql                            prestations (tarifs actuels), horaires, réglages, admins
supabase/tests/reservation_test.sql          pgTAP : anti-doublon, confirmation, conflit
supabase/functions/_shared/temps.ts          heure de Paris <-> UTC
supabase/functions/_shared/creneaux.ts       calcul pur des créneaux
supabase/functions/_shared/ics.ts            fichier agenda
supabase/functions/_shared/*_test.ts         tests Deno
supabase/functions/_shared/cors.ts           en-têtes CORS + réponses JSON
supabase/functions/_shared/db.ts             client service + chargement du contexte
supabase/functions/_shared/email.ts          Resend + gabarits
supabase/functions/creneaux/index.ts
supabase/functions/reserver/index.ts
supabase/functions/stripe-webhook/index.ts
supabase/functions/rappels/index.ts
config.js                                    URL Supabase + clé publique (public)
css/glamm.css                                styles communs des nouvelles pages
vendor/supabase.js                           supabase-js UMD
reserver/index.html, reserver/reserver.js, reserver/merci/index.html
admin/index.html, admin/admin.js
mentions-legales/index.html, conditions/index.html, confidentialite/index.html
index.html                                   tarifs depuis la base, liens Réserver, pied de page
.github/workflows/quotidien.yml              rappels + éveil
.gitignore                                   + supabase/.env, supabase/.temp, supabase/.branches
```

---

## Phase 1 — Socle local

### Tâche 1 : initialiser Supabase en local

- [ ] Ouvrir Docker Desktop (`open -a Docker`), attendre `docker info` OK.
- [ ] `npx supabase init` (pas d'option VS Code / Deno settings), puis dans `supabase/config.toml` : `project_id = "glamm-by-marwa"`, `[auth] site_url = "http://127.0.0.1:8765"`, `additional_redirect_urls = ["http://127.0.0.1:8765/admin/", "https://glammbymarwa.fr/admin/"]`.
- [ ] `.gitignore` : ajouter `supabase/.env`, `supabase/.temp`, `supabase/.branches`.
- [ ] `npx supabase start` ; noter l'URL API, la clé `anon`, la clé `service_role` (locales, non secrètes).
- [ ] Commit `chore: initialise Supabase`.

### Tâche 2 : heure de Paris

**Fichiers :** `supabase/functions/_shared/temps.ts`, `supabase/functions/_shared/temps_test.ts`

- [ ] Test d'abord :

```ts
import { assertEquals } from 'jsr:@std/assert@1';
import { parisVersUtc, jourParis, heureParis, jourSemaine, joursDuMois } from './temps.ts';

Deno.test('hiver UTC+1', () => assertEquals(parisVersUtc('2027-01-12', '09:00').toISOString(), '2027-01-12T08:00:00.000Z'));
Deno.test('été UTC+2', () => assertEquals(parisVersUtc('2027-07-10', '09:00').toISOString(), '2027-07-10T07:00:00.000Z'));
Deno.test('jour du passage à l\'heure d\'été', () => assertEquals(parisVersUtc('2027-03-28', '09:00').toISOString(), '2027-03-28T07:00:00.000Z'));
Deno.test('accepte HH:MM:SS (Postgres)', () => assertEquals(parisVersUtc('2027-01-12', '14:30:00').toISOString(), '2027-01-12T13:30:00.000Z'));
Deno.test('retour vers Paris', () => {
  const d = new Date('2027-01-12T23:30:00Z');
  assertEquals(jourParis(d), '2027-01-13');
  assertEquals(heureParis(d), '00:30');
});
Deno.test('jour de semaine, 1 = lundi', () => { assertEquals(jourSemaine('2027-01-11'), 1); assertEquals(jourSemaine('2027-01-17'), 7); });
Deno.test('jours du mois', () => { const j = joursDuMois('2027-02'); assertEquals(j.length, 28); assertEquals(j[0], '2027-02-01'); });
```

- [ ] `deno test supabase/functions/_shared/temps_test.ts` : échoue (module absent).
- [ ] Implémentation :

```ts
export const TZ = 'Europe/Paris';
const fmt = new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' });
const parts = (d: Date) => Object.fromEntries(fmt.formatToParts(d).map((p) => [p.type, p.value]));
// Écart (ms) entre l'heure affichée à Paris et l'UTC, pour l'instant d
const decalage = (t: number) => { const p = parts(new Date(t)); return Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute, +p.second) - Math.floor(t / 1000) * 1000; };

export function parisVersUtc(jour: string, heure: string): Date {
  const [y, m, d] = jour.split('-').map(Number);
  const [h, mi] = heure.split(':').map(Number);
  const naif = Date.UTC(y, m - 1, d, h, mi);
  const t = naif - decalage(naif);
  return new Date(naif - decalage(t)); // 2e passe : corrige les jours de changement d'heure
}
export const jourParis = (d: Date) => { const p = parts(d); return `${p.year}-${p.month}-${p.day}`; };
export const heureParis = (d: Date) => { const p = parts(d); return `${p.hour}:${p.minute}`; };
export function jourSemaine(jour: string): number {
  const [y, m, d] = jour.split('-').map(Number);
  return ((new Date(Date.UTC(y, m - 1, d)).getUTCDay() + 6) % 7) + 1;
}
export function joursDuMois(mois: string): string[] {
  const [y, m] = mois.split('-').map(Number);
  const n = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return Array.from({ length: n }, (_, i) => `${mois}-${String(i + 1).padStart(2, '0')}`);
}
```

- [ ] Tests verts. Commit `feat(resa): conversions heure de Paris`.

### Tâche 3 : calcul des créneaux

**Fichiers :** `supabase/functions/_shared/creneaux.ts`, `supabase/functions/_shared/creneaux_test.ts`

Règles : créneau tous les `pasMin` dans chaque plage horaire du jour ; la prestation doit finir avant la fermeture (la pause peut dépasser) ; l'intervalle bloqué est `[début, début + durée + pause)` ; refus si chevauchement avec une réservation active, si jour bloqué, avant `maintenant + délai`, après `maintenant + horizon`. Sortie : instants ISO UTC (le front formate en heure de Paris).

- [ ] Test d'abord :

```ts
import { assertEquals } from 'jsr:@std/assert@1';
import { creneauxDuJour, creneauxDuMois, type Contexte } from './creneaux.ts';

const base: Contexte = {
  dureeMin: 60, pauseMin: 0, pasMin: 30, delaiMinH: 24, horizonMois: 12,
  horaires: [{ jour_semaine: 2, debut: '09:00', fin: '12:00' }], // mardi
  bloques: [], occupes: [], maintenant: new Date('2027-01-01T10:00:00Z'),
};
const h = (iso: string[]) => iso.map((s) => s.slice(11, 16)); // heures UTC

Deno.test('plage simple : la prestation finit avant la fermeture', () => {
  assertEquals(h(creneauxDuJour('2027-01-12', base)), ['08:00', '08:30', '09:00', '09:30', '10:00']);
});
Deno.test('deux plages', () => {
  const c = { ...base, horaires: [...base.horaires, { jour_semaine: 2, debut: '14:00', fin: '15:00' }] };
  assertEquals(h(creneauxDuJour('2027-01-12', c)).slice(-1), ['13:00']);
});
Deno.test('jour fermé', () => assertEquals(creneauxDuJour('2027-01-13', base), []));
Deno.test('jour bloqué', () => assertEquals(creneauxDuJour('2027-01-12', { ...base, bloques: [{ debut: '2027-01-10', fin: '2027-01-12' }] }), []));
Deno.test('réservation existante 10:00-11:00 Paris', () => {
  const c = { ...base, occupes: [{ debut: new Date('2027-01-12T09:00:00Z'), fin: new Date('2027-01-12T10:00:00Z') }] };
  assertEquals(h(creneauxDuJour('2027-01-12', c)), ['08:00', '10:00']);
});
Deno.test('la pause du nouveau RDV compte', () => {
  const c = { ...base, pauseMin: 30, occupes: [{ debut: new Date('2027-01-12T10:00:00Z'), fin: new Date('2027-01-12T11:00:00Z') }] };
  assertEquals(h(creneauxDuJour('2027-01-12', c)), ['08:00', '08:30']);
});
Deno.test('délai minimum', () => assertEquals(creneauxDuJour('2027-01-12', { ...base, maintenant: new Date('2027-01-11T08:45:00Z') }).length, 3));
Deno.test('horizon', () => assertEquals(creneauxDuJour('2027-03-02', { ...base, horizonMois: 1 }), []));
Deno.test('heure d\'été', () => {
  const c = { ...base, horaires: [{ jour_semaine: 7, debut: '09:00', fin: '10:00' }] };
  assertEquals(creneauxDuJour('2027-03-28', c), ['2027-03-28T07:00:00.000Z']);
});
Deno.test('mois : seulement les jours avec créneaux', () => {
  assertEquals(Object.keys(creneauxDuMois('2027-01', base)), ['2027-01-05', '2027-01-12', '2027-01-19', '2027-01-26']);
});
```

- [ ] `deno test supabase/functions/_shared/creneaux_test.ts` : échoue.
- [ ] Implémentation :

```ts
import { joursDuMois, jourSemaine, parisVersUtc } from './temps.ts';

export type Horaire = { jour_semaine: number; debut: string; fin: string };
export type Bloque = { debut: string; fin: string }; // dates AAAA-MM-JJ, fin incluse
export type Occupe = { debut: Date; fin: Date };
export type Contexte = { dureeMin: number; pauseMin: number; pasMin: number; delaiMinH: number; horizonMois: number; horaires: Horaire[]; bloques: Bloque[]; occupes: Occupe[]; maintenant: Date };
const MIN = 60_000;

export function creneauxDuJour(jour: string, c: Contexte): string[] {
  if (c.bloques.some((b) => b.debut <= jour && jour <= b.fin)) return [];
  const min = c.maintenant.getTime() + c.delaiMinH * 3_600_000;
  const lim = new Date(c.maintenant); lim.setUTCMonth(lim.getUTCMonth() + c.horizonMois);
  const out: string[] = [];
  const plages = c.horaires.filter((p) => p.jour_semaine === jourSemaine(jour)).sort((a, b) => a.debut.localeCompare(b.debut));
  for (const p of plages) {
    const fermeture = parisVersUtc(jour, p.fin).getTime();
    for (let t = parisVersUtc(jour, p.debut).getTime(); t + c.dureeMin * MIN <= fermeture; t += c.pasMin * MIN) {
      if (t < min || t > lim.getTime()) continue;
      const fin = t + (c.dureeMin + c.pauseMin) * MIN;
      if (c.occupes.some((o) => t < o.fin.getTime() && o.debut.getTime() < fin)) continue;
      out.push(new Date(t).toISOString());
    }
  }
  return out;
}

export function creneauxDuMois(mois: string, c: Contexte): Record<string, string[]> {
  const res: Record<string, string[]> = {};
  for (const j of joursDuMois(mois)) { const s = creneauxDuJour(j, c); if (s.length) res[j] = s; }
  return res;
}
```

- [ ] Tests verts. Commit `feat(resa): calcul des créneaux`.

### Tâche 4 : base de données

**Fichiers :** `supabase/migrations/20261225000000_reservation.sql`, `supabase/tests/reservation_test.sql`

- [ ] Migration :

```sql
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
```

- [ ] pgTAP `supabase/tests/reservation_test.sql` :

```sql
begin;
select plan(6);
insert into prestations (id, categorie, nom, prix_cents, duree_min, arrhes_cents) values ('00000000-0000-0000-0000-000000000001', 'Mariée', 'Test', 12500, 60, 5000);
insert into reservations (id, prestation_id, debut, fin, statut, prix_cents, prenom)
values ('00000000-0000-0000-0000-0000000000a1', '00000000-0000-0000-0000-000000000001', '2027-01-12 09:00+01', '2027-01-12 10:00+01', 'confirmee', 12500, 'A');
select throws_ok($$ insert into reservations (prestation_id, debut, fin, prix_cents, prenom) values ('00000000-0000-0000-0000-000000000001', '2027-01-12 09:30+01', '2027-01-12 10:30+01', 12500, 'B') $$, '23P01', null, 'chevauchement refusé');
select lives_ok($$ insert into reservations (prestation_id, debut, fin, prix_cents, prenom) values ('00000000-0000-0000-0000-000000000001', '2027-01-12 10:00+01', '2027-01-12 11:00+01', 12500, 'C') $$, 'RDV collé accepté');
select lives_ok($$ insert into reservations (prestation_id, debut, fin, statut, prix_cents, prenom) values ('00000000-0000-0000-0000-000000000001', '2027-01-12 09:00+01', '2027-01-12 10:00+01', 'annulee', 12500, 'D') $$, 'annulé ne bloque pas');
insert into reservations (id, prestation_id, debut, fin, statut, prix_cents, prenom, expire_at)
values ('00000000-0000-0000-0000-0000000000b1', '00000000-0000-0000-0000-000000000001', '2027-01-12 14:00+01', '2027-01-12 15:00+01', 'expiree', 12500, 'E', now() - interval '1 hour');
insert into reservations (prestation_id, debut, fin, statut, prix_cents, prenom) values ('00000000-0000-0000-0000-000000000001', '2027-01-12 14:00+01', '2027-01-12 15:00+01', 'confirmee', 12500, 'F');
select is(confirmer_reservation('00000000-0000-0000-0000-0000000000b1', 'cs_1', 'pi_1', 5000), 'conflit', 'paiement tardif sur créneau repris = conflit');
select is(confirmer_reservation('00000000-0000-0000-0000-0000000000b1', 'cs_1', 'pi_1', 5000), 'deja', 'webhook rejoué = idempotent');
select is((select count(*)::int from creneaux_occupes('2027-01-12 00:00+01', '2027-01-13 00:00+01')), 2, 'occupés : seulement A et F (C en attente sans expiration valide)');
select * from finish();
rollback;
```

- [ ] `npx supabase db reset` puis `npx supabase test db` : 6 tests OK. Commit `feat(resa): schéma, anti-doublon, RLS`.

### Tâche 5 : données de départ

**Fichier :** `supabase/seed.sql` — prestations = grille actuelle du site (PR #6/#13), durées et arrhes **provisoires à valider par Marwa** ; horaires de la maquette ; réglages par défaut ; admin local de test.

```sql
insert into prestations (categorie, nom, description, prix_cents, duree_min, arrhes_cents, reservable, ordre) values
('Mariée', 'Essai maquillage mariée', null, 10000, 120, 3000, true, 10),
('Mariée', 'Maquillage mariée', null, 12500, 120, 5000, true, 20),
('Mariée', 'Pack mariée · Accompagnement prestige', null, 30000, 180, 10000, true, 30),
('Maquillage invitée', 'Maquillage invitée', null, 6000, 60, 2000, true, 40),
('Beauté du regard', 'Brow lift', null, 4000, 90, 1500, true, 50),
('Beauté du regard', 'Lash lifting', 'Rehaussement de cils. Réservation par téléphone uniquement : 06 12 98 44 56', 4000, 30, 0, false, 60),
('Cours', 'Cours d''auto-maquillage en individuel', null, 15000, 240, 5000, true, 70),
('Cours', 'Cours d''auto-maquillage entre copines', 'Pour 2 personnes', 25000, 240, 8000, true, 80);
insert into horaires (jour_semaine, debut, fin) values
(2, '09:00', '12:00'), (2, '14:00', '19:00'), (3, '09:00', '12:00'), (3, '14:00', '19:00'),
(4, '14:00', '19:00'), (5, '09:00', '19:00'), (6, '08:00', '18:00');
insert into reglages (id) values (1);
insert into admins (email) values ('admin@local.test');
```

- [ ] `npx supabase db reset` OK. Commit `feat(resa): données de départ`.

### Tâche 6 : fichier agenda

**Fichiers :** `supabase/functions/_shared/ics.ts`, `ics_test.ts`

- [ ] Test : `ics({ uid: 'abc', debut: new Date('2027-01-12T09:00:00Z'), fin: new Date('2027-01-12T11:00:00Z'), titre: 'Maquillage mariée', lieu: '206 rue Henri Moissant, 30000 Nîmes' })` contient `BEGIN:VEVENT`, `DTSTART:20270112T090000Z`, `DTEND:20270112T110000Z`, `SUMMARY:Maquillage mariée`, lignes séparées par `\r\n`, et échappe `,` et `;` dans `LOCATION` (`\,`).
- [ ] Implémentation (VCALENDAR minimal : VERSION, PRODID, VEVENT avec UID, DTSTAMP, DTSTART, DTEND, SUMMARY, LOCATION). Commit `feat(resa): fichier agenda`.

---

## Phase 2 — Fonctions serveur

Avant d'écrire : vérifier dans Context7 l'import `npm:@supabase/supabase-js@2` et `npm:stripe` en Deno (création de session Checkout, `constructEventAsync`).

### Tâche 7 : outils partagés + `creneaux`

- `_shared/cors.ts` : `cors(req)` renvoie les en-têtes (`Access-Control-Allow-Origin` = origine si elle est dans `https://glammbymarwa.fr`, `http://127.0.0.1:8765`, sinon la première), `json(data, status, req)`, et réponse 204 aux `OPTIONS`.
- `_shared/db.ts` : `admin()` = client supabase-js avec `SUPABASE_URL` + `SUPABASE_SERVICE_ROLE_KEY` ; `contexte(prestationId, de, a)` charge prestation (active), réglages, horaires, jours bloqués qui touchent la période, `creneaux_occupes(de, a)`, et renvoie `{ prestation, ctx: Contexte }` (`maintenant = new Date()`).
- `creneaux/index.ts` : GET `?prestation=<uuid>&mois=AAAA-MM` ; valide les deux paramètres (400 sinon) ; prestation inexistante ou non réservable : 404 ; période = 1er du mois à 00:00 Paris jusqu'au 1er du mois suivant ; renvoie `{ prestation: { id, nom, prix_cents, arrhes_cents, duree_min }, jours: creneauxDuMois(...) }`.
- [ ] Vérif : `npx supabase functions serve`, puis `curl "$API/functions/v1/creneaux?prestation=<id mariée>&mois=2027-01" -H "Authorization: Bearer $ANON"` : jours = mardis à samedis, 09:00 Paris en premier. Commit.

### Tâche 8 : `reserver`

POST JSON `{ prestation_id, debut, mode, prenom, nom, email, tel, message, cgv }`.
- Validation : uuid, `debut` ISO, `mode` ∈ `arrhes|total` (`arrhes` refusé si `arrhes_cents = 0`), prénom et nom 1-80 caractères, e-mail (regex simple), téléphone 10 chiffres FR ou +33, message ≤ 1000, `cgv === true`. Erreur : 400 avec message en français.
- `contexte()` sur le jour Paris de `debut` ; refus 409 « Ce créneau n'est plus disponible » si `debut` n'est pas dans `creneauxDuJour(jourParis(debut), ctx)`.
- `fin = debut + (duree + pause) min` ; montant = arrhes ou prix ; `expire = maintenant + 31 min`.
- `rpc('creer_reservation', ...)` ; code `23P01` : 409 même message.
- Session Stripe : `mode: 'payment'`, `line_items` avec `price_data` (EUR, `unit_amount` = montant, nom = « Arrhes · <prestation> » ou « <prestation> », description = date et heure en français), `customer_email`, `expires_at` = expire en secondes, `metadata.reservation_id`, `payment_intent_data.metadata.reservation_id`, `success_url` = `${SITE_URL}/reserver/merci/?id={CHECKOUT_SESSION_ID}`, `cancel_url` = `${SITE_URL}/reserver/?p=<id>&annule=1`.
- Enregistrer `stripe_session_id` sur la réservation ; renvoyer `{ url }`.
- Si Stripe échoue : passer la réservation en `expiree`, 502 « Paiement momentanément indisponible ».
- shortcut : pas de limite anti-abus (un robot pourrait bloquer des créneaux 30 min) ; ajouter un plafond par e-mail si ça arrive.
- [ ] Vérif locale avec clé Stripe de test (phase 4) ou, avant, contrôle des 400/409 avec curl. Commit.

### Tâche 9 : `stripe-webhook`

- Lecture du corps brut, `stripe.webhooks.constructEventAsync(body, signature, STRIPE_WEBHOOK_SECRET)` ; signature invalide : 400.
- `checkout.session.completed` : `rpc('confirmer_reservation', { p_id: metadata.reservation_id, p_session: session.id, p_pi: session.payment_intent, p_montant: session.amount_total })`. Résultat `confirmee` : e-mails cliente + Marwa. `conflit` : e-mail conflit à Marwa. `deja` / `introuvable` : rien.
- `checkout.session.expired` : `update reservations set statut = 'expiree' where id = … and statut = 'en_attente'`.
- Toujours 200 une fois l'événement traité (sinon Stripe réessaie). Déployé sans vérification JWT.
- [ ] Commit.

### Tâche 10 : e-mails

`_shared/email.ts` : `envoyer({ a, sujet, html, ics? })` via `POST https://api.resend.com/emails` (`from: 'Glamm by Marwa <reservation@glammbymarwa.fr>'` ou `RESEND_FROM`, `reply_to` = `email_notif`, pièce jointe `rdv.ics` en base64). Gabarits HTML sobres (fond blanc, texte noir, logo) : `confirmationCliente`, `nouvelleResa` (Marwa), `rappel`, `conflit`. Montants formatés `125 €`, dates `samedi 16 janvier 2027 à 10:00` (Intl fr-FR, Europe/Paris). Erreur Resend : journalisée, n'empêche pas la confirmation.
- [ ] Commit.

### Tâche 11 : `rappels`

POST protégé par l'en-tête `x-cron-secret` = `CRON_SECRET` (401 sinon). Sélectionne les réservations `confirmee`, `rappel_envoye = false`, dont `debut` tombe le lendemain (jour Paris), envoie `rappel`, passe `rappel_envoye = true`. Renvoie `{ envoyes: n }`. Déployé sans vérification JWT.
- [ ] Commit.

---

## Phase 3 — Front

Règles visuelles : celles des maquettes (`_archive/previews/glamm-*-maquette.html`) : fond #0a0a0a, cartes #151515, texte #f5f5f5, accent #d9d9d9, gris #9a9a9a, Cormorant Garamond + Jost depuis `fonts/fonts.css`, boutons en pilule. Contrôle à chaque page : agent-browser 1440 et 390 px, console sans erreur.

### Tâche 12 : socle front
- `config.js` : `window.GLAMM = { supabaseUrl, anonKey, fonctions: supabaseUrl + '/functions/v1' }` (valeurs locales, remplacées en phase 4).
- `css/glamm.css` : variables et composants des maquettes (carte, pilule, champ, calendrier, créneau, option de paiement).
- `vendor/supabase.js` : `npm pack @supabase/supabase-js` puis copie de `dist/umd/supabase.js`.
- [ ] Commit.

### Tâche 13 : `/reserver/`
- `reserver/index.html` + `reserver/reserver.js` (module, sans framework). Charge les prestations réservables (REST `prestations?select=...&reservable=eq.true&order=ordre`), présélection par `?p=`. Étape 2 : appelle `creneaux` pour le mois affiché (navigation mois précédent/suivant bornée à aujourd'hui et à l'horizon), jours cliquables, créneaux en heure de Paris. Étape 3 : formulaire, choix arrhes/total (option arrhes masquée si 0), case conditions (lien `/conditions/`), bouton « Payer X € et réserver », appel `reserver`, redirection vers `url`. Erreurs : 409 recharge les créneaux et affiche le message ; autres : message + bouton WhatsApp. `?annule=1` : bandeau « Paiement annulé, le créneau a été libéré ». Récap à gauche (sticky), lien WhatsApp domicile.
- `reserver/merci/index.html` : « C'est réservé », rappel de l'e-mail envoyé, retour au site.
- [ ] Contrôle visuel + parcours jusqu'à l'appel `reserver`. Commit.

### Tâche 14 : `/admin/`
- `admin/index.html` + `admin/admin.js` avec supabase-js. Écran de connexion (e-mail, `signInWithOtp` avec `emailRedirectTo` = `/admin/`), en local le lien arrive dans Inbucket (`http://127.0.0.1:54324`). Utilisateur non admin : « Accès réservé » + déconnexion.
- Onglets de la maquette : Rendez-vous (à venir / passés / annulés, groupés par jour, annuler avec confirmation + lien `https://dashboard.stripe.com/payments/<payment_intent>`, ajout manuel : prestation, date, heure, nom, téléphone, note ; `fin` calculée ; erreur `23P01` affichée « Créneau déjà pris »), Disponibilités (édition par jour, ajout/suppression de jours bloqués), Prestations (édition inline, interrupteur réservable/actif), Réglages.
- [ ] Contrôle : connexion via Inbucket, ajout manuel, annulation, modification d'horaire puis vérification dans `/reserver/`. Commit.

### Tâche 15 : site existant
- `index.html` : `componentDidMount` lit les prestations actives (REST, clé publique) ; si succès, `TABS` est construit depuis la base (catégories dans l'ordre fixe, `p` formaté, `dur` formatée, `d` = description), sinon `TABS` statique actuel. Chaque ligne réservable reçoit un lien « Réserver » vers `/reserver/?p=<id>`. Boutons Réserver (`resaHref`) vers `/reserver/` ; `ctaHref` vers `/reserver/` (le WhatsApp provisoire de la PR #14 disparaît). Liens du pied de page vers les pages légales.
- [ ] Contrôle : tarifs identiques à l'actuel avec la base de départ ; Supabase arrêté : tarifs statiques. Garde-fou SEO (diff_gate). Commit.

### Tâche 16 : pages légales
- `mentions-legales/`, `conditions/`, `confidentialite/` au style du site. Champs inconnus balisés `[à compléter]` (SIRET, statut, e-mail). Conditions : arrhes (art. L214-1 Code de la consommation : arrhes perdues si la cliente annule, restituées au double si le professionnel annule), retard, paiement du solde sur place. Confidentialité : données collectées (identité, contact, rendez-vous), finalité, durée (3 ans après le dernier rendez-vous), sous-traitants (Supabase UE, Stripe, Resend, GitHub), droits RGPD.
- [ ] Commit.

---

## Phase 4 — Mise en service (comptes requis)

### Tâche 17 : Supabase en ligne
- Saléme : `npx supabase login` (navigateur), création du projet `glamm-by-marwa` région `eu-west-3` (Paris) ou `eu-central-1`.
- `npx supabase link`, `npx supabase db push`, seed des prestations/horaires/réglages (sans l'admin de test ; admins = e-mail de Marwa + Saléme).
- Auth : site URL `https://glammbymarwa.fr`, redirections `/admin/`.
- `config.js` : URL et clé publique du projet.

### Tâche 18 : Stripe test + Resend
- Clés Stripe **test** (compte de Saléme en attendant celui de Marwa), `npx supabase secrets set STRIPE_SECRET_KEY=… SITE_URL=https://glammbymarwa.fr CRON_SECRET=… RESEND_API_KEY=…`.
- `npx supabase functions deploy creneaux reserver` ; `stripe-webhook` et `rappels` avec `--no-verify-jwt`.
- Endpoint webhook Stripe → `…/functions/v1/stripe-webhook` (événements `checkout.session.completed`, `checkout.session.expired`), secret `STRIPE_WEBHOOK_SECRET`.
- Resend : domaine glammbymarwa.fr, enregistrements DNS dans hPanel (compte Hostinger de Marwa), vérification.

### Tâche 19 : tâche quotidienne
- `.github/workflows/quotidien.yml` : cron `0 17 * * *` + `workflow_dispatch`, `curl -fsS -X POST "$SUPABASE_URL/functions/v1/rappels" -H "x-cron-secret: $CRON_SECRET"` ; secrets GitHub `SUPABASE_URL`, `CRON_SECRET`. Lancer une fois à la main.

### Tâche 20 : essai complet en mode test
- agent-browser sur la preview locale pointant vers le projet en ligne : réservation Maquillage invitée, carte `4242 4242 4242 4242`, retour « C'est réservé », e-mails reçus, RDV visible dans l'admin, créneau disparu de `/reserver/`, annulation dans l'admin, créneau revenu. Paiement abandonné : créneau libéré après expiration.

### Tâche 21 : passage en réel (validation Saléme obligatoire)
- Checklist : compte Stripe de Marwa activé, clés **live** + webhook live ; arrhes et durées validées par Marwa ; `grep -r "à compléter"` vide ; e-mails de Marwa dans `admins` et `email_notif` ; fiche Planity fermée par Marwa.
- Garde-fou SEO sur `index.html`, PR `feat/reservation`, merge après accord.
```
