export const TZ = 'Europe/Paris';

const fmt = new Intl.DateTimeFormat('en-CA', {
  timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit',
  hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23',
});
const parts = (d: Date) => Object.fromEntries(fmt.formatToParts(d).map((p) => [p.type, p.value]));

// Écart (ms) entre l'heure affichée à Paris et l'UTC, à l'instant t
const decalage = (t: number) => {
  const p = parts(new Date(t));
  return Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute, +p.second) - Math.floor(t / 1000) * 1000;
};

/** Heure murale de Paris (jour AAAA-MM-JJ, heure HH:MM[:SS]) vers instant UTC. */
export function parisVersUtc(jour: string, heure: string): Date {
  const [y, m, d] = jour.split('-').map(Number);
  const [h, mi] = heure.split(':').map(Number);
  const naif = Date.UTC(y, m - 1, d, h, mi);
  const t = naif - decalage(naif);
  return new Date(naif - decalage(t)); // 2e passe : corrige les jours de changement d'heure
}

export const jourParis = (d: Date) => { const p = parts(d); return `${p.year}-${p.month}-${p.day}`; };
export const heureParis = (d: Date) => { const p = parts(d); return `${p.hour}:${p.minute}`; };

/** 1 = lundi … 7 = dimanche */
export function jourSemaine(jour: string): number {
  const [y, m, d] = jour.split('-').map(Number);
  return ((new Date(Date.UTC(y, m - 1, d)).getUTCDay() + 6) % 7) + 1;
}

export function joursDuMois(mois: string): string[] {
  const [y, m] = mois.split('-').map(Number);
  const n = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return Array.from({ length: n }, (_, i) => `${mois}-${String(i + 1).padStart(2, '0')}`);
}

const longue = new Intl.DateTimeFormat('fr-FR', {
  timeZone: TZ, weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', hour: '2-digit', minute: '2-digit',
});
/** « samedi 16 janvier 2027 à 10:00 » */
export const dateLongue = (d: Date) => longue.format(d);
