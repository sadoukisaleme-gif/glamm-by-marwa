import { joursDuMois, jourSemaine, parisVersUtc } from './temps.ts';

export type Horaire = { jour_semaine: number; debut: string; fin: string };
export type Bloque = { debut: string; fin: string }; // dates AAAA-MM-JJ, fin incluse
export type Occupe = { debut: Date; fin: Date }; // fin inclut la pause
export type Contexte = {
  dureeMin: number; pauseMin: number; pasMin: number; delaiMinH: number; horizonMois: number;
  horaires: Horaire[]; bloques: Bloque[]; occupes: Occupe[]; maintenant: Date;
};
const MIN = 60_000;

/** Créneaux libres d'un jour (heure de Paris), en instants ISO UTC. */
export function creneauxDuJour(jour: string, c: Contexte): string[] {
  if (c.bloques.some((b) => b.debut <= jour && jour <= b.fin)) return [];
  const min = c.maintenant.getTime() + c.delaiMinH * 3_600_000;
  const lim = new Date(c.maintenant);
  lim.setUTCMonth(lim.getUTCMonth() + c.horizonMois);
  const out: string[] = [];
  const plages = c.horaires.filter((p) => p.jour_semaine === jourSemaine(jour)).sort((a, b) => a.debut.localeCompare(b.debut));
  for (const p of plages) {
    const fermeture = parisVersUtc(jour, p.fin).getTime();
    // la prestation doit finir avant la fermeture ; la pause peut dépasser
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
  for (const j of joursDuMois(mois)) {
    const s = creneauxDuJour(j, c);
    if (s.length) res[j] = s;
  }
  return res;
}
