import { assertEquals } from 'jsr:@std/assert@1';
import { type Contexte, creneauxDuJour, creneauxDuMois } from './creneaux.ts';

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
Deno.test('jour bloqué', () => {
  assertEquals(creneauxDuJour('2027-01-12', { ...base, bloques: [{ debut: '2027-01-10', fin: '2027-01-12' }] }), []);
});
Deno.test('réservation existante 10:00-11:00 Paris', () => {
  const c = { ...base, occupes: [{ debut: new Date('2027-01-12T09:00:00Z'), fin: new Date('2027-01-12T10:00:00Z') }] };
  assertEquals(h(creneauxDuJour('2027-01-12', c)), ['08:00', '10:00']);
});
Deno.test('la pause du nouveau RDV compte', () => {
  const c = { ...base, pauseMin: 30, occupes: [{ debut: new Date('2027-01-12T10:00:00Z'), fin: new Date('2027-01-12T11:00:00Z') }] };
  assertEquals(h(creneauxDuJour('2027-01-12', c)), ['08:00', '08:30']);
});
Deno.test('délai minimum', () => {
  assertEquals(creneauxDuJour('2027-01-12', { ...base, maintenant: new Date('2027-01-11T08:45:00Z') }).length, 3);
});
Deno.test('horizon', () => assertEquals(creneauxDuJour('2027-03-02', { ...base, horizonMois: 1 }), []));
Deno.test("heure d'été", () => {
  const c = { ...base, horaires: [{ jour_semaine: 7, debut: '09:00', fin: '10:00' }] };
  assertEquals(creneauxDuJour('2027-03-28', c), ['2027-03-28T07:00:00.000Z']);
});
Deno.test('mois : seulement les jours avec créneaux', () => {
  assertEquals(Object.keys(creneauxDuMois('2027-01', base)), ['2027-01-05', '2027-01-12', '2027-01-19', '2027-01-26']);
});
