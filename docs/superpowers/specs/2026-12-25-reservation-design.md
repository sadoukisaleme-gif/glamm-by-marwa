# Réservation en ligne avec paiement — Glamm by Marwa

Date : 25/12/2026. Statut : conception validée par Saléme (parties 1, 2, 3), en attente de relecture du document.
Maquettes : `~/Developer/CLAUDE/_archive/previews/glamm-reservation-maquette.html` et `glamm-admin-maquette.html`.

## Objectif

Remplacer Planity par un système de réservation intégré à glammbymarwa.fr, sur le modèle de honeydoll.hair : la cliente choisit une prestation, un créneau, paie en ligne (arrhes ou total) et reçoit une confirmation. Marwa gère ses disponibilités et ses rendez-vous dans un admin mobile. Coût fixe : 0 € par mois (commission Stripe uniquement).

## Décisions

| Sujet | Décision |
|---|---|
| Planity | Remplacé. Liens déjà retirés du site (PR #14) ; Marwa ferme elle-même sa réservation Planity. |
| Disponibilités | Admin web : horaires hebdomadaires + jours bloqués. |
| Paiement | Stripe Checkout, compte de Marwa. La cliente choisit : arrhes (montant fixe par prestation) ou total. |
| Annulation | Aucun remboursement automatique. L'admin libère le créneau ; Marwa rembourse si elle le décide, depuis Stripe. |
| Vocabulaire | « Arrhes » (somme perdue en cas d'annulation), jamais « acompte » au sens juridique. |
| Messages | E-mails (Resend) : confirmation cliente, notification Marwa, rappel J-1 cliente. Pas de SMS. |
| Domicile | Non réservable en ligne : lien WhatsApp. Seul le salon (206 rue Henri Moissant, 30000 Nîmes) se réserve. |
| Pile | GitHub Pages (front) + Supabase gratuit, région UE (base, auth, fonctions) + Stripe + Resend. |

## Parcours cliente (`/reserver/`)

1. **Prestation** : présélectionnée via `/reserver/?p=<id>` depuis une ligne de tarif, sinon liste. Récapitulatif (durée, prix, arrhes, reste sur place) fixe à gauche sur ordinateur, en haut sur mobile.
2. **Date et heure** : calendrier mensuel, seuls les jours avec au moins un créneau sont cliquables. Créneaux toutes les 30 min (réglage `pas_min`), calculés à partir des horaires, des jours bloqués, des réservations actives, de la durée de la prestation et de la pause entre rendez-vous. Fenêtre : de maintenant + `delai_min_h` (24 h) à maintenant + `horizon_mois` (12 mois). Fuseau : Europe/Paris.
3. **Coordonnées et paiement** : prénom, nom, e-mail, téléphone (obligatoires), message (facultatif) ; choix arrhes ou total ; case « J'accepte les conditions de réservation » (lien vers `/conditions/`) ; bouton « Payer X € et réserver » vers Stripe Checkout (carte, Apple Pay, Google Pay).
4. **Retour** : `/reserver/merci/` (« C'est réservé ») ou retour au formulaire si paiement abandonné.

Entrées : bouton « Réserver » sur chaque ligne de tarif réservable ; les boutons « Réserver » du site (menu, accueil, Qui suis-je, barre mobile) mènent à `/reserver/`. Le lash lift (non réservable en ligne) garde « Réservation par téléphone ». Lien WhatsApp « domicile » dans le récapitulatif.

Hors périmètre (volontaire) : compte cliente, fidélité, parrainage, codes promo, majorations soir/nuit, boutique, newsletter.

## Admin (`/admin/`)

Connexion par lien magique envoyé par e-mail (Supabase Auth). Accès limité aux adresses de la table `admins` (Marwa ; Saléme en dépannage). Interface mobile d'abord, 4 onglets :

1. **Rendez-vous** : à venir / passés / annulés, groupés par jour. Carte : horaire, prestation, cliente, téléphone cliquable, payé (arrhes / total / ajouté à la main), reste à encaisser. Actions : « Annuler » (statut `annulee`, rappel de rembourser via Stripe avec lien vers le paiement) et « + Ajouter un RDV » (rendez-vous manuel : téléphone, WhatsApp, domicile, lash lift ; bloque le créneau, sans paiement).
2. **Disponibilités** : par jour de semaine, fermé ou une à deux plages horaires ; jours bloqués (une date ou une période, avec motif). Pour bloquer seulement une partie de journée, Marwa ajoute un RDV manuel.
3. **Prestations** : catégorie, nom, description, prix, durée, arrhes, interrupteur « réservable en ligne », ordre. Source unique des tarifs du site.
4. **Réglages** : `delai_min_h` (24), `horizon_mois` (12), `pas_min` (30), `pause_min` (0), `email_notif`.

## Données (Postgres / Supabase)

- `prestations` : id, categorie (Mariée, Maquillage invitée, Beauté du regard, Cours), nom, description, prix_cents, duree_min, arrhes_cents, reservable, ordre, actif.
- `horaires` : jour_semaine (1 = lundi … 7 = dimanche), debut, fin (time). Plusieurs lignes par jour possibles.
- `jours_bloques` : id, debut (date), fin (date, incluse), motif.
- `reglages` : ligne unique (id = 1) avec les valeurs ci-dessus.
- `admins` : email.
- `reservations` : id (uuid), prestation_id, debut, fin (timestamptz, `fin` inclut la pause), statut (`en_attente`, `confirmee`, `annulee`, `expiree`, `conflit`), source (`en_ligne`, `manuel`), mode_paiement (`arrhes`, `total`, null si manuel), prix_cents et montant_paye_cents (copiés au moment de la réservation), prenom, nom, email, tel, message, stripe_session_id, stripe_payment_intent, expire_at, rappel_envoye, created_at.

**Anti-doublon** : contrainte d'exclusion `EXCLUDE USING gist (tstzrange(debut, fin) WITH &&) WHERE (statut IN ('en_attente','confirmee'))` (extension `btree_gist`). Avant chaque nouvelle réservation, les `en_attente` dont `expire_at` est passé sont passées en `expiree` dans la même transaction.

**Accès (RLS)** : lecture publique de `prestations` (actives) uniquement. Créneaux exposés seulement par la fonction `creneaux` (début et fin, aucune donnée personnelle). Toutes les tables en lecture et écriture pour un utilisateur connecté dont l'e-mail figure dans `admins`. Aucune écriture publique directe : les réservations en ligne passent par la fonction `reserver`.

## Fonctions serveur (Supabase Edge Functions, Deno)

- `creneaux` (GET `?prestation=&mois=AAAA-MM`) : jours disponibles et créneaux du mois.
- `reserver` (POST) : valide les champs, recalcule le montant depuis la base (jamais depuis le navigateur), expire les attentes périmées, insère la réservation `en_attente` avec `expire_at` = maintenant + 30 min (minimum Stripe pour l'expiration d'une session Checkout), crée la session Checkout (même expiration, e-mail pré-rempli, métadonnée `reservation_id`) et renvoie son URL. Créneau pris entre-temps : erreur 409 « Ce créneau vient d'être réservé », la cliente choisit un autre horaire.
- `stripe-webhook` : vérifie la signature. `checkout.session.completed` : passe en `confirmee`, enregistre le paiement, envoie les e-mails. Si la réservation avait expiré et que le créneau a été repris (violation de la contrainte), statut `conflit` et e-mail à Marwa pour qu'elle traite (pas de remboursement automatique). `checkout.session.expired` : passe en `expiree`. Traitement idempotent (Stripe peut renvoyer un événement plusieurs fois).
- `rappels` : planifiée chaque jour à 18 h (pg_cron) ; e-mail aux clientes des rendez-vous `confirmee` du lendemain, puis `rappel_envoye = true`.

Secrets (Supabase) : clé secrète Stripe, secret de webhook, clé Resend. Rien de secret dans le front (seule la clé publique Supabase y figure).

## E-mails (Resend, expéditeur `reservation@glammbymarwa.fr`, réponse à Marwa)

- Confirmation cliente : prestation, date, heure, adresse du salon, payé, reste sur place, règle des arrhes, fichier agenda (.ics).
- Nouvelle réservation pour Marwa : mêmes infos + coordonnées de la cliente + .ics.
- Rappel J-1 cliente.
- Conflit pour Marwa.

Prérequis : enregistrements DNS SPF/DKIM de Resend sur glammbymarwa.fr (Hostinger, compte de Marwa).

## Site existant

- Tarifs : lus depuis `prestations` (catégories dans l'ordre Mariée, Maquillage invitée, Beauté du regard, Cours). Si Supabase ne répond pas, affichage du tableau statique actuel (`TABS`) en secours.
- Boutons « Réserver » : WhatsApp provisoire (PR #14) remplacé par `/reserver/` (avec `?p=` depuis une ligne de tarif).
- Bibliothèques servies depuis `vendor/` comme React (pas de CDN), dont supabase-js pour l'admin.
- Pages légales statiques : `/mentions-legales/`, `/conditions/` (conditions de réservation, arrhes), `/confidentialite/` ; liens du pied de page mis à jour.

## Erreurs et cas limites

- Paiement abandonné : la session expire, la réservation passe en `expiree`, le créneau se libère.
- Webhook en échec : Stripe réessaie pendant 3 jours ; le créneau reste tenu tant que la réservation est `en_attente`.
- Supabase en veille (offre gratuite, 7 jours sans activité) : GitHub Actions appelle `creneaux` chaque jour.
- Supabase indisponible : la page de réservation affiche « Réservation momentanément indisponible » + bouton WhatsApp ; les tarifs utilisent le secours statique.
- Saisie invalide (e-mail, téléphone) : contrôlée dans le navigateur et revérifiée par `reserver`.

## Tests

- Calcul des créneaux : tests unitaires Deno (horaires à deux plages, jour bloqué, réservation existante, pause, délai minimum, horizon, changement d'heure été/hiver).
- Contrainte anti-doublon : deux insertions chevauchantes, la seconde échoue.
- Parcours complet en mode test Stripe (carte 4242…) : réservation, webhook, e-mails, affichage dans l'admin, annulation.
- Passage en réel seulement après validation de Saléme.

## À fournir par Marwa (bloquant pour la mise en ligne, pas pour le développement)

- Compte Stripe à son nom (SIRET, IBAN, pièce d'identité).
- E-mail de connexion à l'admin et e-mail de notification.
- Infos légales : nom ou raison sociale, SIRET, statut, e-mail de contact, hébergeur.
- Durées et arrhes réelles par prestation (provisoires : mariée 2 h, essai 2 h, pack prestige 3 h, invitée 1 h, brow lift 1 h 30, lash lift 30 min, cours 4 h ; modifiables dans l'admin).
