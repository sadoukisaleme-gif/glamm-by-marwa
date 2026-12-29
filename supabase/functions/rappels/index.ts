import { admin } from '../_shared/db.ts';
import { rappel } from '../_shared/email.ts';
import { jourParis, parisVersUtc } from '../_shared/temps.ts';

// POST quotidien (GitHub Actions) : rappel la veille + garde le projet Supabase éveillé
Deno.serve(async (req) => {
  const secret = Deno.env.get('CRON_SECRET');
  if (!secret || req.headers.get('x-cron-secret') !== secret) return new Response('non autorisé', { status: 401 });
  const db = admin();
  const demain = jourParis(new Date(Date.now() + 86_400_000));
  const de = parisVersUtc(demain, '00:00');
  const a = parisVersUtc(jourParis(new Date(de.getTime() + 36 * 3_600_000)), '00:00'); // lendemain, changement d'heure compris
  const [{ data, error }, { data: reg }] = await Promise.all([
    db.from('reservations').select('*, prestations(nom, duree_min)').eq('statut', 'confirmee').eq('rappel_envoye', false)
      .gte('debut', de.toISOString()).lt('debut', a.toISOString()),
    db.from('reglages').select('email_notif').eq('id', 1).single(),
  ]);
  if (error) {
    console.error(error);
    return new Response('erreur', { status: 500 });
  }
  for (const r of data) {
    await rappel(r, reg?.email_notif ?? undefined);
    await db.from('reservations').update({ rappel_envoye: true }).eq('id', r.id);
  }
  return Response.json({ envoyes: data.length });
});
