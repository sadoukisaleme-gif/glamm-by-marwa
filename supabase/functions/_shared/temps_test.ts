import { assertEquals } from 'jsr:@std/assert@1';
import { dateLongue, heureParis, jourParis, joursDuMois, jourSemaine, parisVersUtc } from './temps.ts';

Deno.test('hiver UTC+1', () => assertEquals(parisVersUtc('2027-01-12', '09:00').toISOString(), '2027-01-12T08:00:00.000Z'));
Deno.test('été UTC+2', () => assertEquals(parisVersUtc('2027-07-10', '09:00').toISOString(), '2027-07-10T07:00:00.000Z'));
Deno.test("jour du passage à l'heure d'été", () => assertEquals(parisVersUtc('2027-03-28', '09:00').toISOString(), '2027-03-28T07:00:00.000Z'));
Deno.test('accepte HH:MM:SS (Postgres)', () => assertEquals(parisVersUtc('2027-01-12', '14:30:00').toISOString(), '2027-01-12T13:30:00.000Z'));
Deno.test('retour vers Paris', () => {
  const d = new Date('2027-01-12T23:30:00Z');
  assertEquals(jourParis(d), '2027-01-13');
  assertEquals(heureParis(d), '00:30');
});
Deno.test('jour de semaine, 1 = lundi', () => {
  assertEquals(jourSemaine('2027-01-11'), 1);
  assertEquals(jourSemaine('2027-01-17'), 7);
});
Deno.test('jours du mois', () => {
  const j = joursDuMois('2027-02');
  assertEquals(j.length, 28);
  assertEquals(j[0], '2027-02-01');
});
Deno.test('date longue en français', () => {
  assertEquals(dateLongue(new Date('2027-01-16T09:00:00Z')), 'samedi 16 janvier 2027 à 10:00');
});
