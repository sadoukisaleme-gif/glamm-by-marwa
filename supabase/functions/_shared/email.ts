import { encodeBase64 } from 'jsr:@std/encoding@1/base64';
import type { SupabaseClient } from 'npm:@supabase/supabase-js@2';
import { ics } from './ics.ts';
import { dateLongue } from './temps.ts';

export const ADRESSE = '206 rue Henri Moissant, 30000 Nîmes';
export const euros = (c: number) => (c / 100).toLocaleString('fr-FR', { minimumFractionDigits: c % 100 ? 2 : 0 }) + ' €';
const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

type Resa = {
  id: string; debut: string; fin: string; prenom: string; nom: string; email: string | null; tel: string | null; message: string | null;
  mode_paiement: string | null; prix_cents: number; montant_paye_cents: number; prestations: { nom: string; duree_min: number } | null;
};

async function envoyer(a: string, sujet: string, html: string, opts: { replyTo?: string; agenda?: string } = {}) {
  const cle = Deno.env.get('RESEND_API_KEY');
  if (!cle) return console.warn('RESEND_API_KEY absente, e-mail non envoyé :', sujet);
  const r = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: { Authorization: `Bearer ${cle}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      from: Deno.env.get('RESEND_FROM') ?? 'Glamm by Marwa <reservation@glammbymarwa.fr>',
      to: [a], subject: sujet, html, reply_to: opts.replyTo || undefined,
      attachments: opts.agenda ? [{ filename: 'rendez-vous.ics', content: encodeBase64(opts.agenda) }] : undefined,
    }),
  });
  if (!r.ok) console.error('Resend', r.status, await r.text()); // n'empêche jamais la confirmation
}

const gabarit = (titre: string, corps: string) => `<!DOCTYPE html><html lang="fr"><body style="margin:0;background:#f4f4f4;font-family:Helvetica,Arial,sans-serif;color:#0a0a0a">
<div style="max-width:560px;margin:0 auto;padding:32px 20px"><div style="background:#0a0a0a;color:#f5f5f5;padding:22px 26px;border-radius:12px 12px 0 0;font-family:Georgia,serif;font-size:22px;letter-spacing:.04em">Glamm by Marwa</div>
<div style="background:#fff;padding:26px;border-radius:0 0 12px 12px;line-height:1.6;font-size:15px"><h1 style="font-family:Georgia,serif;font-weight:400;font-size:26px;margin:0 0 16px">${titre}</h1>${corps}</div>
<p style="font-size:12px;color:#777;text-align:center;margin-top:18px">Glamm by Marwa · ${ADRESSE} · glammbymarwa.fr</p></div></body></html>`;

const ligne = (k: string, v: string) => `<tr><td style="padding:6px 0;color:#666">${k}</td><td style="padding:6px 0;text-align:right;font-weight:bold">${v}</td></tr>`;
function recap(r: Resa) {
  const reste = r.prix_cents - r.montant_paye_cents;
  return `<table style="width:100%;border-collapse:collapse;margin:8px 0 18px">${ligne('Prestation', esc(r.prestations?.nom ?? ''))}${ligne('Date', esc(dateLongue(new Date(r.debut))))}${ligne('Lieu', ADRESSE)}${ligne('Payé en ligne', euros(r.montant_paye_cents))}${ligne('Reste à régler sur place', euros(reste))}</table>`;
}
const agenda = (r: Resa) => ics({ uid: r.id, titre: `Glamm by Marwa · ${r.prestations?.nom ?? 'Rendez-vous'}`, lieu: ADRESSE, debut: new Date(r.debut), fin: new Date(new Date(r.debut).getTime() + (r.prestations?.duree_min ?? 60) * 60_000) });

/** Après confirmation ou conflit d'un paiement : e-mails cliente et Marwa. */
export async function notifier(db: SupabaseClient, id: string, statut: 'confirmee' | 'conflit') {
  const [{ data: r, error }, { data: reg }] = await Promise.all([
    db.from('reservations').select('*, prestations(nom, duree_min)').eq('id', id).single(),
    db.from('reglages').select('email_notif').eq('id', 1).single(),
  ]);
  if (error || !r) return console.error('notifier', error);
  const marwa = reg?.email_notif as string | null;
  const quand = esc(dateLongue(new Date(r.debut)));
  if (statut === 'conflit') {
    if (marwa) await envoyer(marwa, `⚠️ Paiement reçu sur un créneau déjà pris (${quand})`, gabarit('Créneau en conflit',
      `<p>${esc(r.prenom)} ${esc(r.nom)} a payé ${euros(r.montant_paye_cents)} pour un créneau qui a été réservé entre-temps par quelqu'un d'autre.</p>${recap(r)}<p>Contactez-la pour proposer un autre horaire ou la rembourser depuis Stripe.<br>Téléphone : ${esc(r.tel ?? '')} · E-mail : ${esc(r.email ?? '')}</p>`));
    return;
  }
  const ical = agenda(r);
  if (r.email) await envoyer(r.email, `Votre rendez-vous est confirmé · ${quand}`, gabarit(`C'est réservé, ${esc(r.prenom)} !`,
    `<p>Merci pour votre réservation. Voici le récapitulatif :</p>${recap(r)}<p>Les arrhes versées confirment votre rendez-vous et ne sont pas remboursées en cas d'annulation. En cas d'empêchement, prévenez-moi au plus tôt en répondant à cet e-mail.</p><p>À très vite,<br>Marwa</p>`), { replyTo: marwa ?? undefined, agenda: ical });
  if (marwa) await envoyer(marwa, `Nouvelle réservation · ${esc(r.prestations?.nom ?? '')} · ${quand}`, gabarit('Nouvelle réservation',
    `${recap(r)}<p><strong>${esc(r.prenom)} ${esc(r.nom)}</strong><br>${esc(r.tel ?? '')} · ${esc(r.email ?? '')}</p>${r.message ? `<p style="background:#f4f4f4;padding:12px;border-radius:8px">${esc(r.message)}</p>` : ''}`), { replyTo: r.email ?? undefined, agenda: ical });
}

export async function rappel(r: Resa, replyTo?: string) {
  if (!r.email) return;
  await envoyer(r.email, `Rappel : votre rendez-vous demain · Glamm by Marwa`, gabarit(`À demain, ${esc(r.prenom)} !`,
    `<p>Petit rappel de votre rendez-vous :</p>${recap(r)}<p>Un empêchement ? Répondez à cet e-mail au plus vite.</p><p>Marwa</p>`), { replyTo });
}
