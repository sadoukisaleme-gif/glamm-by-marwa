// Parcours de réservation : prestation, puis date et coordonnées, puis paiement Stripe
const G = window.GLAMM;
const WA = 'https://wa.me/33612984456';
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const TEL = /^(?:\+33\s?|0)[1-9](?:[\s.-]?\d{2}){4}$/;
const PHOTOS = { 'Mariée': 'pf-mariee-1.webp', 'Maquillage invitée': 'pf-invitee-1.webp', 'Beauté du regard': 'pf-regard-2.webp', Cours: 'marwa.jpg' };
const ICONES = {
  info: '<path d="M11 3l1.8 5.2L18 10l-5.2 1.8L11 17l-1.8-5.2L4 10l5.2-1.8z"/>',
  duree: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  carte: '<rect x="3" y="6" width="18" height="13" rx="2.5"/><path d="M3 10h18M7 15h3"/>',
  lieu: '<path d="M12 21s7-6.2 7-11.5A7 7 0 0 0 5 9.5C5 14.8 12 21 12 21z"/><circle cx="12" cy="9.5" r="2.5"/>',
  date: '<rect x="3" y="5" width="18" height="16" rx="3"/><path d="M8 3v4M16 3v4M3 10h18"/>',
  solde: '<rect x="3" y="7" width="18" height="13" rx="2.5"/><path d="M3 11h18M16 15.5h2M6 7l9-3 1.5 3"/>',
};
const ico = (n) => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICONES[n]}</svg>`;
const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const euros = (c) => (c / 100).toLocaleString('fr-FR', { maximumFractionDigits: 2 }) + ' €';
const duree = (m) => (m < 60 ? `${m} min` : `${Math.floor(m / 60)} h${m % 60 ? ' ' + String(m % 60).padStart(2, '0') : ''}`);
const paris = (o) => new Intl.DateTimeFormat('fr-FR', { timeZone: 'Europe/Paris', ...o });
const heure = (iso) => paris({ hour: '2-digit', minute: '2-digit' }).format(new Date(iso));
const jourLong = (j) => paris({ weekday: 'long', day: 'numeric', month: 'long' }).format(new Date(j + 'T12:00:00Z'));
const moisLong = (m) => paris({ month: 'long', year: 'numeric' }).format(new Date(m + '-15T12:00:00Z'));
const ajoutMois = (m, n) => { const [y, mm] = m.split('-').map(Number); return new Date(Date.UTC(y, mm - 1 + n, 1)).toISOString().slice(0, 7); };
const MOIS_COURANT = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Paris' }).format(new Date()).slice(0, 7);
const aide = `<a href="${WA}" target="_blank" rel="noopener">écrivez-moi sur WhatsApp</a>`;

const s = { prestations: [], p: null, mois: MOIS_COURANT, horizon: 12, jours: {}, jour: null, creneau: null };
const mode = () => document.querySelector('input[name=mode]:checked')?.value;

function alerte(html, erreur = false) {
  const a = $('alerte');
  a.className = 'alerte' + (erreur ? ' erreur' : '');
  a.innerHTML = html;
  a.hidden = !html;
  if (html) a.scrollIntoView({ behavior: 'smooth', block: 'center' });
}

function etapes() {
  const n = s.p ? 1 : 0;
  [...$('etapes').children].forEach((li, i) => { li.className = i < n ? 'fait' : i === n ? 'encours' : ''; li.toggleAttribute('aria-current', i === n); });
}

// Carte « Votre prestation » : liste au départ, récapitulatif une fois choisie
function prestation() {
  const p = s.p;
  if (!p) {
    let cat = '';
    $('presta').innerHTML = !s.prestations.length ? `<p class="vide">La réservation en ligne est momentanément indisponible. Pour réserver, ${aide}.</p>`
      : '<div class="choix">' + s.prestations.map((x) => {
        const t = x.categorie !== cat ? `<h4 class="eyebrow">${esc((cat = x.categorie))}</h4>` : '';
        return `${t}<button type="button" class="presta" data-id="${x.id}"><span><span class="n">${esc(x.nom)}</span><span class="d">${duree(x.duree_min)}${x.description ? ' · ' + esc(x.description) : ''}</span></span><span class="p">${euros(x.prix_cents)}</span></button>`;
      }).join('') + `</div><p class="vide" style="margin-top:16px;">Lash lifting, maquillage à domicile ou sur le lieu de l'événement : ${aide}.</p>`;
    return;
  }
  const lignes = [];
  if (p.description) lignes.push(['info', esc(p.description)]);
  lignes.push(['duree', `Durée : ≈ ${duree(p.duree_min)}`]);
  if (p.arrhes_cents > 0) lignes.push(['carte', `Arrhes en ligne : ${euros(p.arrhes_cents)}`]);
  if (s.creneau) {
    const fin = new Date(new Date(s.creneau).getTime() + p.duree_min * 60000).toISOString();
    lignes.push(['date', `<b style="font-weight:500;">${jourLong(s.jour)} · ${heure(s.creneau)} → ${heure(fin)}</b>`]);
  }
  lignes.push(['lieu', 'Au salon · 206 rue Henri Moissant, Nîmes']);
  const reste = mode() === 'arrhes' ? p.prix_cents - p.arrhes_cents : 0;
  $('presta').innerHTML = `<div class="choisie">
      <img src="/assets/${PHOTOS[p.categorie] ?? 'marwa.jpg'}" alt="">
      <div><h3>${esc(p.nom)}</h3><ul>${lignes.map(([i, t]) => `<li>${ico(i)}<span>${t}</span></li>`).join('')}</ul>
        <button type="button" class="lienbtn" id="changer">Changer de prestation</button></div>
      <div class="prix"><b>${euros(p.prix_cents)}</b><span class="pilule">Prix total</span></div>
    </div>
    <div class="solde">${ico('solde')}<div><strong>${reste ? 'Reste à régler sur place' : 'Rien à régler sur place'}</strong>${reste ? 'Le solde se règle le jour du rendez-vous.' : 'La prestation est réglée en totalité en ligne.'}</div><b>${euros(reste)}</b></div>`;
  $('changer').onclick = () => {
    s.p = s.creneau = s.jour = null;
    $('bloc-date').hidden = $('bloc-form').hidden = true;
    history.replaceState(null, '', location.pathname);
    prestation(); etapes();
  };
}

async function chargerPrestations() {
  try {
    const r = await fetch(`${G.supabaseUrl}/rest/v1/prestations?select=id,categorie,nom,description,prix_cents,arrhes_cents,duree_min&reservable=eq.true&order=ordre`, { headers: { apikey: G.anonKey } });
    if (!r.ok) throw new Error(r.status);
    s.prestations = await r.json();
  } catch { s.prestations = []; }
  prestation();
}

function choisir(id) {
  s.p = s.prestations.find((x) => x.id === id) ?? null;
  if (!s.p) return;
  history.replaceState(null, '', `?p=${id}`);
  s.mois = MOIS_COURANT; s.jour = s.creneau = null;
  $('bloc-date').hidden = $('bloc-form').hidden = false;
  paiement(); prestation(); etapes(); bouton();
  chargerMois(2);
  $('bloc-date').scrollIntoView({ behavior: 'smooth', block: 'start' });
}

// essais : nombre de mois suivants à tenter si le mois affiché n'a aucun créneau
async function chargerMois(essais = 0) {
  $('mois').textContent = moisLong(s.mois);
  $('cal').innerHTML = '<p class="vide" style="grid-column:1/-1;">Chargement des disponibilités…</p>';
  $('creneaux').innerHTML = ''; $('titre-creneaux').textContent = '';
  try {
    const r = await fetch(`${G.fonctions}/creneaux?prestation=${s.p.id}&mois=${s.mois}`);
    if (!r.ok) throw new Error(r.status);
    const d = await r.json();
    s.jours = d.jours; s.horizon = d.horizon_mois;
  } catch {
    $('cal').innerHTML = `<p class="vide" style="grid-column:1/-1;">Impossible de charger les disponibilités. Réessayez ou ${aide}.</p>`;
    return;
  }
  if (!Object.keys(s.jours).length && essais > 0 && s.mois < ajoutMois(MOIS_COURANT, s.horizon)) { s.mois = ajoutMois(s.mois, 1); return chargerMois(essais - 1); }
  if (s.jour && !s.jours[s.jour]) { s.jour = s.creneau = null; prestation(); bouton(); }
  if (!s.jour) s.jour = Object.keys(s.jours)[0] ?? null; // premier jour libre présélectionné
  calendrier();
}

function calendrier() {
  $('prec').disabled = s.mois <= MOIS_COURANT;
  $('suiv').disabled = s.mois >= ajoutMois(MOIS_COURANT, s.horizon);
  const [y, m] = s.mois.split('-').map(Number);
  const nb = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const decalage = (new Date(Date.UTC(y, m - 1, 1)).getUTCDay() + 6) % 7;
  let h = ['Lun', 'Mar', 'Mer', 'Jeu', 'Ven', 'Sam', 'Dim'].map((d) => `<span class="dow">${d}</span>`).join('') + '<span></span>'.repeat(decalage);
  for (let d = 1; d <= nb; d++) {
    const j = `${s.mois}-${String(d).padStart(2, '0')}`;
    h += s.jours[j]
      ? `<button type="button" class="j${j === s.jour ? ' sel' : ''}" data-j="${j}" aria-label="${jourLong(j)}" aria-pressed="${j === s.jour}">${d}</button>`
      : `<span class="j">${d}</span>`;
  }
  $('cal').innerHTML = h;
  creneaux();
}

function creneaux() {
  if (!s.jour || !s.jours[s.jour]) {
    $('titre-creneaux').textContent = Object.keys(s.jours).length ? 'Choisissez un jour' : 'Aucun créneau libre ce mois-ci';
    $('creneaux').innerHTML = '';
    return;
  }
  $('titre-creneaux').innerHTML = `Créneaux disponibles<br>le ${jourLong(s.jour)}`;
  $('creneaux').innerHTML = s.jours[s.jour].map((c) => `<button type="button" data-c="${c}" class="${c === s.creneau ? 'sel' : ''}" aria-pressed="${c === s.creneau}">${heure(c)}</button>`).join('');
}

function paiement() {
  const p = s.p, arrhes = p.arrhes_cents > 0;
  $('paiement').innerHTML = (arrhes ? `<label class="option"><input type="radio" name="mode" value="arrhes" checked><span class="t">Payer les arrhes<i></i></span><span class="m">${euros(p.arrhes_cents)}</span><small>Le reste (${euros(p.prix_cents - p.arrhes_cents)}) se règle le jour du rendez-vous.</small></label>` : '')
    + `<label class="option"><input type="radio" name="mode" value="total"${arrhes ? '' : ' checked'}><span class="t">Tout régler maintenant<i></i></span><span class="m">${euros(p.prix_cents)}</span><small>Rien à payer le jour J.</small></label>`;
}
function bouton() {
  const b = $('payer');
  b.disabled = !s.creneau;
  b.textContent = !s.creneau ? 'Choisissez un créneau' : `Payer ${euros(mode() === 'arrhes' ? s.p.arrhes_cents : s.p.prix_cents)} et réserver`;
}

$('presta').addEventListener('click', (e) => { const b = e.target.closest('.presta'); if (b) choisir(b.dataset.id); });
$('prec').onclick = () => { s.mois = ajoutMois(s.mois, -1); s.jour = null; chargerMois(); };
$('suiv').onclick = () => { s.mois = ajoutMois(s.mois, 1); s.jour = null; chargerMois(); };
$('cal').onclick = (e) => { const b = e.target.closest('[data-j]'); if (!b) return; s.jour = b.dataset.j; s.creneau = null; calendrier(); prestation(); bouton(); };
$('creneaux').onclick = (e) => { const b = e.target.closest('[data-c]'); if (!b) return; s.creneau = b.dataset.c; creneaux(); prestation(); bouton(); };
$('paiement').onchange = () => { bouton(); prestation(); };

$('bloc-form').onsubmit = async (e) => {
  e.preventDefault();
  if (!s.creneau) return;
  const f = $('bloc-form');
  $('tel').setCustomValidity(TEL.test($('tel').value.trim()) ? '' : 'Numéro français à 10 chiffres, par exemple 06 12 34 56 78.');
  if (!f.reportValidity()) return;
  const btn = $('payer'); btn.disabled = true; btn.textContent = 'Redirection vers le paiement…';
  alerte('');
  try {
    const r = await fetch(`${G.fonctions}/reserver`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        prestation_id: s.p.id, debut: s.creneau, mode: mode(), cgv: $('cgv').checked,
        prenom: f.prenom.value, nom: f.nom.value, email: f.email.value, tel: f.tel.value, message: f.message.value,
      }),
    });
    const d = await r.json().catch(() => ({}));
    if (r.ok && d.url) { location.href = d.url; return; }
    if (r.status === 409) {
      alerte(esc(d.erreur), true);
      s.creneau = null; prestation(); chargerMois();
    } else alerte(`${esc(d.erreur ?? 'Une erreur est survenue.')} Si le problème continue, ${aide}.`, true);
  } catch {
    alerte(`Connexion impossible. Vérifiez votre réseau ou ${aide}.`, true);
  }
  bouton();
};

// Démarrage : retour de paiement annulé (libère le créneau), puis présélection ?p=
const q = new URLSearchParams(location.search);
const annule = q.get('annule');
if (annule && UUID.test(annule)) {
  await fetch(`${G.fonctions}/reserver`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ liberer: annule }) }).catch(() => {});
  alerte('Paiement annulé : votre créneau a été libéré. Vous pouvez en choisir un autre.');
}
etapes();
await chargerPrestations();
if (q.get('p')) choisir(q.get('p'));
