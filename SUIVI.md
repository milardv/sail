# Suivi

En ligne : https://milardv.github.io/sail/, mis à jour à chaque push sur `main`.

## État au 29 décembre 2026
- École (15 leçons), navigation libre, régate, 4 traversées, carnet de bord, réglages : jouables de bout en bout.
- Bateau du joueur détaillé dans `src/boat/fittings.ts` (accastillage, descente et intérieur, mouillage, gréement, marquages). Les adversaires gardent le modèle simple.
- Téléphone : barre au pouce gauche, écoutes à glisser, tiroir « Manœuvres », voiles confiées à l'équipage hors école, installation sur l'écran d'accueil.

## Organisation
- `src/sim` physique du bateau, vent, météo, pilote ; `src/world` mer, ciel, côte, balisage ; `src/boat` modèle 3D ; `src/school` leçons, conseils, glossaire, schémas ; `src/ui` menus, affichage, carte.
- `public/data` : données de la rade, produites par `tools/fetch.py` puis `tools/build.py` (sources dans `raw/`, hors dépôt).

## Outils (serveur `npm run dev` lancé, Chrome installé)
- `node tools/play.mjs lesson:virer race:thermique voyage:port` : joue une partie avec les vraies commandes, sans la dessiner.
- `node tools/ui.mjs` : parcours souris et clavier, sur le build (port 5199, `npm run preview`).
- `W=390 H=844 node tools/mobile.mjs` : parcours au doigt, deux pouces compris, et contrôle des chevauchements.
- `node tools/detail.mjs cockpit winch poupe` : gros plans du bateau dans `raw/shots`.
- `node tools/perf.mjs free:sud:thermique` : temps par image.

## Adresses d'essai
`?dev&go=lesson:virer`, `?dev&go=free:calanques:mistral&h=19`, `?dev&go=race:thermique`, `?dev&go=voyage:planier`

## Limites connues
- Jamais essayé sur un vrai téléphone ni avec une vraie manette : seulement dans un téléphone émulé.
- Son vérifié par mesure, pas à l'oreille.
- Environ 45 images/s en 1440×810 sur une puce Intel Iris Xe, une trentaine en régate ; la définition baisse seule si la machine peine.
- Notre-Dame de la Garde n'a pas de modèle propre.
