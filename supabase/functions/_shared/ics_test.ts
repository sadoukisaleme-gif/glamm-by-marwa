import { assert, assertEquals } from 'jsr:@std/assert@1';
import { ics } from './ics.ts';

Deno.test('événement agenda', () => {
  const s = ics({
    uid: 'abc', titre: 'Maquillage mariée', lieu: '206 rue Henri Moissant, 30000 Nîmes',
    debut: new Date('2027-01-12T09:00:00Z'), fin: new Date('2027-01-12T11:00:00Z'),
  });
  const lignes = s.split('\r\n');
  assertEquals(lignes[0], 'BEGIN:VCALENDAR');
  assert(lignes.includes('BEGIN:VEVENT'));
  assert(lignes.includes('UID:abc@glammbymarwa.fr'));
  assert(lignes.includes('DTSTART:20270112T090000Z'));
  assert(lignes.includes('DTEND:20270112T110000Z'));
  assert(lignes.includes('SUMMARY:Maquillage mariée'));
  assert(lignes.includes('LOCATION:206 rue Henri Moissant\\, 30000 Nîmes'));
  assert(s.endsWith('END:VCALENDAR\r\n'));
});
