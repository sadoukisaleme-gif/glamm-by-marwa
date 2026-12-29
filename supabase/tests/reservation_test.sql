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
