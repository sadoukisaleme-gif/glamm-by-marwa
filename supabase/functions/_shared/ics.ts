const date = (d: Date) => d.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
const esc = (s: string) => s.replace(/\\/g, '\\\\').replace(/([,;])/g, '\\$1').replace(/\n/g, '\\n');

/** Fichier .ics minimal (un événement), pour « Ajouter à mon agenda ». */
export function ics(e: { uid: string; titre: string; lieu: string; debut: Date; fin: Date }): string {
  return [
    'BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Glamm by Marwa//Reservation//FR', 'METHOD:PUBLISH',
    'BEGIN:VEVENT',
    `UID:${e.uid}@glammbymarwa.fr`, `DTSTAMP:${date(new Date())}`,
    `DTSTART:${date(e.debut)}`, `DTEND:${date(e.fin)}`,
    `SUMMARY:${esc(e.titre)}`, `LOCATION:${esc(e.lieu)}`,
    'END:VEVENT', 'END:VCALENDAR', '',
  ].join('\r\n');
}
