import Stripe from 'npm:stripe@^22';
import { creneauxDuJour } from '../_shared/creneaux.ts';
import { json, preflight } from '../_shared/cors.ts';
import { admin, contexte, UUID } from '../_shared/db.ts';
import { dateLongue, jourParis, parisVersUtc } from '../_shared/temps.ts';

// créé au premier paiement : sans clé, le constructeur lève une erreur et ferait planter toute la fonction
let client: Stripe | undefined;
const stripe = () => (client ??= new Stripe(Deno.env.get('STRIPE_SECRET_KEY') ?? ''));
const SITE = Deno.env.get('SITE_URL') ?? 'https://glammbymarwa.fr';
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const TEL = /^(?:\+33\s?|0)[1-9](?:[\s.-]?\d{2}){4}$/;
const PRIS = "Ce créneau n'est plus disponible, merci d'en choisir un autre.";
const txt = (v: unknown, max: number) => (typeof v === 'string' ? v.trim().slice(0, max) : '');

// POST : vérifie le créneau, le bloque 31 min et renvoie l'URL de paiement Stripe.
// shortcut: pas de plafond anti-abus (un robot pourrait bloquer des créneaux 31 min), en ajouter un par e-mail si ça arrive
Deno.serve(async (req) => {
  const pf = preflight(req);
  if (pf) return pf;
  if (req.method !== 'POST') return json(req, { erreur: 'Méthode non autorisée' }, 405);
  let b: Record<string, unknown>;
  try { b = await req.json(); } catch { return json(req, { erreur: 'Requête invalide' }, 400); }

  // Retour « paiement annulé » : libère tout de suite le créneau et ferme la session Stripe
  if ('liberer' in b) {
    if (typeof b.liberer !== 'string' || !UUID.test(b.liberer)) return json(req, { erreur: 'Requête invalide' }, 400);
    try {
      const { data } = await admin().from('reservations').update({ statut: 'expiree' })
        .eq('id', b.liberer).eq('statut', 'en_attente').select('stripe_session_id').maybeSingle();
      if (data?.stripe_session_id) await stripe().checkout.sessions.expire(data.stripe_session_id).catch((e) => console.error('Stripe expire', e));
      return json(req, { ok: true });
    } catch (e) {
      console.error(e);
      return json(req, { erreur: 'Service indisponible' }, 500);
    }
  }

  const id = txt(b.prestation_id, 36), prenom = txt(b.prenom, 80), nom = txt(b.nom, 80);
  const email = txt(b.email, 200).toLowerCase(), tel = txt(b.tel, 20), message = txt(b.message, 1000);
  const debut = new Date(txt(b.debut, 40));
  if (!UUID.test(id) || isNaN(debut.getTime())) return json(req, { erreur: 'Créneau invalide' }, 400);
  if (!prenom || !nom) return json(req, { erreur: 'Prénom et nom obligatoires' }, 400);
  if (!EMAIL.test(email)) return json(req, { erreur: 'Adresse e-mail invalide' }, 400);
  if (!TEL.test(tel)) return json(req, { erreur: 'Numéro de téléphone invalide' }, 400);
  if (b.mode !== 'arrhes' && b.mode !== 'total') return json(req, { erreur: 'Mode de paiement invalide' }, 400);
  if (b.cgv !== true) return json(req, { erreur: "Merci d'accepter les conditions de réservation" }, 400);
  const mode = b.mode;

  try {
    const db = admin();
    const jour = jourParis(debut);
    const de = parisVersUtc(jour, '00:00');
    const r = await contexte(db, id, de, new Date(de.getTime() + 2 * 86_400_000));
    if (!r) return json(req, { erreur: 'Prestation introuvable' }, 404);
    const { prestation: p, ctx } = r;
    if (mode === 'arrhes' && p.arrhes_cents <= 0) return json(req, { erreur: 'Arrhes indisponibles pour cette prestation' }, 400);
    if (!creneauxDuJour(jour, ctx).includes(debut.toISOString())) return json(req, { erreur: PRIS }, 409);

    const fin = new Date(debut.getTime() + (ctx.dureeMin + ctx.pauseMin) * 60_000);
    const montant = mode === 'arrhes' ? p.arrhes_cents : p.prix_cents; // toujours depuis la base
    const expire = new Date(Date.now() + 31 * 60_000); // Stripe : 30 min minimum
    const { data: resaId, error } = await db.rpc('creer_reservation', {
      p_prestation: id, p_debut: debut.toISOString(), p_fin: fin.toISOString(), p_mode: mode, p_prix: p.prix_cents,
      p_prenom: prenom, p_nom: nom, p_email: email, p_tel: tel, p_message: message || null, p_expire: expire.toISOString(),
    });
    if (error) {
      if (error.code === '23P01') return json(req, { erreur: PRIS }, 409);
      throw error;
    }
    try {
      const session = await stripe().checkout.sessions.create({
        mode: 'payment', locale: 'fr', customer_email: email, expires_at: Math.floor(expire.getTime() / 1000),
        line_items: [{ quantity: 1, price_data: { currency: 'eur', unit_amount: montant, product_data: { name: (mode === 'arrhes' ? 'Arrhes · ' : '') + p.nom, description: dateLongue(debut) } } }],
        metadata: { reservation_id: resaId }, payment_intent_data: { metadata: { reservation_id: resaId } },
        success_url: `${SITE}/reserver/merci/?session={CHECKOUT_SESSION_ID}`,
        cancel_url: `${SITE}/reserver/?p=${id}&annule=${resaId}`,
      });
      await db.from('reservations').update({ stripe_session_id: session.id }).eq('id', resaId);
      return json(req, { url: session.url });
    } catch (e) {
      console.error('Stripe', e);
      await db.from('reservations').update({ statut: 'expiree' }).eq('id', resaId); // libère le créneau
      return json(req, { erreur: 'Paiement momentanément indisponible, réessayez dans quelques minutes.' }, 502);
    }
  } catch (e) {
    console.error(e);
    return json(req, { erreur: 'Service indisponible' }, 500);
  }
});
