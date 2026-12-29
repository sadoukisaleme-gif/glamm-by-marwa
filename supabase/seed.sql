-- Durées et arrhes PROVISOIRES : à valider par Marwa avant la mise en ligne
insert into prestations (categorie, nom, description, prix_cents, duree_min, arrhes_cents, reservable, ordre) values
('Mariée', 'Essai maquillage mariée', null, 10000, 120, 3000, true, 10),
('Mariée', 'Maquillage mariée', null, 12500, 120, 5000, true, 20),
('Mariée', 'Pack mariée · Accompagnement prestige', null, 30000, 180, 10000, true, 30),
('Maquillage invitée', 'Maquillage invitée', null, 6000, 60, 2000, true, 40),
('Beauté du regard', 'Brow lift', null, 4000, 90, 1500, true, 50),
('Beauté du regard', 'Lash lifting', 'Rehaussement de cils. Réservation par téléphone uniquement : 06 12 98 44 56', 4000, 30, 0, false, 60),
('Cours', 'Cours d''auto-maquillage en individuel', null, 15000, 240, 5000, true, 70),
('Cours', 'Cours d''auto-maquillage entre copines', 'Pour 2 personnes', 25000, 240, 8000, true, 80);
insert into horaires (jour_semaine, debut, fin) values
(2, '09:00', '12:00'), (2, '14:00', '19:00'), (3, '09:00', '12:00'), (3, '14:00', '19:00'),
(4, '14:00', '19:00'), (5, '09:00', '19:00'), (6, '08:00', '18:00');
insert into reglages (id) values (1);
insert into admins (email) values ('admin@local.test');
