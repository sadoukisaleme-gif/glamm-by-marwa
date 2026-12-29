import Stripe from 'npm:stripe@^22';
import { admin } from '../_shared/db.ts';
import { notifier } from '../_shared/email.ts';

// créé au premier paiement : sans clé, le constructeur lève une erreur et ferait planter toute la fonction
let client: Stripe | undefined;
const stripe = () => (client ??= new Stripe(Deno.env.get('STRIPE_SECRET_KEY') ?? ''));
const cryptoProvider = Stripe.createSubtleCryptoProvider(); // Deno : vérification asynchrone obligatoire

Deno.serve(async (req) => {
  const body = await req.text(); // corps brut, requis pour la signature
  let ev: Stripe.Event;
  try {
    ev = await stripe().webhooks.constructEventAsync(body, req.headers.get('stripe-signature') ?? '', Deno.env.get('STRIPE_WEBHOOK_SECRET') ?? '', undefined, cryptoProvider);
  } catch (e) {
    console.error('Signature Stripe invalide', e);
    return new Response('signature invalide', { status: 400 });
  }
  if (ev.type !== 'checkout.session.completed' && ev.type !== 'checkout.session.expired') return Response.json({ ok: true });
  const s = ev.data.object as Stripe.Checkout.Session;
  const id = s.metadata?.reservation_id;
  if (!id) return Response.json({ ok: true });
  const db = admin();

  if (ev.type === 'checkout.session.expired') {
    await db.from('reservations').update({ statut: 'expiree' }).eq('id', id).eq('statut', 'en_attente');
    return Response.json({ ok: true });
  }
  const pi = typeof s.payment_intent === 'string' ? s.payment_intent : s.payment_intent?.id ?? null;
  const { data: res, error } = await db.rpc('confirmer_reservation', { p_id: id, p_session: s.id, p_pi: pi, p_montant: s.amount_total ?? 0 });
  if (error) {
    console.error(error);
    return new Response('erreur', { status: 500 }); // Stripe réessaiera
  }
  if (res === 'confirmee' || res === 'conflit') await notifier(db, id, res);
  return Response.json({ ok: true });
});
