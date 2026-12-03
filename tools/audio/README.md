# Sons de MathPrime

Source unique des bruitages Web et Android. Tout est synthétisé ici par du code numpy, sans échantillon ni son tiers : les droits appartiennent au projet.

| Fichier | Rôle |
|---|---|
| `synth.py` | Bibliothèque de synthèse (instruments, réverbération, mixage, export WAV). |
| `crayon.py` | Pack Crayon : `validated()` contient les six sons choisis le 2 décembre 2026, `proposals()` les sons complémentaires R4.6.2. |
| `tracks.py` | Musiques de fond validées le 3 décembre 2026 : jeu n° 1 « Cahier lo-fi », version longue (69 s), et Rogue n° 1 « Chiptune », version longue (58 s). |
| `build.py` | Exporte les bruitages (WAV mono 32 kHz 16 bits, dossiers `sfx/`) et les musiques (`music.mp3`, `music-rogue.mp3`, MP3 stéréo 160 kb/s) vers `apps/web/public/` et `apps/mobile/assets/`. |

```sh
python3 tools/audio/build.py              # bruitages des deux plateformes (npm run sfx)
python3 tools/audio/build.py music        # musiques de fond (npm run music)
python3 tools/audio/build.py sfx music    # tout (npm run assets)
```

Prérequis : Python 3 avec numpy, et ffmpeg. Le rendu est déterministe : la graine du bruit est fixée à 7 avant les six sons validés et avant les musiques, qui restent identiques à la page d'écoute. La sonie est ramenée sous −16 LUFS intégrés, sans jamais amplifier.

Chaque musique est une boucle exacte (24 mesures à 84 bpm, 32 mesures à 132 bpm) : la réverbération de la fin est repliée sur le début. L'en-tête LAME du MP3 donne le nombre exact d'échantillons, ce qui permet aux décodeurs d'enlever le remplissage et de boucler sans trou. Les anciennes boucles provisoires de 12 s (`tools/gen-music.cjs`) restent dans l'historique git.

Les explorations précédentes (trois musiques par contexte, huit packs de bruitages) sont archivées dans les fichiers du projet, dossier `mathprime-audio/` (MP3 et scripts `music.py`, `music_long.py`, `sfx.py`, `sfx2.py`).
