// Parcours de réservation : prestation, puis date et heure, puis coordonnées et paiement Stripe
const G = window.GLAMM;
const WA = 'https://wa.me/33612984456';
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const TEL = /^(?:\+33\s?|0)[1-9](?:[\s.-]?\d{2}){4}$/;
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

const s = { prestations: [], p: null, mois: MOIS_COURANT, horizon: 12, jours: {}, jour: null, creneau: null };

function alerte(html, erreur = false) {
  const a = $('alerte');
  a.className = 'alerte' + (erreur ? ' erreur' : '');
  a.innerHTML = html;
  a.hidden = !html;
  if (html) a.scrollIntoView({ behavior: 'smooth', block: 'center' });
}
const aide = `<a href="${WA}" target="_blank" rel="noopener">écrivez-moi sur WhatsApp</a>`;

function etapes() {
  const n = !s.p ? 0 : !s.creneau ? 1 : 2;
  [...$('etapes').children].forEach((li, i) => {
    li.className = i < n ? 'fait' : i === n ? 'encours' : '';
    li.textContent = li.textContent.replace(' ✓', '') + (i < n ? ' ✓' : '');
  });
}

function recap() {
  const p = s.p;
  const lieu = `<div class="encadre"><strong>AU SALON</strong><br>206 rue Henri Moissant, 30000 Nîmes<br><br>Maquillage à domicile ou sur le lieu de l'événement ? <a href="${WA}" target="_blank" rel="noopener">Écrivez-moi sur WhatsApp →</a></div>`;
  if (!p) { $('recap').innerHTML = `<div class="eyebrow">Votre prestation</div><h3>À choisir</h3><p class="muted">Sélectionnez une prestation pour voir les disponibilités.</p>${lieu}`; return; }
  const mode = document.querySelector('input[name=mode]:checked')?.value;
  const lignes = [];
  if (s.creneau) {
    const fin = new Date(new Date(s.creneau).getTime() + p.duree_min * 60000).toISOString();
    lignes.push(['Date', jourLong(s.jour)], ['Heure', `${heure(s.creneau)} → ${heure(fin)}`]);
  }
  lignes.push(['Prix', euros(p.prix_cents)]);
  if (mode === 'arrhes') lignes.push(['Arrhes en ligne', euros(p.arrhes_cents)], ['Reste sur place', euros(p.prix_cents - p.arrhes_cents), 'forte']);
  else if (mode === 'total') lignes.push(['Payé en ligne', euros(p.prix_cents), 'forte']);
  $('recap').innerHTML = `<div class="eyebrow">Votre prestation</div><h3>${esc(p.nom)}</h3><div class="muted">Durée ≈ ${duree(p.duree_min)} · au salon</div>
    <div style="margin-top:18px;border-top:1px solid var(--line);">${lignes.map(([k, v, c]) => `<div class="ligne ${c ?? ''}"><span>${k}</span><b>${v}</b></div>`).join('')}</div>
    <p style="margin-top:18px;"><button type="button" class="lienbtn" id="changer">Changer de prestation</button></p>${lieu}`;
  $('changer').onclick = () => { s.p = s.creneau = s.jour = null; $('bloc-presta').hidden = false; $('bloc-date').hidden = $('bloc-form').hidden = true; history.replaceState(null, '', location.pathname); recap(); etapes(); };
}

async function chargerPrestations() {
  try {
    const r = await fetch(`${G.supabaseUrl}/rest/v1/prestations?select=id,categorie,nom,description,prix_cents,arrhes_cents,duree_min&reservable=eq.true&order=ordre`, { headers: { apikey: G.anonKey } });
    if (!r.ok) throw new Error(r.status);
    s.prestations = await r.json();
  } catch {
    $('prestations').innerHTML = `<p class="vide">La réservation en ligne est momentanément indisponible. Pour réserver, ${aide}.</p>`;
    return;
  }
  let cat = '';
  $('prestations').innerHTML = s.prestations.map((p) => {
    const t = p.categorie !== cat ? `<h4 class="eyebrow">${esc((cat = p.categorie))}</h4>` : '';
    return `${t}<button type="button" class="presta" data-id="${p.id}"><span><span class="n">${esc(p.nom)}</span><span class="d">${duree(p.duree_min)}${p.description ? ' · ' + esc(p.description) : ''}</span></span><span class="p">${euros(p.prix_cents)}</span></button>`;
  }).join('') + `<p class="vide" style="margin-top:12px;">Lash lifting, maquillage à domicile ou autre demande : ${aide}.</p>`;
  $('prestations').onclick = (e) => { const b = e.target.closest('.presta'); if (b) choisir(b.dataset.id); };
}

function choisir(id) {
  s.p = s.prestations.find((p) => p.id === id) ?? null;
  if (!s.p) return;
  history.replaceState(null, '', `?p=${id}`);
  s.mois = MOIS_COURANT; s.jour = s.creneau = null;
  $('bloc-presta').hidden = true; $('bloc-date').hidden = false; $('bloc-form').hidden = true;
  paiement(); recap(); etapes();
  chargerMois(2);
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
  if (s.jour && !s.jours[s.jour]) { s.jour = s.creneau = null; $('bloc-form').hidden = true; recap(); etapes(); }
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
  if (!Object.keys(s.jours).length) $('cal').insertAdjacentHTML('beforeend', '<p class="vide" style="grid-column:1/-1;">Aucun créneau libre ce mois-ci.</p>');
  creneaux();
}

function creneaux() {
  if (!s.jour) { $('titre-creneaux').textContent = Object.keys(s.jours).length ? 'Choisissez un jour' : ''; $('creneaux').innerHTML = ''; return; }
  $('titre-creneaux').textContent = `Créneaux le ${jourLong(s.jour)}`;
  $('creneaux').innerHTML = s.jours[s.jour].map((c) => `<button type="button" data-c="${c}" class="${c === s.creneau ? 'sel' : ''}" aria-pressed="${c === s.creneau}">${heure(c)}</button>`).join('');
}

function paiement() {
  const p = s.p, arrhes = p.arrhes_cents > 0;
  $('paiement').innerHTML = (arrhes ? `<label class="option"><input type="radio" name="mode" value="arrhes" checked><span class="t">Payer les arrhes<i></i></span><span class="m">${euros(p.arrhes_cents)}</span><small>Le reste (${euros(p.prix_cents - p.arrhes_cents)}) se règle le jour du rendez-vous.</small></label>` : '')
    + `<label class="option"><input type="radio" name="mode" value="total"${arrhes ? '' : ' checked'}><span class="t">Tout régler maintenant<i></i></span><span class="m">${euros(p.prix_cents)}</span><small>Rien à payer le jour J.</small></label>`;
  bouton();
}
function bouton() {
  const mode = document.querySelector('input[name=mode]:checked')?.value;
  if (s.p) $('payer').textContent = `Payer ${euros(mode === 'arrhes' ? s.p.arrhes_cents : s.p.prix_cents)} et réserver →`;
}

$('prec').onclick = () => { s.mois = ajoutMois(s.mois, -1); chargerMois(); };
$('suiv').onclick = () => { s.mois = ajoutMois(s.mois, 1); chargerMois(); };
$('cal').onclick = (e) => { const b = e.target.closest('[data-j]'); if (!b) return; s.jour = b.dataset.j; s.creneau = null; $('bloc-form').hidden = true; calendrier(); recap(); etapes(); };
$('creneaux').onclick = (e) => {
  const b = e.target.closest('[data-c]'); if (!b) return;
  const premier = !s.creneau;
  s.creneau = b.dataset.c; creneaux(); $('bloc-form').hidden = false; recap(); etapes();
  if (premier) $('bloc-form').scrollIntoView({ behavior: 'smooth', block: 'start' });
};
$('paiement').onchange = () => { bouton(); recap(); };

$('bloc-form').onsubmit = async (e) => {
  e.preventDefault();
  const f = $('bloc-form');
  $('tel').setCustomValidity(TEL.test($('tel').value.trim()) ? '' : 'Numéro français à 10 chiffres, par exemple 06 12 34 56 78.');
  if (!f.reportValidity()) return;
  const btn = $('payer'); btn.disabled = true; btn.textContent = 'Redirection vers le paiement…';
  alerte('');
  try {
    const r = await fetch(`${G.fonctions}/reserver`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        prestation_id: s.p.id, debut: s.creneau, mode: f.mode.value, cgv: $('cgv').checked,
        prenom: f.prenom.value, nom: f.nom.value, email: f.email.value, tel: f.tel.value, message: f.message.value,
      }),
    });
    const d = await r.json().catch(() => ({}));
    if (r.ok && d.url) { location.href = d.url; return; }
    if (r.status === 409) {
      alerte(esc(d.erreur), true);
      s.creneau = null; $('bloc-form').hidden = true; recap(); etapes(); chargerMois();
    } else alerte(`${esc(d.erreur ?? 'Une erreur est survenue.')} Si le problème continue, ${aide}.`, true);
  } catch {
    alerte(`Connexion impossible. Vérifiez votre réseau ou ${aide}.`, true);
  }
  btn.disabled = false; bouton();
};

// Démarrage : retour de paiement annulé, puis présélection ?p=
const q = new URLSearchParams(location.search);
const annule = q.get('annule');
if (annule && UUID.test(annule)) {
  await fetch(`${G.fonctions}/reserver`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ liberer: annule }) }).catch(() => {});
  alerte('Paiement annulé : votre créneau a été libéré. Vous pouvez en choisir un autre.');
}
recap(); etapes();
await chargerPrestations();
if (q.get('p')) choisir(q.get('p'));
