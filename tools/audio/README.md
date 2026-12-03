# Sons de MathPrime

Source unique des bruitages Web et Android. Tout est synthétisé ici par du code numpy, sans échantillon ni son tiers : les droits appartiennent au projet.

| Fichier | Rôle |
|---|---|
| `synth.py` | Bibliothèque de synthèse (instruments, réverbération, mixage, export WAV). |
| `crayon.py` | Pack Crayon : `validated()` contient les six sons choisis le 2 décembre 2026, `proposals()` les sons complémentaires R4.6.2. |
| `tracks.py` | Musiques n° 1 en versions longues (jeu lo-fi 69 s, Rogue chiptune 58 s). Proposition, non intégrée au jeu. |
| `build.py` | Exporte les mêmes WAV mono 32 kHz 16 bits vers `apps/web/public/sfx/` et `apps/mobile/assets/sfx/`. |

```sh
python3 tools/audio/build.py                 # bruitages des deux plateformes (npm run sfx)
python3 tools/audio/build.py --music out/    # en plus, les musiques longues en MP3 dans out/
```

Prérequis : Python 3 avec numpy, et ffmpeg. Le rendu est déterministe : la graine du bruit est fixée à 7 avant les six sons validés, qui restent identiques à ceux de la page d'écoute. La sonie est ramenée sous −16 LUFS intégrés, sans jamais amplifier.

Les musiques du jeu (`music.wav`, `music-rogue.wav`) ne sont pas produites ici : elles viennent toujours de `tools/gen-music.cjs`.

Les explorations précédentes (trois musiques par contexte, huit packs de bruitages) sont archivées dans les fichiers du projet, dossier `mathprime-audio/` (MP3 et scripts `music.py`, `music_long.py`, `sfx.py`, `sfx2.py`).
