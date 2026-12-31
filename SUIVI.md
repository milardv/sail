# Suivi

En ligne : https://milardv.github.io/sail/, mis à jour à chaque push sur `main`.

## État au 30 décembre 2026
- Tuto à bord (15 étapes, proposé à la première partie, passable, entrée propre dans le menu), école (15 leçons), navigation libre, régate, 7 traversées, carnet de bord, réglages : jouables de bout en bout.
- Neuf bateaux au choix, d'Optimist à maxi-trimaran ; trois zones, Marseille, Névez avec la ria de l'Aven jusqu'à Pont-Aven, et la pleine mer.
- Croiseur du joueur détaillé dans `src/boat/fittings.ts` (accastillage, descente et intérieur, mouillage, gréement, marquages). Les adversaires gardent le modèle simple.
- Téléphone : barre au pouce gauche, écoutes à glisser, tiroir « Manœuvres », voiles confiées à l'équipage hors école, installation sur l'écran d'accueil.

## Bateaux
- `src/sim/ships.ts` : tout ce qui distingue un bateau (dimensions, voilure, carène, stabilité, meilleurs angles, caméras). `cur.ship` est le bateau de la partie, adversaires compris.
- `src/boat/plans.ts` : plan 3D des sept autres bateaux, monté avec les pièces de `chantier.ts` (pont, espars, haubans) et `voiles.ts` (toutes coupes) par `fleet.ts`. Le croiseur garde `model.ts`.
- `src/world/carene.ts` : forme de carène partagée avec la mer, la coque mouillée et les embruns.
- Dériveurs et catamaran : rappel, chavirage, pagaie à la place du moteur, pas de ris. Class40 et IMOCA : spi ou gennaker (touche Y). IMOCA : foils au-delà de 13 nœuds environ.
- École et tuto toujours sur le croiseur. Chronos et médailles des traversées par bateau (`id@bateau`), temps à battre selon `pace`.
- Tirant d'eau : la remontée de l'Aven et les départs dans la ria sont fermés aux bateaux de plus de 2,5 m (`deep`).
- Vitesses, virements et chavirage vérifiés par `tests/bateaux.test.ts`.

## Zones
- `src/zones.ts` : lieux, couleurs d'eau et de roche, mouillages. Données de l'Aven dans `public/data/aven`, chargées seulement quand on y va.
- `ZONE=aven raw/venv/bin/python tools/fetch.py` puis `ZONE=aven raw/venv/bin/python -u tools/build.py` (environ 1 min 30). Sans `ZONE` : Marseille.
- Ria toujours à pleine mer, sans marée ni courant. Fonds du chenal estimés, au moins 3 m sur la route tracée.

## Tuto
- `src/school/tuto.ts` : étapes en trois temps (explique, fais, bravo), caméra et repère sur la pièce concernée.

## Eau et coque
- `src/world/wake.ts` : vagues du bateau calculées sur la carte graphique avec la vraie dispersion, poussées par la carène réelle (gîte et tangage compris) ; écume et eau brassée en découlent.
- `src/sim/boat.ts` : la coque flotte par sept couples (`sampleHull` dans `waves.ts`), avec chocs d'étrave. Les freins dus à la mer sont calés pour garder les vitesses d'avant : 5,5 nœuds à 47° par 10 nœuds de vent. À remesurer avec `play.mjs mesure:thermique:47` et `lesson:virer` après toute retouche.
- `spray.ts` embruns, `wet.ts` coque mouillée, `foam.ts` texture d'écume, `ocean.ts` surface.

## Fluidité
- Le pas de calcul est calé sur l'image : pas de tremblement entre bateau et mer.
- Mer : seul l'éventail visible est dessiné. Ciel dessiné en dernier. Ombres et reflet une image sur deux, les ombres suivant le bateau entre-temps.
- Rivaux au-delà de 60 m : pièces fondues en une seule (`lumped`), voiles animées moins souvent.
- La définition ne baisse que si cela rend le jeu plus fluide (`pace` dans `game.ts`).
- Essayés sans gain : anisotropie réduite, sillage en 512 points. Lissage ×4 en qualité moyenne : plus de 1 ms pour peu d'effet.

## Organisation
- `src/sim` physique du bateau, vent, météo, pilote ; `src/world` mer, ciel, côte, balisage ; `src/boat` modèle 3D ; `src/school` leçons, conseils, glossaire, schémas ; `src/ui` menus, affichage, carte.
- `public/data` : données de la rade, produites par `tools/fetch.py` puis `tools/build.py` (sources dans `raw/`, hors dépôt).

## Outils (serveur `npm run dev` lancé, Chrome installé)
- `node tools/play.mjs lesson:virer race:thermique voyage:port` : joue une partie avec les vraies commandes, sans la dessiner. Aussi `tuto`, `voyage:aven` ; `BATEAU=laser` devant pour changer de bateau. Une modification du code recharge la page et coupe la partie en cours.
- `node tools/shots.mjs "nom|adresse|script|attente"` : captures à la suite dans `raw/shots`.
- `node tools/ui.mjs` : parcours souris et clavier, sur le build (port 5199, `npm run preview`).
- `W=390 H=844 node tools/mobile.mjs` : parcours au doigt, deux pouces compris, et contrôle des chevauchements.
- `node tools/detail.mjs cockpit winch poupe` : gros plans du bateau dans `raw/shots`.
- `node tools/perf.mjs free:sud:thermique` : temps par image.
- `node tools/compare.mjs 5210 5199 "race:thermique|1440|810|1"` : deux versions mesurées en alternance, la mesure la plus fiable.
- `node tools/passes.mjs`, `profil.mjs`, `cpu.mjs`, `hoquets.mjs`, `acoups.mjs` : coût par passe, par objet, processeur, images longues, cadence.
- `node tools/eau.mjs mistral joue ras`, `embrun.mjs`, `sillage.mjs` : vues de l'eau contre la coque, gerbes, relief du sillage.

## Mini-carte, lieux et direction artistique
- Mini-carte en navigation (`src/ui/mini.ts`) : fonds, balises, route, but, trace ; hachures rouges là où le bateau touche ; masquée pendant le tuto ; réglage « Mini-carte en navigation ».
- Navigation libre : le lieu choisi est situé sur sa carte (`src/ui/lieux.ts`, images produites par `tools/cartes.py`).
- Direction retenue parmi cinq (`raw/da/`, hors dépôt) : cinéma, contemplatif.
- Chargement : GitHub Pages sert déjà depuis un nœud à Marseille. Gain possible sans perte sur les reliefs : 6,5 à 5,4 Mo et 4,0 à 2,8 Mo.

## Rendu cinéma
- Lumière : ombres des falaises et part de ciel calculées depuis le relief (`src/world/relief.ts`), qui éclairent côte, ville, arbres, eau et bateau ; ombres du bateau adoucies.
- Matières : roche et sol en cartes de normales, hauteur et creux calculées au chargement (`roche.ts`) ; teck, voiles et cordages en normales et rugosité, grain de bois, métal, toile et gelcoat dans le shader (`src/boat/matieres.ts`) ; voiles traversées par le soleil (`through`), crêtes translucides.
- Reflet plan : côte, maisons et arbres en plus du bateau (`mirrorPass`, uniforme `uMir`).
- Image finale (`post.ts`) : occlusion ambiante et rayons de soleil en demi-définition, brume rasante, flou de mouvement par reprojection (bateau exclu, coupé sur téléphone), étalonnage, grain.
- Format large 2,39 sur grand écran (`frameBand`, classe `large`, réglage « Format cinéma ») ; instruments effacés après 7 s sans geste en navigation libre et en traversée (classe `calme`).
- « Contempler » (touche L, menu d'accueil) : sept plans lents (`src/world/plans.ts`), équipage à la manœuvre ; toute commande rend la barre, et la terre devant aussi.
- Coût : 1 à 1,7 ms de plus par image à format large actif, 0,9 ms en réglage téléphone.

## Côte bretonne, bateaux et faune
- Maisons de l'Aven (`src/world/maisons.ts`) : bâties sur les emprises de la BD TOPO, longères, chaumières, lucarnes, murets, pierres debout, cabines de Port Manec'h. Marseille garde `buildCity`.
- Rivage : `estran.ts` (granit étagé par la marée), `rochers.ts` (blocs posés autour du bateau), `woods.ts` (chênes, pins, ajoncs, bruyères, hortensias), sol peint par `SOLS` dans `coast.ts`.
- `bruit.ts` : bruits lus dans une texture ; à placer après `HASH` dans un shader.
- Mouillages (`flottille.ts`, `moored.ts`) : voilier, misainier, caseyeur, vedette, plate ; détaillés à moins de 120 m, simplifiés au-delà.
- Coques (`PATINE` dans `src/boat/model.ts`) : sel, coulures, bordés en relief, vernis. Voiles : plis plus marqués.
- Faune (`betes.ts` les formes, `faune.ts` la vie) : Aven, goélands, cormorans, huîtriers, aigrettes, hérons, fous de Bassan, dauphins communs ; Marseille, gabians, cormorans, puffins, grands dauphins. Les oiseaux posés s'envolent à l'approche ; nom de l'espèce à la première rencontre, en navigation libre seulement. `game.faune.appelle()` fait venir les dauphins.
- Coût : environ 1,3 ms de plus par image à Port Manec'h et Kerdruc. `node tools/postes.mjs 5198 "free:kerdruc:brise|1440|810|1" "maisons=game.city.group"` mesure un groupe.

## Mise en scène, pleine mer et maxi-trimaran
- Plan d'ouverture et titre au départ (`Game.ouvrir`, `.carton`), accueil et menus au même style ; en développement, ajouter `&film` à l'adresse pour les voir.
- Vue « tour » (touche V) : la caméra tourne lentement autour du bateau, plus haut dans la houle. Exposition réduite à contre-jour.
- Zone `large` (`src/zones.ts`) : aucun fichier de relief, fond à 3 000 m (`Terrain.deep`). Six météos dans `WEATHERS_LARGE`, creux de 3 à 18 m. Houle : cascade `OCEAN` dans `src/sim/waves.ts`.
- Tempête de nord-ouest (`tempete`), façon mer du Nord : vagues raides et serrées. `chop` pince les crêtes au large (bateau, shader et `sampleHull` lisent la même valeur) ; poudrin arraché aux crêtes dans `src/world/poudrin.ts` ; plafond sombre par `lourd` dans le ciel. Les dériveurs y chavirent.
- Effet de vitesse (`Game.filer`) : à l'accélération, focale plus large, caméra distancée puis qui rattrape, bords filés (`elan` dans `post.ts`, absent au réglage téléphone). Plus doux au doigt, réglage « Effet de vitesse ».
- Traversée `surf` « Surfer la grande houle ».
- Trimaran : `tri` dans `Hull` relève les flotteurs (coque, eau contre la coque, embruns). Environ 15 nœuds au près, 29 au travers par 12 nœuds de vent.
- Reste à voir : goélette difficile à tenir au portant dans le coup de vent.

## Adresses d'essai
`?dev&go=lesson:virer`, `?dev&go=free:calanques:mistral&h=19`, `?dev&go=race:thermique`, `?dev&go=voyage:planier`, `?dev&go=tuto`, `?dev&go=free:kerdruc:brise&bateau=cotre`
Bateaux : optimist, laser, hobie, sloop, cotre, class40, imoca, goelette, trimaran.

## Limites connues
- Jamais essayé sur un vrai téléphone ni avec une vraie manette : seulement dans un téléphone émulé.
- Son vérifié par mesure, pas à l'oreille.
- Avant le rendu cinéma, sur une puce Intel Iris Xe, calcul d'une image : 7,2 ms en navigation libre et 9,8 ms en régate en 1440×810, 13,1 ms en régate en 1920×1080. Mesuré dans un Chrome sans fenêtre, dont la cadence affichée (une trentaine d'images/s) ne reflète pas celle d'un vrai écran.
- En 1280×720 : 6,2 à 7,8 ms selon le bateau en navigation libre, 9,8 ms dans la ria, 9,3 ms en régate, 11 ms à cinq goélettes.
- Régates de goélettes : contacts encore fréquents au départ et à la bouée.
- Notre-Dame de la Garde n'a pas de modèle propre.
