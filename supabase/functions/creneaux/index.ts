import { creneauxDuMois } from '../_shared/creneaux.ts';
import { json, preflight } from '../_shared/cors.ts';
import { admin, contexte, UUID } from '../_shared/db.ts';
import { parisVersUtc } from '../_shared/temps.ts';

// GET ?prestation=<uuid>&mois=AAAA-MM : jours du mois avec leurs créneaux libres (instants ISO UTC)
Deno.serve(async (req) => {
  const pf = preflight(req);
  if (pf) return pf;
  const u = new URL(req.url);
  const id = u.searchParams.get('prestation') ?? '';
  const mois = u.searchParams.get('mois') ?? '';
  if (!UUID.test(id) || !/^\d{4}-(0[1-9]|1[0-2])$/.test(mois)) return json(req, { erreur: 'Paramètres invalides' }, 400);
  const [y, m] = mois.split('-').map(Number);
  const suivant = m === 12 ? `${y + 1}-01` : `${y}-${String(m + 1).padStart(2, '0')}`;
  const de = parisVersUtc(`${mois}-01`, '00:00');
  const a = parisVersUtc(`${suivant}-01`, '00:00');
  try {
    // +1 jour : une pause peut déborder sur le mois suivant
    const r = await contexte(admin(), id, de, new Date(a.getTime() + 86_400_000));
    if (!r) return json(req, { erreur: 'Prestation introuvable' }, 404);
    const { prestation: p, ctx } = r;
    return json(req, {
      horizon_mois: ctx.horizonMois,
      prestation: { id: p.id, nom: p.nom, prix_cents: p.prix_cents, arrhes_cents: p.arrhes_cents, duree_min: p.duree_min },
      jours: creneauxDuMois(mois, ctx),
    });
  } catch (e) {
    console.error(e);
    return json(req, { erreur: 'Service indisponible' }, 500);
  }
});
