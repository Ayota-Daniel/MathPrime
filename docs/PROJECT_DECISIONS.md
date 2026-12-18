# MathPrime — Registre des décisions

Mise à jour du 3 décembre 2026 pour R4.7A (moteur mathématique, non branché en production). Ce registre complète les documents des anciens jalons sans les réécrire. Il distingue les décisions du projet, l’état implémenté et les propositions de production.

## Décisions en vigueur depuis R4.6

| Sujet | Décision validée | État livré |
|---|---|---|
| Direction artistique | Cahier de Claude sur tout le jeu, palettes personnalisables, typographie Recursive, quadrillage et disposition du puzzle. | Les PR #19 et #20 constituent la référence actuelle. Les choix DA-01, DA-02 et DA-04 ci-dessous décrivent les jalons antérieurs. |
| Branche principale | `main` reste la branche par défaut. Le propriétaire valide la fusion. | Les deux ascendances sont réunies dans la PR R4.6. |
| Rogue public | Nouvelle graine aléatoire interne à chaque création, même graine à la reprise. Outils de reproduction réservés au développement. | Génération cryptographique sur chaque plateforme et stockage Rogue distinct pour les nouvelles runs de développement. |
| Historique | 50 résumés locaux, identifiant indépendant de la graine. La victoire obtenue après 16 réussites est définitive. | Accueil après lecture du stockage et statut victoire préservé au remplacement en survie. |
| Classic | Toute résolution à 1, 2 ou 3 étoiles ouvre le niveau suivant. La meilleure performance de chaque niveau est conservée. | Ouverture immédiate, rattrapage à la lecture des anciennes étoiles, compteur de niveaux parfaits distincts. |
| Maîtrise Classic | Introduire à terme des paliers qui encouragent la maîtrise globale. | Les valeurs, les niveaux concernés et la combinaison des critères attendent une décision du propriétaire. Proposition dans le [rapport R4.6](R4.6-functional-reconciliation.md). |

### Orientations futures validées, à explorer

- Étendre progressivement les douze cartes vers environ trente. Simuler, vérifier les compatibilités puis faire jouer chaque petit lot.
- Laisser les choix produire des identités hybrides. Pistes envisagées : Perfectionniste, Téméraire, Stratège, Survivant, Sprinter, Minimaliste, Combo Master, Alchimiste, Spécialiste, Caméléon, Berserker et Architecte.
- Explorer élites, événements, choix de parcours, récompenses variables, synergies et améliorations.
- En survie, explorer cycles, boss, malus combinés, cartes dédiées et tension sur les ressources. Toute extension du solveur exige des mesures de performance et une garantie de solvabilité.
- Enrichir les statistiques locales avec meilleur score, progression, optimalité, historique détaillé, builds, cartes, temps et causes d’échec. Garder la graine invisible en public.
- Produire ultérieurement le modèle et les animations de la mascotte, les compositions originales, la musique adaptative, les effets sonores et le polish final. L’identité exacte de la mascotte reste à confirmer.

## Retours du playtest R4.6.1

| Statut | Décision ou constat |
|---|---|
| Validé et livré | Une touche opérateur remplace l’opérateur final, Effacer en fin enlève un élément et la sélection interne suit les cases éditables. Une expression incomplète reste éditable. |
| Observé sur téléphone | Le propriétaire a trouvé les indices peu généreux, l’acte III trop facile et le début de survie intéressant. Des offres numériquement distinctes peuvent donner le même type de choix. |
| Direction validée pour R4.7 | Acte I stimulant et accessible. Acte II proche de l’acte III actuel, acte III proche ou légèrement en deçà du début de survie actuel. Survie plus difficile, avec progression et malus complexes à éprouver. |
| Direction validée pour R4.8 | Environ trente cartes par lots, avec davantage d’actions qui changent le déroulement du tour ou de la run. Les identités émergent des choix. |
| Propositions à valider | Comparer recharge d’indice après boss et réserve élargie, puis tester une aide progressive fondée sur le témoin. Comparer les paliers Classic de score, de maîtrise et combinés. Les seuils restent illustratifs. |

[Résultats, simulations et pistes R4.7 et R4.8](R4.6.1-playtest-feedback.md)

## Son et identité R4.6.2

| Statut | Décision ou constat |
|---|---|
| Validé et livré | Bruitages « Crayon » (choix du propriétaire, 2 décembre 2026) pour select, success, fail, tick, timeup et record. Les six sons sont repris à l’identique de la page d’écoute et partagés par le Web et Android. Ils remplacent les sons provisoires d’AU-01. |
| Proposition branchée, à valider à l’écoute | Onze sons Crayon complémentaires : chiffre, opérateur, effacer, réussite 1 et 3 étoiles, indice, carte, amélioration, boss (aussi à l’entrée en survie), victoire officielle et défaite. Ils ne changent aucune règle et peuvent être retirés un par un. |
| Validé le 3 décembre, livré en R4.6.3 | Musiques de fond : jeu n° 1 « Cahier lo-fi », version longue (69 s), et Rogue n° 1 « Chiptune », version longue (58 s), sur Web et Android. Elles remplacent les boucles provisoires de 12 s d’AU-01. Musique adaptative toujours à la feuille de route (AU-02). [Rapport R4.6.3](R4.6.3-background-music.md) |
| Validé et livré | Logo officiel généré par Codex, archivé dans `branding/official/` et décliné sans retouche en favicon, icônes Web, icône et icône adaptative Android, écran de démarrage et logo de l’accueil. L’identifiant de l’application ne change pas. |

[Rapport R4.6.2](R4.6.2-sound-brand-integration.md) · [Page d’écoute](https://claude.ai/artifact/J2rUsRZxowQRvJDEozha5D)

## Moteur mathématique R4.7A

| Statut | Décision ou constat |
|---|---|
| Livré, non branché | Moteur partagé `packages/engine/src/math/` : contraintes typées (occurrences de chiffres et d’opérateurs, comparaisons, premier et dernier éléments, adjacence, alternance, cycle), automate exact, recherche incrémentale avec minimalité prouvée et comptage exact des optimums, profil de difficulté, génération expérimentale avec diagnostics. Chiffres 3, 5, 7, opérateurs +, −, ×, priorité standard, sans parenthèses. |
| Protégé | Le Rogue de production reste sur `solveRules` et les contrats `rogue-v1-r3.2.2-1` / `rogue-v1-r4.2-1` (6 opérandes, magnitude 500, cibles ≤ 150, 350 000 états). Les 1 800 simulations R4.2 redonnent les six empreintes. |
| Constat | Sans contrainte, aucune cible de 1 à 150 n’exige plus de 6 chiffres : élever la borne seule ne durcit rien. La survie exige un optimum égal à la borne, d’où des pools de 2 cibles. Les longueurs 7 et 8 viennent des contraintes ou de cibles plus grandes. |
| Garanties | Un résultat interrompu (budget, annulation) ne prouve que l’absence de solution jusqu’à la profondeur explorée. La minimalité est relative au domaine annoncé, magnitude incluse. Aucune contrainte n’est retirée silencieusement. Oracle indépendant : 0 divergence jusqu’à 8 opérandes (alphabet complet) et 10 (alphabet restreint). |
| Proposition pour R4.7B, à valider | Survie à 7–8 opérandes par contraintes restrictives combinées, fenêtre de longueurs au lieu de l’optimum à la borne, budget de 400 000 états, exécution par tranches et pré-calcul de la rencontre suivante. Nouveau `ruleset` obligatoire : les anciennes runs gardent leur contrat. Mesure sur téléphone ARM et playtest avant tout durcissement. |

[Rapport R4.7A](R4.7A-mathematical-engine-expansion.md) · [Revue indépendante R4.7A-R](R4.7A-independent-review.md)

## Playtest Rogue R4.7B

| Statut | Décision ou constat |
|---|---|
| Implémenté en playtest | Contrat `rogue-v1-r4.7-1`, catalogue de preuves construit en amont et stockage isolé. Le mode historique utilise R4.2, et les sauvegardes R3.2 gardent leur solveur et leur contrat. |
| Paramètres candidats | Courbe d’actes 3–5, 5–6 et 5–7, puis 6–8 et 7–8 en survie. Les alternatives conservent les obligations des cartes et des boss. La difficulté et la diversité restent à évaluer en partie humaine. |
| Paramètres candidats | Trois indices initiaux et au maximum. Un indice rechargé après chaque boss s’il y a de la place. Aide progressive issue d’un témoin optimal, coût de score historique de 15 %. |
| Condition de production | Mesurer performances, mémoire, facilité de saisie et utilité de l’aide sur téléphone ARM physique. Garder les records du playtest dans son espace séparé. |

[Rapport et protocole R4.7B](R4.7B-rogue-difficulty-hints.md)

### Revue indépendante R4.7B-R

| Statut | Décision ou constat |
|---|---|
| Vérifié | Catalogue exact : les 450 combinaisons et 6 086 lignes ont été recontrôlées par un oracle exhaustif indépendant (témoins, minimalité, comptes, extrêmes de ×, indices universels). Simulations A–D et six empreintes R4.2 reproduites. Le build public reste en R4.2. |
| Corrigé | Une échéance d’horloge du compilateur pouvait changer silencieusement de famille. Elle arrête désormais la compilation. Le compilateur applique le modèle mémoire du runtime. |
| À décider par le propriétaire | Une réponse juste de plus de 8 opérandes coûte une vie. Accepter jusqu’à une borne de sécurité, ou refuser sans pénalité. |
| À décider par le propriétaire | Diversité : 16 cibles biaisées vers les petites valeurs. Proposition : 32 cibles stratifiées et une rotation de familles plus large en survie, sous un nouveau contrat de catalogue. |
| À décider par le propriétaire | Indice 3 trop complet (un seul optimum compatible dans 62,5 % des cas). Indice 1 parfois impliqué par les contraintes visibles. |
| Condition R4.10 | Points de contrôle périodiques à la place du rejeu intégral, comportement au plafond de 20 000 commandes, mesure de reprise sur ARM. |

[Revue R4.7B-R](R4.7B-independent-review.md)

### Corrections de playtest R4.7C

| Statut | Décision ou constat |
|---|---|
| Constat physique du propriétaire | Deux runs, meilleur score de 6 904. Tous les actes, boss et la survie paraissent trop faciles. Les indices et la diversité des cibles obtiennent 1/5, la diversité des contraintes et l’intérêt des rencontres 2/5, la fluidité et la lisibilité 4/5. |
| Implémenté en playtest | Contrat séparé `rogue-v1-r4.7-2`. Confirmation pour une run reprenable ou une sauvegarde active illisible. Saisie au-delà de la borne de preuve, sous les contraintes et la précision de la rencontre. |
| Implémenté en playtest | Deux fragments croissants et un optimum complet. Les trois recharges de boss, les étoiles historiques et le coût de 15 % par indice restent en vigueur. Catalogue stratifié jusqu’à 32 cibles et rotation élargie. |
| Validé par le propriétaire le 18 décembre 2026 | Sur téléphone, la confirmation de nouvelle run, l’utilité des trois niveaux d’indices, la diversité entre parties, l’augmentation de difficulté et la fluidité sont satisfaisantes. Les records sont isolés par espace de playtest et le mode public utilise R4.2. |
| Direction R4.8A | Donner la priorité aux choix qui modifient la résolution mathématique. Vérifier la compatibilité des contrats proposés avec le build et le boss. Un seul contrat mathématique actif couvre chaque acte et son boss. Le choix est obligatoire au début de chaque acte, à l’entrée de la survie, à la quatrième rencontre de survie puis tous les six succès à partir de celle-ci. Les offres visent trois options de deux familles au minimum. La survie passe à 7–8 opérandes à la quatrième rencontre. |

[Rapport et protocole R4.7C](R4.7C-physical-playtest-corrections.md)

La consolidation de R4.7C figure dans la base de l’étude de conception. Les décisions R4.8A du 18 décembre autorisent la construction d’un playtest R4.8B isolé. [Conception R4.8A](R4.8A-mathematical-builds-design.md)

## Sources et priorité historiques de R4.3

1. Demande R4.3B et dernières précisions de l’utilisateur : référence courante pour ce jalon.
2. Bundles du 6 novembre retrouvés, PNG et notices vérifiés : preuves archivées, chemins et empreintes dans [R4.3A-assets.json](R4.3A-assets.json).
3. Code et parcours capturés sur la base fusionnée R4.2 : preuves de l’état implémenté, pas de validation artistique implicite.
4. Brief initial : contexte d’exploration, remplacé par les décisions suivantes quand elles divergent.

Le [rapport R4.3A](R4.3A-visual-audit.md) contient les sources exactes, écarts, limites et plan d’exécution ; le [carnet](R4.3A-capture-notes.md) contient les captures actuelles.

## Décisions à préserver

| ID | Décision et statut | Preuve / conséquence |
|---|---|---|
| DA-01 | **Confirmée** : direction ivoire, aubergine, bleu nuit, corail ; accents dorés ; hiérarchie forte et contrôles lisibles, motifs discrets. | Demande R4.3A + notices et PNG. Les anciens tokens violets/gris des autres consommateurs ne remplacent pas cette direction. |
| DA-02 | **Confirmée** : même identité sur les modes ; Rogue peut employer une surface nuit plus immersive. | Notices et images accueil/jeu ; Web Rogue retenu avec grands contrôles, pas les essais petits contrôles / ardoise. |
| DA-03 | **Identification exacte à confirmer depuis les références visuelles** ; aucun modèle de production retrouvé. | L’utilisateur exclut le panda et le panda roux et vise un autre animal des maquettes. L’absence de modèle ne signifie pas l’abandon de cette identité. Ne pas inventer d’espèce ni produire de nouvelle mascotte pour le moment. « Chibi » n’est pas un nom officiel. |
| DA-04 | **Choix techniques R4.3B implémentés** : export sémantique `rogue`, Nunito locale 400/700/800, surfaces nuit/bleu, chiffres ivoire, actions corail et accents or. | [Valeurs, provenance et contrastes](R4.3B-visual-integration.md). La fonte exacte et les hexadécimaux historiques ne sont pas identifiés ; ces tokens sont de nouveaux choix techniques, pas une ancienne validation retrouvée. |
| CL-01 | **Confirmée** : Classic V2 conserve une vraie sélection des niveaux, progression, total des meilleurs nombres d’étoiles et paliers cumulés. | Notice/manifeste V2 et instruction R4.3A ; pas de monnaie d’étoiles répétable par rejeu. |
| CL-02 | **Confirmée** : une réponse correcte à 1/2/3 étoiles termine le niveau et ouvre le suivant, sauf palier cumulé ; trois étoiles = maîtrise facultative. | Décision produit V2. La condition historique de trois étoiles a été corrigée en R4.6. |
| CL-03 | **Illustratif** : seuil 50 au niveau 20 et exemples 47 étoiles / 19 niveaux. | Bundle explicitement non équilibré ; aucun seuil définitif des autres paliers déduit des images. |
| CL-04 | **Provisoire historiquement** : classement Classic par étoiles totales puis niveaux terminés. | V2 ; aucun troisième départage inventé. Ne pas modifier le classement compétitif dans R4.3. |
| CL-05 | **Référence courante** : utiliser les maquettes Classic V2 pour son intégration future. | L’utilisateur les désigne comme validées. Le manifeste du 6 novembre garde huit révisions proposées à valider visuellement : conserver cette trace sans fabriquer une date de validation ultérieure. |
| RG-01 | **Implémentée / protégée** : règles mathématiques et équilibrage R4.2, 12 cartes, trois boss, allocations ≥ 60 s et cible masquée avant départ. | Code, [R4.2](R4.2-rogue-difficulty.md), parcours actuel. Les anciens chiffres/cartes/boss illustratifs des PNG ne sont pas à réintroduire. |
| RG-02 | **Implémentée / protégée** : victoire officielle conservée après la survie ; jalons acquis restent dans le bilan. | Notices initiales et parcours R4.3A : victoire 6 010 points, fin de survie, 3/3 boss conservés. Aucune récompense ne dépend d’une future animation. |
| RG-03 | **Implémentée / protégée** : historique local et contrats de runs, diagnostics, indices actuels, curseur/pavé et protections Fabric. | R3.2.2/R4.1/R4.2 et captures nouvelles. Habillage des nouvelles surfaces, sans migration de données pour des raisons visuelles. |
| RG-04 | **Confirmée** : score de run et progression maximale sont des performances distinctes. | V2. Ne pas remplacer les métriques réelles par les nombres illustratifs des maquettes. |
| AR-01 | **À produire** : modèle puis neuf animations de mascotte avec sources et spritesheets. | Aucun asset correspondant retrouvé. Durées/poses du rapport sont des propositions R4.4, pas une validation ancienne. |
| AU-01 | **Provisoire** : musiques/SFX synthétiques actuels, bien câblés mais non validés comme bandes-son finales. | Quatre WAV musicaux identiques de 12 s, six SFX natifs ; aucune composition finale ou source LMMS/MIDI retrouvée. |
| AU-02 | **À produire et valider** : compositions originales menu/Classic/Daily/Rogue/boss/victoire/tension ; piste Rogue adaptative. | Demande R4.3A. Stems, tempos, volumes et mixage restent à définir et écouter. |
| SC-01 | **Périmètre confirmé** : R4.3A audit ; R4.3B intégration visuelle ; R4.3C validation ; R4.4 production artistique ; R4.5 intégration et polish. | La production artistique ne disparaît pas du plan. Classic, Daily, Supabase et autres modes sont préservés durant l’audit et la migration Rogue. |

## Conditions des jalons suivants

R4.3B spécifie les rôles visuels à partir des références existantes et regroupe cible/pavé sur Android. Les décisions techniques de thème consignées ci-dessous sont des choix nouveaux, sans les attribuer aux anciennes validations. R4.3C reste la revue visuelle et le polish, avec une mesure comparative de fluidité matérielle encore nécessaire.

R4.4 exige de confirmer l’animal visé depuis les références, puis son modèle avant toute production de poses, et une validation artistique/sonore des sources et droits. R4.5 valide lecture et performances sur les deux plateformes, réduction des animations, réglages et interruptions. Aucun effet audiovisuel ne doit devenir une source de vérité du moteur.

## Intégration R4.3B

La branche part de la PR #14 fusionnée et conserve les 75 références originales. Le thème est limité à Rogue ; les anciens exports de tokens, les composants des autres modes, le moteur R4.2, les contrats de stockage et l’audio restent inchangés. Les polices locales sont sous OFL ; `expo-font` est déclaré à la version 58.0.11 déjà verrouillée.

| ID | Choix d’implémentation | Validation / limite |
|---|---|---|
| RG-05 | Puzzle Android compact : cible et temps regroupés, pavé, curseur/sélection et actions visibles ensemble ; détails et build secondaires dans un panneau. | Joué sur émulateur aux formats habituel et 360 × 640 dp, y compris boss final ; temps actif pendant les détails et interruptions. Grands contrôles au-delà de 840 dp de hauteur de fenêtre. |
| RG-06 | Web horizontal : calcul à gauche, pavé à droite ; cible et temps dans le bandeau fixe en écran étroit. | Navigateur réel 1672 × 941, 768 × 1024, 360 × 640 ; clavier physique et remplacement d’opérateur conservés. |
| RG-07 | Offres Android compactes, avantage/coût/durée/niveau visibles, explications avancées repliables ; budget D2 fourni par le helper partagé. | T3, D2 I puis amélioration II joués ; court défilement possible pour les offres longues au petit format. Aucun effet de carte modifié. |
| AR-02 | Emplacements et icônes neutres en attendant l’identification exacte de la mascotte. | DA-03 reste inchangée. Aucun animal des PNG réemployé comme asset officiel et aucune nouvelle espèce inventée. |
| QA-01 | Captures natives et navigateur, avant/après et comparaisons documentaires avec les véritables PNG. | [Rapport R4.3B](R4.3B-visual-integration.md), [journal QA](../design-qa.md). Émulateur uniquement, sans validation physique ou écoute audio. R4.3C reste la revue visuelle et le polish ; R4.4/R4.5 conservent toute la production artistique et sonore prévue. |

## Correctif R4.3B.1

La conformité de l’intégration R4.3B reste soumise à revue utilisateur. Les tests techniques et le verdict initial du journal QA ne constituent pas une acceptation artistique. Le [correctif de lisibilité](R4.3B.1-readability.md) isole les contextes des panneaux sombres accessibles depuis l’accueil, conserve la palette et amorce uniquement la migration Tailwind de deux panneaux Web. Le [plan de maintenance](R4.3B.1-style-maintenance.md) propose les lots suivants et la conversion progressive NativeWind ; aucun code natif ni contrat moteur/stockage n’est changé dans ce correctif.
