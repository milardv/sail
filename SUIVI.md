# Suivi

En ligne : https://milardv.github.io/sail/, mis à jour à chaque push sur `main`.

## État au 30 décembre 2026
- École (15 leçons), navigation libre, régate, 4 traversées, carnet de bord, réglages : jouables de bout en bout.
- Bateau du joueur détaillé dans `src/boat/fittings.ts` (accastillage, descente et intérieur, mouillage, gréement, marquages). Les adversaires gardent le modèle simple.
- Téléphone : barre au pouce gauche, écoutes à glisser, tiroir « Manœuvres », voiles confiées à l'équipage hors école, installation sur l'écran d'accueil.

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
- `node tools/play.mjs lesson:virer race:thermique voyage:port` : joue une partie avec les vraies commandes, sans la dessiner.
- `node tools/ui.mjs` : parcours souris et clavier, sur le build (port 5199, `npm run preview`).
- `W=390 H=844 node tools/mobile.mjs` : parcours au doigt, deux pouces compris, et contrôle des chevauchements.
- `node tools/detail.mjs cockpit winch poupe` : gros plans du bateau dans `raw/shots`.
- `node tools/perf.mjs free:sud:thermique` : temps par image.
- `node tools/compare.mjs 5210 5199 "race:thermique|1440|810|1"` : deux versions mesurées en alternance, la mesure la plus fiable.
- `node tools/passes.mjs`, `profil.mjs`, `cpu.mjs`, `hoquets.mjs`, `acoups.mjs` : coût par passe, par objet, processeur, images longues, cadence.
- `node tools/eau.mjs mistral joue ras`, `embrun.mjs`, `sillage.mjs` : vues de l'eau contre la coque, gerbes, relief du sillage.

## Adresses d'essai
`?dev&go=lesson:virer`, `?dev&go=free:calanques:mistral&h=19`, `?dev&go=race:thermique`, `?dev&go=voyage:planier`

## Limites connues
- Jamais essayé sur un vrai téléphone ni avec une vraie manette : seulement dans un téléphone émulé.
- Son vérifié par mesure, pas à l'oreille.
- Sur une puce Intel Iris Xe, calcul d'une image : 7,2 ms en navigation libre et 9,8 ms en régate en 1440×810, 13,1 ms en régate en 1920×1080. Mesuré dans un Chrome sans fenêtre, dont la cadence affichée (une trentaine d'images/s) ne reflète pas celle d'un vrai écran.
- Notre-Dame de la Garde n'a pas de modèle propre.
