import { createClient, type SupabaseClient } from 'npm:@supabase/supabase-js@2';
import type { Contexte } from './creneaux.ts';
import { jourParis } from './temps.ts';

export const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const cleServeur = () => {
  const s = Deno.env.get('SUPABASE_SECRET_KEYS');
  return s ? JSON.parse(s).default : Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
};
export const admin = () => createClient(Deno.env.get('SUPABASE_URL')!, cleServeur(), { auth: { persistSession: false } });

export type Prestation = { id: string; nom: string; categorie: string; prix_cents: number; arrhes_cents: number; duree_min: number; reservable: boolean };

/** Prestation réservable + contexte de calcul des créneaux sur [de, a). null si la prestation n'est pas réservable. */
export async function contexte(db: SupabaseClient, prestationId: string, de: Date, a: Date) {
  const [p, r, h, b, o] = await Promise.all([
    db.from('prestations').select('id, nom, categorie, prix_cents, arrhes_cents, duree_min, reservable').eq('id', prestationId).eq('actif', true).maybeSingle(),
    db.from('reglages').select('*').eq('id', 1).single(),
    db.from('horaires').select('jour_semaine, debut, fin'),
    db.from('jours_bloques').select('debut, fin').lte('debut', jourParis(a)).gte('fin', jourParis(de)),
    db.rpc('creneaux_occupes', { p_de: de.toISOString(), p_a: a.toISOString() }),
  ]);
  for (const x of [p, r, h, b, o]) if (x.error) throw x.error;
  const prestation = p.data as Prestation | null;
  if (!prestation?.reservable) return null;
  const ctx: Contexte = {
    dureeMin: prestation.duree_min, pauseMin: r.data.pause_min, pasMin: r.data.pas_min,
    delaiMinH: r.data.delai_min_h, horizonMois: r.data.horizon_mois,
    horaires: h.data ?? [], bloques: b.data ?? [],
    occupes: (o.data as { debut: string; fin: string }[]).map((x) => ({ debut: new Date(x.debut), fin: new Date(x.fin) })),
    maintenant: new Date(),
  };
  return { prestation, reglages: r.data, ctx };
}
