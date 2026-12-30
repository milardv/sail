# Grand Largue

Simulateur et école de voile dans le navigateur, dans la rade de Marseille et sur la côte de Névez, jusqu'à Pont-Aven par la ria de l'Aven, et en pleine mer dans la grande houle de l'Atlantique. Neuf bateaux, de l'Optimist au maxi-trimaran de 32 m, le relief réel, un tuto à bord, quinze leçons, de la navigation libre, des régates et des traversées.

Jouer en ligne : https://milardv.github.io/sail/

## Lancer

```bash
npm install
npm run dev
```

Puis ouvrir http://localhost:5198.

Sur téléphone, relié au même Wi-Fi que l'ordinateur :

```bash
npm run telephone
```

Ouvrir sur le téléphone l'adresse « Network » affichée. Le jeu se joue debout ou couché.

## Coach de navigation

Le coach accompagne les conseils en mer, les leçons et le tuto. Le haut-parleur relit la consigne. Réglages permet de choisir Marin, Navigateur ou Coupée. Les répliques de Marin sont générées à l’avance avec [Piper](https://github.com/OHF-Voice/piper1-gpl) et [Tom, fr_FR](https://huggingface.co/rhasspy/piper-voices/blob/main/fr/fr_FR/tom/medium/MODEL_CARD). La synthèse française du navigateur prend le relais pour les messages dynamiques ou en cas de fichier absent.

Pour régénérer les voix, placer le modèle Tom et son fichier de configuration dans `raw/voix/`, puis exécuter `python tools/voix.py` avec piper-tts 1.9, Node 24 et FFmpeg. Le modèle reste hors du jeu. Seul le fichier audio de la consigne courante est chargé.

Pour la voix du navigateur sous Linux, si Chrome indique « Voix indisponible », avec le serveur local lancé, exécuter `npm run voix` dans un second terminal. La commande ouvre Chrome avec Speech Dispatcher et un profil de jeu séparé. Il faut une voix française installée.

## Commandes

| Action | Clavier | Téléphone |
|---|---|---|
| Barrer | ← → | pouce gauche, n'importe où en bas à gauche |
| Grand-voile : choquer, border | ↑ ↓ ou molette | glisser l'écoute à droite, vers le haut ou le bas |
| Confier la grand-voile à l'équipage | H | bouton « Équipage » |
| Prendre, larguer un ris | R, T | « Manœuvres » |
| Rouler, dérouler le génois | F, G | « Manœuvres » |
| Envoyer, affaler le spi (Class40, IMOCA) | Y | « Manœuvres » |
| Vue, carte, pause | V, M, Échap | boutons en haut à droite |
| Contempler | L | Manœuvres, Contempler |
| Regarder autour | souris | glisser un doigt sur le ciel |

Une manette standard est aussi prise en charge. La liste complète est dans Réglages.

## Vérifier

```bash
npm test
npm run build
```

Les outils de contrôle en jeu sont décrits dans [SUIVI.md](SUIVI.md).

## Données

Relief, photographies aériennes et bâtiments : IGN, Licence Ouverte 2.0. Balisage : © contributeurs OpenStreetMap, ODbL. Fonds marins : EMODnet Bathymetry. Météo en direct : Open-Meteo, CC BY 4.0.

Ne pas utiliser pour naviguer.
