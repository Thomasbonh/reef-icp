# SPEC — outil de normalisation d'analyses ICP récifales

> Mémoire de projet. Ce fichier est la référence entre les sessions.

## Contexte

Outil web pour les aquariophiles récifaux (reef keepers).

**Le problème.** Les récifalistes envoient régulièrement un échantillon d'eau à un
laboratoire pour une analyse ICP (spectrométrie), qui mesure 30 à 45 éléments. Ça coûte
45-70 € par test, plusieurs fois par an. Il existe au moins six laboratoires concurrents
— ATI, Triton, Fauna Marin, Oceamo, ICP Analysis, Reef Labs — et **chacun a son propre
format de rapport PDF, ses propres unités et ses propres seuils de référence**. Le même
chiffre ne signifie pas la même chose d'un labo à l'autre.

Conséquence : les gens restent enfermés chez un fournisseur uniquement pour pouvoir
comparer leurs résultats dans le temps, et personne ne peut croiser les données entre
labos.

**Le produit.** Un outil neutre qui lit n'importe quel PDF d'analyse ICP, normalise les
résultats vers un modèle canonique, et affiche l'écart par rapport à l'eau de mer
naturelle. Aucun labo ne construira ça — leur portail propriétaire *est* leur mécanisme
de rétention.

**L'audience.** Des hobbyistes techniques, méfiants vis-à-vis du marketing, qui dépensent
des milliers d'euros dans leur bac. Ils veulent un instrument de mesure, pas une startup.

## Périmètre de la v0

Une seule page. Aucun compte, aucune base de données, aucun paiement.

1. L'utilisateur dépose un PDF d'analyse ICP
2. Le système détecte le laboratoire
3. Il extrait et normalise les mesures
4. Il affiche un tableau : élément, valeur, unité canonique, référence eau de mer
   naturelle, statut (bas / normal / haut)
5. Les écarts significatifs sont mis en évidence

**Explicitement hors périmètre** — ne rien construire de tout ça, même si ça semble
utile : authentification, base de données, historique multi-analyses, calculateur de
dosage, gestion multi-bacs, paiements, envoi d'emails, comparaison entre plusieurs
rapports.

**Confidentialité :** les PDF sont traités en mémoire et jamais persistés. Le dire
explicitement sur la page.

## Stack

- Next.js (App Router) + TypeScript + Tailwind
- Extraction PDF côté Node — commencer par `unpdf`, basculer sur `pdf-parse` si
  l'extraction est mauvaise
- Vitest pour les tests
- Déploiement Vercel, aucune base de données
- Pas de librairie de composants (pas de shadcn, pas de MUI) — le CSS de ce projet doit
  être écrit à la main

Si l'extraction de texte s'avère infaisable en Node sur certains formats, s'arrêter et le
dire avant d'introduire un service Python séparé.

## Modèle d'entrée

**Le PDF n'est pas le format d'échange de cette communauté.** Les gens partagent des liens
de résultat, pas des fichiers — parce que la moitié des labos ne livrent aucun PDF. Ce
qu'ils livrent réellement :

| Labo | Ce que le client reçoit | PDF déposable ? |
| --- | --- | --- |
| **ATI** | Page de portail (`lab.atiaquaristik.com`) **et** PDF, ce dernier fabriqué **côté navigateur** à partir du même modèle JSON, uniquement dans la vue authentifiée. Le lien de partage public n'offre aucun export. | Oui |
| **Oceamo** | PDF par email + portail. | Oui |
| **Fauna Marin** | PDF par email + portail (`lab.faunamarin.de`). | Oui, mais extraction par coordonnées obligatoire |
| **Triton** | Page web uniquement, avec une URL de partage. | **Non** |
| **ICP Analysis** | Tableau de bord en ligne. | **Non** |
| **Reef Labs** | Tableau de bord en ligne. | **Non** |

**Le périmètre de la v0 ne change pas** : dépôt de PDF ATI, rien d'autre. Mais
l'architecture ne doit jamais présumer du PDF.

Règles, sans exception :

- **Les parsers de labo prennent du texte** — `parse(text: string): IcpReport[]` — et rien
  d'autre. Pas de `Buffer`, pas de `File`, pas de chemin de fichier, pas d'objet PDF.
- **L'extraction PDF est un adaptateur de source** parmi d'autres, isolé dans
  `src/lib/sources/pdf.ts`. C'est le seul fichier du projet qui connaît `unpdf`.
- **`src/lib/parsers/` n'importe rien qui touche au PDF.** Un test doit pouvoir lancer
  n'importe quel parser sur une chaîne de caractères, sans dépendance PDF.
- **Un futur adaptateur web/JSON doit alimenter les mêmes parsers sans les modifier.** Si
  demain on colle une URL de partage ATI ou Triton, la source produit du texte (ou un
  modèle déjà structuré) et le reste de la chaîne ne bouge pas.

Le contrat d'une source :

```ts
interface SourceDocument {
  text: string;              // ce que le parser reçoit
  origin: 'pdf' | 'web';     // pour les warnings et le diagnostic
  pageCount?: number;
}
```

## Architecture

Le parser est le cœur du produit et devra être maintenu en permanence (les labos changent
leur format sans prévenir). L'isoler strictement.

```
src/
  lib/
    sources/
      pdf.ts             # SEUL endroit qui connaît unpdf
      types.ts           # SourceDocument
    parsers/
      types.ts           # interfaces partagées — aucun import PDF
      registry.ts        # détection du labo + dispatch
      ati.ts
      triton.ts          # plus tard
      faunamarin.ts      # plus tard
      oceamo.ts          # plus tard
    elements/
      canonical.ts       # registre des éléments + alias
      units.ts           # conversions
      reference.ts       # chargement des seuils
    data/
      nsw-reference.json # eau de mer naturelle
      lab-ranges.json    # seuils propres à chaque labo
  app/
    page.tsx
    api/parse/route.ts
fixtures/
  real/
    ati/*.pdf + *.expected.json
    ati-web/             # captures web ATI — NE PAS écrire le parser PDF dessus
    triton/...
  synthetic/           # cas limites fabriqués, jamais des formats inventés
  PROVENANCE.md        # origine de chaque fichier, avec URL et date
```

Contraintes :

- Chaque parser expose `detect(text: string): boolean` et
  `parse(text: string): IcpReport[]`. Ajouter un labo = ajouter un fichier, sans toucher
  au reste.
- **Les seuils de référence sont des données, pas du code.** Fichiers JSON versionnés,
  avec une source citée pour chaque valeur.
- **Lecture directe obligatoire.** Toute valeur inscrite dans `lab-ranges.json` doit venir
  d'une **lecture directe de la page source** — HTML récupéré et lu, jamais un résumé de
  fetch — avec l'URL exacte, la date de relevé et la phrase d'où le chiffre est tiré.
  Ces données alimentent une publication ; un résumé n'est pas une source.

  Ce n'est pas théorique : le « conflit » sur le calcium de Triton (420-480 contre
  420-440) n'existait pas. Le résumé avait aplati deux quantités différentes — une plage
  recommandée pour un bac et la valeur eau de mer selon Triton. La lecture directe l'a vu.
- **Le fichier porte les contradictions, il ne les tranche pas.** Un labo peut publier
  plusieurs chiffres pour un même élément. Chaque affirmation est stockée séparément avec :
  - son `kind` : `setpoint`, `setpoint-with-bands`, `range`, `recommended-range`,
    `stated-natural-seawater`, `ceiling`, `floor` ;
  - son unité **telle que publiée** ;
  - son URL, sa date, et la phrase citée ;
  - `labelledAs` / `canonicalSpecies` / `speciesInferred` quand l'espèce chimique affichée
    par le labo diffère de celle qu'on retient.

  Deux affirmations **du même `kind`** qui divergent sont un vrai conflit et sont listées
  dans `internalConflicts`. Deux `kind` différents ne le sont pas.

  Jamais de réinterprétation silencieuse : le soufre de Triton est étiqueté « Sulphate »
  mais vaut numériquement du S élémentaire ; c'est enregistré comme tel, avec la
  conversion explicitée et le doute conservé.
- Les tests tournent sur les fixtures : pour chaque PDF réel, un JSON attendu. C'est le
  filet de sécurité quand un labo change son format.

### Modèle de données

```ts
type LabId = 'ati' | 'triton' | 'faunamarin' | 'oceamo' | 'icpanalysis' | 'reeflabs';

type MeasurementStatus = 'measured' | 'below_detection' | 'not_measured';

interface Measurement {
  element: string;          // symbole canonique : 'Ca', 'Sr', 'NO3'...
  valueUgL: number | null;  // canonique : µg/L. null sauf si mesuré et convertible
  rawValue: string;         // exactement ce qu'affiche le rapport, marqueur compris
  rawUnit: string;
  status: MeasurementStatus;
}

interface IcpReport {
  lab: LabId;
  submissionId: string | null; // identifiant de la SOUMISSION, partagé par les
                               // rapports issus du même envoi (voir ci-dessous)
  sampleDate: string | null;   // ISO
  reportId: string | null;     // identifiant de CE rapport
  salinityPsu: number | null;
  waterType: 'tank' | 'rodi' | 'unknown';
  measurements: Measurement[];
  parseWarnings: string[];     // toujours remonté à l'UI, jamais avalé
}
```

**`parse()` renvoie `IcpReport[]`, pas `IcpReport`.** Un fichier contient souvent deux
rapports : l'eau du bac et l'eau osmosée.

**`submissionId` lie les rapports d'un même envoi.** Les deux échantillons d'une même
soumission partagent cette valeur ; chez ATI c'est le code-barres, présent sur les deux.
`reportId` reste propre à chaque rapport (chez ATI, l'analyse parente et son
`childAnalysis` ont deux ids distincts). Si le labo ne fournit rien d'exploitable,
`submissionId` vaut `null` — jamais une valeur inventée ni un identifiant reconstruit.

**Pourquoi ce lien est un besoin produit, pas de la plomberie.** Comparer le bac à son eau
osmosée est un diagnostic à part entière, et c'est précisément ce qu'aucun portail de labo
ne met en avant :

- silicate élevé **des deux côtés** → la membrane d'osmose est en cause, on change les
  cartouches ;
- silicate élevé **côté bac uniquement** → l'osmoseur est hors de cause, la source est
  ailleurs (sel, nourriture, roche, additifs).

Le raisonnement vaut pour le cuivre, le phosphore, l'aluminium, le nitrate. Deux rapports
séparés sans lien détruisent cette information : on ne sait plus lesquels comparer. La v0
n'affiche pas ce diagnostic — mais le modèle doit le rendre possible sans migration.

## Pièges connus — lire ça avant d'écrire le parser

Ce sont les erreurs qui vont casser le produit silencieusement. Les traiter explicitement,
avec un test dédié pour chacune.

1. **Unités hétérogènes.** Les labos mélangent mg/L, µg/L, ppm, ppb, ppt et mmol/L selon
   l'élément. Normaliser tout en µg/L en interne, et n'afficher que l'unité
   conventionnelle pour chaque élément (mg/L pour Ca ou Mg, µg/L pour les traces). Ne
   jamais afficher une valeur sans unité.

   La couche `units.ts` doit accepter, en entrée :

   | Unité | Conversion vers µg/L | Note |
   | --- | --- | --- |
   | `µg/l`, `μg/l`, `ug/l` | ×1 | trois graphies du micro à gérer (U+00B5, U+03BC, `u`) |
   | `mg/l` | ×1 000 | |
   | `ppb` | ×1 | approximation eau de mer ≈ 1 L ≈ 1 kg, à documenter |
   | `ppm` | ×1 000 | idem |
   | `ppt` | ×1 000 000 | *parts per thousand*, pas *trillion* — vérifier le contexte |
   | `mmol/l` | ×(masse molaire × 1000) | nécessite la masse molaire dans le registre |

   Et **deux unités non convertibles**, à transporter telles quelles :

   | Unité | Pourquoi |
   | --- | --- |
   | `°dKH` | dureté carbonatée, mesurée par titrage — pas par ICP, pas une concentration d'élément |
   | `PSU` | salinité, mesurée par sonde ou calculée — sert de contexte, pas de mesure élémentaire |

   Ces deux-là ne passent pas par `valueUgL` (qui reste `null`) et ne se placent pas sur
   l'échelle d'écart. Même chose pour toute valeur ratio (`Ca/Sr`, `Mg/K`) si on en
   extrait un jour.

   ⚠️ **`ppm`, `ppb` et `ppt` n'ont aucune preuve d'usage.** Sur la totalité des fixtures,
   les seules unités observées sont `mg/l`, `µg/l`, `°dKH` et `PSU` — y compris sur le bac
   américain d'ATI servi en anglais, qui était le cas le plus probable. L'hypothèse « ATI
   utilise ppm/ppb sur le marché US » venait d'un document **marketing** d'ATI
   (`ATI-Quick-Reference-Water-Parameters`, une fiche pédagogique sur les paramètres de
   l'eau), **pas d'un rapport d'analyse**. Ces trois unités restent supportées par la
   couche de conversion pour ne pas perdre une valeur si elles apparaissent un jour, mais
   **aucun parser ne doit les attendre** et aucune n'est adossée à une fixture.

   `ppt` va plus loin : il est reconnu mais **jamais converti automatiquement**. Le
   symbole vaut *parts per thousand* en salinité et *parts per trillion* en métaux traces,
   soit 10⁹ d'écart, et rien dans le token ne tranche. L'appelant doit passer
   `pptMeaning` explicitement. Une conversion silencieuse fausse d'un facteur milliard
   contredirait la règle centrale du projet.
2. **Valeurs non numériques.** `< 0.5`, `n.d.`, `n.n.`, `below detection limit`, `--`.
   Ces valeurs portent une information réelle. Ne jamais les convertir en `0` et ne
   jamais les jeter.

   Un booléen ne suffit pas : « j'ai cherché et je n'ai rien trouvé au-dessus du seuil »
   et « je n'ai pas cherché » sont deux faits différents. D'où
   `status: 'measured' | 'below_detection' | 'not_measured'`.

   **Marqueurs ATI connus, par génération :**

   | Marqueur | Générations | Signification | `status` |
   | --- | --- | --- | --- |
   | `n.n` (sans point final) | table 2017-2022 | *nicht nachweisbar*, sous le seuil de détection | `below_detection` |
   | `---` | cartes 2024-2025 | même état ; le portail web affiche « Not detectable » pour la même valeur | `below_detection` |
   | `n.u` | table, uniquement la fixture de 2017 | **jamais expliqué par ATI**, nulle part dans le document ni dans son catalogue | `not_measured` |

   `n.u` n'est pas rangé sous « sous le seuil » : on ne sait pas ce qu'il veut dire. Le
   token brut est conservé dans `rawValue` et le parser émet un avertissement nommant les
   paramètres concernés. Si ATI documente un jour ce marqueur, c'est là qu'il faudra
   trancher.
3. **Séparateur décimal.** Le détecter, ne jamais le présumer — et surtout ne pas le
   déduire de la nationalité du labo. Constaté sur les fixtures :
   - **ATI écrit ses décimales avec un point** (`33.65 PSU`, `7.43 °dKH`, `1271 mg/l`)
     dans les deux générations de rapport, alors que tout le reste du document est en
     allemand. Le séparateur ne suit pas la langue chez ATI.
   - **Oceamo suit la langue du rapport** : virgule dans le rapport allemand (`71,8`),
     point dans le rapport anglais du même générateur (`0.067`). C'est le cas réel de
     séparateur variable.
   - **Fauna Marin mélange les deux dans une même ligne** : `51,7 - 53.0 - 54,5`
     (valeurs mesurées au point, bornes de référence à la virgule).
   - **ATI mélange les deux dans un même fichier** : le format 2019 imprime ses mesures
     au point (`35.08 PSU`, `419.3 mg/l`) et son bloc de dosage à la virgule
     (`Mangan Empfohlen Dosierung 0,10 ml`). Observé sur 7 des 8 fixtures de cette
     génération.

   **Contrainte qui en découle : le parser détecte le séparateur sur la RÉGION qu'il
   lit, jamais sur le fichier entier.** Une détection au niveau document répond
   légitimement `mixed` sur ATI 2019, ce qui bloquerait tout. `detectDecimalSeparator`
   est une fonction pure de la chaîne qu'on lui donne : chaque parser découpe d'abord la
   section des mesures, détecte dessus, puis parse. Un parser qui appelle la détection
   sur le texte complet est un bug, pas une simplification.
4. **Un rapport peut contenir deux jeux de résultats.** Confirmé sur données réelles :
   ATI modélise l'analyse osmosée comme une *analyse enfant* (`childAnalysis`, `type: 3`)
   rattachée à l'analyse d'eau de mer (`type: 1`), avec sa propre liste d'éléments. Les 20
   analyses ATI North America capturées en ont toutes une, avec 3 à 8 valeurs mesurées
   dedans (le reste sous seuil de détection). Le générateur de PDF d'ATI émet bien cette
   section (`childResults`).

   Conséquence sur le modèle : `IcpReport` ne peut pas porter les deux. `parse()` doit
   pouvoir renvoyer **plusieurs** `IcpReport` pour un seul fichier — un par `waterType`.
   **À trancher avant l'étape 4.**

   ⚠️ Aucune fixture PDF ne contient encore cette section : sa mise en page texte est
   inconnue. Ne pas écrire la logique de séparation côté PDF tant qu'un vrai PDF n'en
   montre pas une.
5. **Alias d'éléments — le registre est multilingue par construction.** Le même paramètre
   apparaît sous plusieurs noms (`Phosphorus (P)`, `PO4`, `Phosphate`, `P`) **et dans
   plusieurs langues** : ATI sert le même rapport en de / en / fr / es / it / cn selon la
   langue du compte, Oceamo en de / en, Fauna Marin en de.

   Pas de mapping « allemand → canonique » qu'on internationaliserait plus tard. La clé
   est le symbole canonique ; les libellés sont une liste de variantes, chacune portant sa
   langue et le labo qui l'emploie :

   ```ts
   interface ElementAlias {
     label: string;            // exactement ce qu'imprime le rapport
     lang: 'de' | 'en' | 'fr' | 'es' | 'it' | 'cn';
     lab?: LabId;              // absent = libellé générique, valable pour tous
   }

   interface CanonicalElement {
     symbol: string;           // 'Ca', 'Sr', 'NO3', 'PO4'…
     displayUnit: 'mg/L' | 'µg/L' | '°dKH' | 'PSU';
     molarMass?: number;       // pour mmol/L
     convertible: boolean;     // false pour °dKH et PSU
     aliases: ElementAlias[];
   }
   ```

   Le lookup est insensible à la casse, aux accents et aux espaces multiples, et tolère
   le point parasite qu'ATI colle à certains symboles (`Al.`, `La.`, `Sal.`).

   Tout libellé inconnu produit un `parseWarning` — jamais un silence.

   **Amorçage.** `fixtures/real/ati-web/_element-catalogue.json` contient les 50
   paramètres d'ATI avec leur symbole, leur unité, leurs limites de détection et leur
   libellé dans les six langues, tel qu'ATI le publie. C'est la source du registre pour
   ATI : rien à deviner. Attention, dans les données d'ATI, `es`, `it` et `cn` retombent
   sur les chaînes anglaises — seuls `de` et `fr` sont réellement traduits.
6. **Normalisation par la salinité.** Toujours capturer la salinité rapportée. Et
   **normaliser**, contrairement à ce que disait la première version de ce document.

   La raison est empirique. Sur `ati-nsw-charge-208`, prélevé à 33,65 PSU, les dix
   éléments majeurs affichent tous ~0,96 fois l'eau de mer. L'échelle d'écart ne montrait
   alors qu'une seule information, répétée dix fois : le bac est un peu doux. Le lecteur
   le sait déjà, c'est écrit sur la ligne salinité.

   **Deux vues :**
   - `as-measured` — ce que le labo rapporte, sans retouche
   - `normalized` — valeurs × (35 / salinité mesurée)

   La vue normalisée est celle par défaut **dès qu'une salinité est présente**. Un bandeau
   dit toujours laquelle est affichée et quel facteur a servi. Sans salinité rapportée :
   vue brute seule, avec la raison affichée.

   **Ce qui est normalisé — et seulement ça.** Les dix solutés de la composition de
   référence : `Cl, Na, Mg, S, Ca, K, Br, Sr, B, F`. L'eau de mer les tient en proportions
   fixes (principe de constance des proportions), donc ils bougent tous ensemble avec la
   salinité.

   **Justification externe.** Fauna Marin énonce exactement cette règle sur sa base de
   connaissances publique, indépendamment de ce projet — et c'est la meilleure
   justification qu'ait cette fonctionnalité :

   > « Alle Wasserwerte, die als Referenzwerte in Tests oder in der Literatur benannt
   > werden, basieren auf der Annahme eines bestimmten Salzgehalts. Als Basis dient der im
   > Meerwasser übliche Mittelwert von 35 psu. […] Je geringer der Salzgehalt des Wassers,
   > umso geringer die Konzentration aller darin gelösten Makroelemente. Bei
   > Spurenelementen spielt der Salzgehalt eine untergeordnete Rolle. »
   >
   > — <https://www.faunamarin.de/wissensdatenbank/>, relevé le 02/08/2026

   Un labo confirme donc les trois choix : 35 PSU comme base, les macroéléments suivent la
   salinité, les traces non. Citation intégrale, traduction et URL dans
   `lab-ranges.json` → `externalStatements`.

   **Ce qui ne l'est jamais**, et pourquoi :
   - les **nutriments** (NO3, PO4, P) sont consommés et produits par le bac ; leur
     concentration n'a aucune relation fixe avec la salinité ;
   - les **polluants et métaux traces** entrent par le sel, la nourriture, le matériel et
     l'eau d'appoint, pas par la salinité de l'eau ;
   - **KH** est une alcalinité titrée, pas une concentration d'élément, et elle est dosée
     indépendamment ;
   - la **salinité** elle-même est le diviseur.

   Li, Rb et Mo se comportent de façon conservative en pleine mer et pourraient rejoindre
   la liste. Ils en sont écartés : aucun n'a de valeur eau de mer sourcée ici, donc les
   normaliser modifierait un nombre qui n'est comparé à rien. **En cas de doute, on ne
   normalise pas.**
7. **Échec de parsing.** Si la détection du labo échoue ou si moins de 10 éléments sont
   extraits, l'UI doit le dire franchement — pas de tableau à moitié rempli qui donne
   l'illusion d'un résultat.

## Direction visuelle

L'écueil à éviter absolument : que ça ressemble à une landing page SaaS générée. Ce public
le repère instantanément et s'en méfie. Pas de hero en dégradé, pas de photo
d'illustration, pas de « révolutionnez votre récif », pas de témoignages, pas de trois
cartes avec des icônes.

Ancrer le design dans le monde du sujet : la spectrométrie, le rapport de laboratoire,
l'eau de mer. Le registre visuel est celui d'un **instrument de mesure**, pas d'un produit.

**Élément signature.** Le cœur du produit est une seule idée : *à quelle distance de l'eau
de mer naturelle se trouve chaque élément.* Le tableau ne doit donc pas être un tableau
ordinaire — construire une échelle d'écart horizontale, un axe par élément, avec la
référence eau de mer naturelle au centre et la valeur mesurée positionnée dessus. C'est la
seule chose que la page doit rendre mémorable ; tout le reste doit rester silencieux.

Contraintes de typo : chiffres tabulaires et alignés en colonne, obligatoire — on lit des
mesures. Choisir délibérément deux familles, et éviter les combinaisons par défaut.

Trois looks à ne pas produire, parce qu'ils sont devenus des tics d'IA plutôt que des
choix : fond crème avec serif contrasté et accent terracotta ; fond quasi-noir avec un
unique accent vert acide ; mise en page « journal » avec filets d'un pixel et colonnes
denses. Si on arrive à l'un des trois, recommencer.

**Copie.** Verbes simples, phrases courtes, aucun superlatif. Un message d'erreur dit ce
qui s'est passé et quoi faire. Une zone vide invite à agir. Tout écrire en anglais — le
marché est anglophone, Reef2Reef est le centre de gravité de cette communauté.

## Constitution du jeu de fixtures

**Où chercher, par ordre de priorité :**

1. Les rapports d'exemple publiés par les labos eux-mêmes (sites commerciaux, pages
   produit, documentation, FAQ, guides « comment lire vos résultats »).
2. Les revues comparatives éditoriales (Reef Builders / Sanjay Joshi : un même échantillon
   envoyé à cinq labos).
3. Les manuels et documentations techniques des labos.

**Ce qu'on ne fait pas :**

- Pas de scraping de forums (Reef2Reef, Humble.Fish, Cap Récifal, Récifal France).
- Aucune tentative de contourner une protection anti-bot, un mur d'authentification ou un
  CAPTCHA. Si un domaine bloque, le noter et passer au suivant.
- Pas de récupération de PDF postés par des particuliers pour demander de l'aide.

**La règle qui compte le plus :**

> Si on ne trouve pas de rapport réel pour un laboratoire, **le dire et s'arrêter**. Ne
> jamais fabriquer un PDF d'exemple pour ce labo et ne jamais déduire son format de sa
> documentation marketing.

Un parser écrit contre un rapport inventé passera tous ses tests et échouera sur le premier
fichier réel. Un labo sans fixture réelle est un labo qu'on ne supporte pas encore, et
c'est un résultat parfaitement acceptable.

Les fixtures synthétiques ont un seul usage légitime : tester des cas limites **sur un
format déjà validé par un fichier réel**. Elles vont dans `fixtures/synthetic/`, et un
parser n'est jamais considéré comme fonctionnel sur cette seule base.

## Méthode de travail

Procéder dans cet ordre, en s'arrêtant entre chaque étape pour validation :

1. **Constituer le jeu de fixtures.** N'écrire aucune ligne de parser avant d'avoir de
   vrais PDF sous les yeux.
2. Scaffold Next.js + TypeScript + Tailwind + Vitest, page vide, rien d'autre.
3. Registre canonique des éléments et couche de conversion d'unités, avec leurs tests.
4. **Le parser ATI seul**, jusqu'à ce qu'il passe sur toutes les fixtures ATI.
5. L'UI : dépôt de fichier, tableau, échelle d'écart.
6. **Seulement ensuite**, un deuxième labo — et c'est à ce moment-là qu'on extrait
   l'abstraction, pas avant. Ne pas généraliser sur un seul exemple.

Deux règles pour toute la durée du projet :

- Écrire le JSON attendu **avant** le parser correspondant. Le test décrit ce qu'on veut,
  le code s'y conforme.
- Jamais de parsing « approximatif » qui marche sur 80 % des lignes. Sur ce produit, une
  valeur fausse est bien pire qu'une valeur manquante : un récifaliste peut tuer sa
  colonie en corrigeant un paramètre sur une mauvaise donnée.

---

## Journal

### 2026-07-31 — Étape 1, passe 1 (PDF publiés)

14 rapports réels récupérés : 11 ATI (2 générations de format), 2 Oceamo, 1 Fauna Marin.
Zéro pour Triton, ICP Analysis et Reef Labs.

Défaut du lot : ce sont des contrôles de lot sur des bouteilles d'eau de mer commerciale.
Format réel, distribution des valeurs irréaliste (tout proche de l'idéal), aucune section
eau osmosée, aucun rapport en anglais.

### 2026-07-31 — Étape 1, passe 2 (public tanks ATI)

22 analyses ATI réelles récupérées depuis les « public tanks » liés par
<https://atinorthamerica.com/water-care/labs/> — dont 20 du bac de bureau d'ATI North
America (mai 2025 → juillet 2026). Elles comblent le défaut de distribution : 4 à 12
paramètres hors norme par analyse, salinité mesurée de 33,3 à 36,2 PSU, et **une section
RO/DI dans chacune des 20**.

**Mais ce sont des pages web, pas des PDF.** Le lien de partage public n'offre aucun
export ; le PDF n'est fabriqué que dans la vue authentifiée, côté navigateur.

Ce que ça débloque quand même :
- le registre canonique multilingue, alimenté par les 50 paramètres d'ATI en 6 langues
  (`fixtures/real/ati-web/_element-catalogue.json`) — sourcé, pas deviné ;
- la liste réelle des unités ATI : `mg/l`, `µg/l`, `°dKH`, `PSU`, et **rien d'autre** ;
- la preuve que le jeu RO/DI existe et ce qu'il contient ;
- les limites de détection par élément, pour l'eau de bac et pour l'osmosée.

Ce qui reste ouvert : aucun **PDF** ATI en anglais, aucun **PDF** ATI avec section RO/DI.
Le moyen le plus court de fermer les deux : passer un kit ATI Pro ou Ultimate sur ton
propre bac, portail en anglais, et télécharger le PDF depuis le compte.

Suppression : le rapport Oceamo Organo-MS portant un nom de client a été retiré du dépôt.

Étape suivante : 2 (scaffold), puis 3 et 4 sur ATI uniquement, format PDF allemand — les
deux générations.

### 2026-08-02 — Étapes 2 et 3

Scaffold Next 16 / React 19 / Tailwind 4 / Vitest, page vide. Registre canonique
(50 paramètres, alias multilingues générés depuis le catalogue ATI), couche d'unités,
détection du séparateur décimal.

Trouvailles :
- ATI 2019 mélange point (mesures) et virgule (bloc de dosage) dans un même fichier →
  contrainte de détection par région, écrite au piège 3.
- Les dates (`23.07.2022`) faussaient la détection ; exclues du vote.
- Aucune trace de ppm/ppb/ppt nulle part.

### 2026-08-02 — Données de référence

`nsw-reference.json` : 10 éléments majeurs, dérivés par arithmétique explicite de la
Table D.3 du manuel TEOS-10 (composition de référence de Millero et al. 2008). En mg/kg,
parce que c'est ce que la source définit ; aucune densité n'est affirmée, donc aucun mg/L
n'est revendiqué. Les 40 éléments traces qu'un labo mesure mais que la composition de
référence ne définit pas sont listés comme `unsourced`.

`lab-ranges.json` : ATI seul, indexé `byElement[symbole][labo]` pour la comparaison
inter-labos. Les 5 autres labos figurent dans `absentLabs` avec la raison.

**Correction (02/08/2026) :** la « constante de 1,023 » que j'avais présentée comme
matière d'article n'en est pas. C'est la densité de l'eau de mer — une conversion
kg → L, pas un écart de setpoint. Voir l'entrée densité ci-dessous.

### 2026-08-02 — Étape 4, parser ATI

11 JSON attendus écrits **avant** `ati.ts` : 2 transcriptions complètes (une par
génération) et 9 fichiers de contrôle ponctuel (en-tête, nombre de paramètres et un
échantillon de mesures relevés à la main). `ati.ts` passe sur les 11.

Trois choses que les fixtures ont attrapées :
- **`Iod` vs `Jod`.** Le catalogue web d'ATI donne `Jod` ; le PDF de 2019 imprime `Iod`.
  Les deux sont ajoutés au registre. Sans les fixtures réelles, l'iode aurait disparu de
  tous les rapports de 2019.
- **`n.u`**, un troisième marqueur, présent uniquement dans la fixture de 2017 et
  **jamais expliqué dans le document**. Il n'est pas traité comme « sous seuil » : la
  valeur reste `null`, `belowDetectionLimit` reste `false`, le token brut est conservé et
  un avertissement nomme les paramètres concernés. **À trancher** : `Measurement` gagnerait
  peut-être un état « non mesuré » distinct de « sous le seuil ».
- **`Mangan` apparaît deux fois** dans le format 2019 — une fois comme mesure, une fois
  dans le bloc de dosage. Sans le découpage par région, le parser lisait « Empfohlen »
  comme une valeur.

### 2026-08-02 — Densité, et ce qui est vraiment de la matière d'article

Le facteur 1,023 est une densité. Une fois retirée, il reste de vrais écarts de setpoint.

**Première version : dérivée des setpoints ATI. C'était circulaire** — la densité était
ajustée pour que les majeurs d'ATI tombent à 1,000, puis servait à mesurer les écarts
d'ATI. Corrigé le 02/08/2026, voir l'entrée suivante.

### 2026-08-02 — Étape 5, l'UI

`sources/pdf.ts` est le seul fichier qui connaît le PDF ; les parsers prennent toujours du
texte. Route `POST /api/parse`, page de dépôt, tableau, échelle d'écart.

**L'échelle va de 0,5× à 2×, pas d'une décade.** Sur un axe décadaire, les écarts réels
des éléments majeurs (quelques pour cent) s'écrasent sur la ligne centrale et l'élément
signature ne dit plus rien. Au-delà des bornes, le marqueur est épinglé et signalé comme
épinglé, jamais aplati en silence.

Rendu vérifié sur un vrai rapport : 43 lignes, 10 sur l'échelle, 33 hors échelle avec leur
raison affichée. Les trois `status` se distinguent, l'unité est sur chaque valeur, les
avertissements du parser sont dans la page.

**Les 9 fixtures sans transcription** sont devenues des snapshots de non-régression dans
`fixtures/regression/ati/`. **Ils gèlent le comportement actuel sans le valider.** Seules
les 2 transcriptions à la main disent ce qui est correct.

### 2026-08-02 — Densité calculée, et non plus dérivée

**Calculée depuis l'équation d'état TEOS-10**, via la GSW Oceanographic Toolbox (paquet
Python `gsw` 3.6.23, l'implémentation de référence du groupe TEOS-10) :

```
gsw.rho_t_exact(SA = 35,16504 g/kg, t = 25 °C, p = 0 dbar) = 1023,3436 kg/m³
```

Le même passage reproduit **les quatre exemples publiés** de la page `gsw_rho_t_exact` à
douze chiffres significatifs. C'est ce qui rend la valeur fiable, pas le fait de l'avoir
calculée.

**Pourquoi 25 °C — c'est une décision.** Entre 20 et 25 °C la densité de l'eau de mer
standard bouge de 0,139 %, plus que les écarts que ce fichier sert à mesurer. 25 °C est
retenu parce que **la composition de référence est elle-même définie à 25 °C et 101325 Pa**
(Table D.3) : composition et densité sont ainsi énoncées à la même condition.

**Aucun labo ne précise à quelle température il rapporte ses mg/L** — ni ATI, ni les cinq
autres. Toute valeur par litre hérite donc d'au moins ±0,15 % de ce seul fait.

**La dérivation depuis ATI est conservée comme test de cohérence**, plus comme source :
elle vaut 1,02182, soit une dérive de **0,149 %** contre la valeur physique, sous la
tolérance de 0,5 %. Si elle sort de cette tolérance, soit ATI a changé ses setpoints, soit
le pipeline est cassé.

**Écarts de setpoint ATI recalculés** (`lab-ranges.json` → `setpointDeviations`) :

| | vs eau de mer naturelle | distinguable de zéro ? |
| --- | --- | --- |
| Cl, K, Mg, Ca, Na | −0,30 % à +0,10 % | non |
| Sr | −0,40 % | limite |
| **Br** | **−2,69 %** | oui |
| **F** | **−2,11 %** | oui |
| **B** | **−2,00 %** | oui |
| **S** | **−1,77 %** | oui |

**Ce sont des observations, pas une conclusion.** Aucune intention n'est attribuée à ATI :
un résidu de cette taille s'explique aussi bien par des setpoints calibrés sur les mesures
propres du labo, par la justesse de l'ICP sur ces éléments, par la température de report
inconnue, ou par les arrondis. Chaque valeur porte ±0,15 % de la température plus ~±0,1 %
d'arrondi ATI : en dessous d'environ ±0,3 %, un résidu ne dit rien. À confronter aux cinq
autres labos avant d'en tirer quoi que ce soit.

### 2026-08-02 — Normalisation par la salinité

Voir le piège 6, réécrit. Deux vues, normalisée par défaut. Vérifié sur
`ati-nsw-charge-208` (33,65 PSU, facteur 1,040) : en vue brute les dix majeurs s'alignent
tous vers 0,96 et ne disent rien ; en vue normalisée Cl, Na, Mg, S, Ca, K retombent sur la
ligne centrale et il reste **F, Br, B bas et Sr haut** — de l'information par élément.

Ces quatre-là sont exactement les éléments où le setpoint d'ATI s'écarte de l'eau de mer.

### Angle de l'article — révisé le 02/08/2026

**L'accroche « l'eau de mer naturelle échoue chez deux labos sur trois » ne tient pas.**
Elle a été construite puis abandonnée après avoir calculé les marges :

| | marge |
| --- | --- |
| Ca 418,34 sous le plancher 420 | **0,39 %** |
| Mg 1309 sous le plancher 1320 | **0,83 %** |
| KH 7,54 au-dessus du plafond 7,5 | **0,53 %** |
| Fe 18,79 au-dessus du plafond 0,2 | **×94** |

Trois désaccords sur quatre se jouent **sous 1 %** — sous les ±0,15 % déjà documentés sur
toute valeur par litre, et très probablement sous la dispersion de l'ICP elle-même. Ce ne
sont pas des désaccords de jugement, ce sont des bornes publiées qui passent à un cheveu
les unes des autres.

**L'observation défendable est ailleurs — et il faut la formuler exactement.**

Ce n'est **pas** une critique de la qualité analytique des labos. Une plage comme
1320-1370 mg/L de magnésium chez Triton est une **recommandation d'entretien**, pas une
revendication de résolution instrumentale : Triton ne prétend nulle part mesurer à 1,9 %
près, et personne ne devrait le lui faire dire.

Le problème est celui de la **restitution du résultat** : une plage d'entretien étroite
plus un verdict catégoriel nu (bas / normal / haut) donnent au lecteur un jugement tranché
dont la marge n'est adossée à **aucune précision publiée**. Le verdict rendu à
l'utilisateur bascule sur une marge indistinguable du bruit.

Chiffres : 2 bandes sur 39 ont un côté plus étroit que le plancher de 3 % (Mg chez Triton,
Ca chez Fauna Marin). Pour celles-là, une mesure peut passer de « normal » à « bas » sans
que l'écart soit résoluble.

⚠️ **Correction du 02/08/2026.** J'avais écrit ici « aucun labo ne publie d'incertitude de
mesure ». **C'était faux.** C'était vrai des trois labos examinés à ce moment-là — ATI,
Triton, Fauna Marin — mais Oceamo, qu'on avait reporté, en publie plus que tous les
autres. Un membre du forum l'a signalé, la lecture directe l'a confirmé.

**Formulation corrigée : trois labos sur quatre ne publient aucun chiffre d'incertitude.**
Ni coefficient de variation, ni répétabilité, ni incertitude élargie, ni accréditation
ISO 17025 — voir `lab-ranges.json` → `measurementUncertainty`. Fauna Marin est le plus
explicite, et dans le sens inverse de ce qu'on attendrait : *« nicht auf vorgeschriebene
Standardverfahren nach DIN »*, avec une revendication de « nie dagewesene
Reproduktionsgenauigkeit » sans aucun chiffre.

**Oceamo publie**, par élément et par méthode :

> Mean accuracy @ 1 ppb: 95.61 (±3.69)% (9 Measurements split over 3 days)
> Mean accuracy @ 0.074 ppb: 94.97 (±9.35)% (18 Measurements on 18 consecutive days, CRM data)
>
> — <https://en.oceamo.com/post/wasserwerte/cobalt/>, relevé le 02/08/2026

Plus les limites de détection par méthode et la stabilité de l'analyte en échantillon
stocké. Même structure sur la page sélénium : c'est un gabarit, pas un cas isolé.

**Ça renforce l'angle au lieu de l'affaiblir.** L'absence n'est pas une propriété de la
technique ni du marché : c'est un choix que trois labos font et qu'un quatrième ne fait
pas. La dispersion publiée par Oceamo aux concentrations de travail (±1,3 % à ±3,7 %) est
d'ailleurs cohérente avec le plancher de 3 % sourcé chez EPA.

**Le fer est la seule exception, et le seul cas robuste** : ×94 hors de la bande Fauna
Marin, ×19 au-dessus du plafond Triton, et normal chez ATI. Là, l'écart ne peut pas être
du bruit.

**Seuil de bruit : 3 %, sourcé.** US EPA Method 200.7 rév. 4.4 (1994), §9.3, critère de
contrôle instrumental : *« must verify that the instrument is within ±5% of calibration
with a relative standard deviation <3% from replicate integrations ≥4 »*.

Trois réserves qui doivent voyager avec ce chiffre :
- il vient de **la littérature analytique, pas des labos** — aucun des trois ne publie
  d'incertitude ;
- c'est un critère d'acceptation d'un **instrument se contrôlant sur une solution étalon
  propre**, pas la précision d'un échantillon réel ;
- **la matrice est fausse** : l'étude de validation portait sur eau réactif, eau potable,
  eau de surface et effluents industriels. Pas d'eau de mer. Une matrice à 35 g/L de sel
  est plus dure, donc la vraie valeur est pire que 3 %, pas meilleure.

C'est donc un **plancher** : sous 3 % c'est certainement du bruit ; au-dessus, ce n'est
pas automatiquement du signal.

⚠️ Le chiffre « quelques pour cent pour l'ICP sur le calcium », avancé plus tôt dans ce
projet, n'a **aucune source**. Ne pas le reprendre.

### Hypothèse à vérifier — l'écart n'apparaît qu'en changeant de référence

Un rapport ATI mesuré contre les cibles d'ATI est conforme **par construction**. Le portail
du labo ne peut pas montrer autre chose : il compare vos valeurs à ses propres seuils.

L'hypothèse du produit est que l'écart réel n'apparaît qu'en changeant de référence — en
confrontant la mesure à l'eau de mer naturelle sourcée, et les cibles des labos entre
elles. Le cas F / Br / B / S en est la première trace : conforme chez ATI, écarté de l'eau
de mer.

**Ce n'est pas un résultat.** Un seul labo et un seul échantillon ne le démontrent pas.
Deux choses le testeraient :
- les mêmes éléments s'écartent-ils chez plusieurs labos, ou chacun a-t-il ses propres
  écarts ?
- un même échantillon envoyé à plusieurs labos donne-t-il des écarts cohérents ?

**État avec trois labos (02/08/2026) — le brome, sans conclure.** Composition de
référence 68,9 mg/L ; ATI 67 (bande 54-80) ; Triton ~62 ; Fauna Marin 60-70. Les trois
valeurs centrales sont **au niveau ou en dessous** de la référence, mais la fourchette de
Fauna Marin la chevauche par le haut — ce n'est donc pas une convergence nette, seulement
trois chiffres qui penchent du même côté.

**Les explications concurrentes restent indépartageables** avec ces données : calibration
de l'ICP sur le brome, choix de cible délibéré, ou base de référence différente de celle
de Millero et al. Aucune n'est privilégiée. Ce qui trancherait : un même échantillon
envoyé aux trois, ou la base de référence que chaque labo dit utiliser.

Même remarque de méthode que pour les écarts de setpoint : sous ±0,3 % un résidu ne dit
rien, et une direction partagée par trois chiffres n'est pas une cause.

**Console vérifiée** par rechargement sur onglet neuf, serveur redémarré et `.next` vidé :
zéro erreur. Les entrées `SCALE_DECADES` étaient bien un buffer périmé.

### 2026-08-05 — Données de précision Oceamo (PÉRIMÉ — voir l'entrée du même jour plus bas)

> **Cette entrée a été écrite avant que le PDF ne soit fourni.** Elle concluait que la couverture
> était nulle pour les majeurs. Le PDF a depuis été lu en entier : voir « Le PDF Oceamo 2023, lu en
> entier » en fin de journal. Conservée pour la trace, pas pour être citée.

### 2026-08-05 — Données de précision Oceamo : la source annoncée est illisible (état de ce moment-là)

Une source pointée : un fil Reef2Reef où Oceamo poste un PDF complet d'exactitude et de
précision (échantillons de contrôle à 3 concentrations, triplicat sur 3 jours, CRM).

**Le fil renvoie HTTP 403.** Anti-bot. Pas de contournement — règle du projet. Les chiffres
du nickel cités depuis ce fil (101,70 ±3,32 % @ 1 ppb, etc.) **ne sont enregistrés nulle
part** : Oceamo n'a pas de page nickel sur son propre site (404), donc ils n'ont aucune
source lisible ici. Ils figurent dans le log de recherche comme description d'une piste non
lue, pas comme donnée.

**Ce qui a été lu, sur le site d'Oceamo, en texte brut de page :** cobalt et sélénium,
7 entrées, toutes ICP-MS à 1-10 ppb. Enregistrées dans `precisionData`.

**La limite importante, demandée explicitement :** les majeurs ne sont pas couverts.
Vérifié en direct — `/post/wasserwerte/{calcium,magnesium,potassium,sodium,strontium,`
`nickel}/` renvoient tous 404, sur le glossaire anglais comme allemand. Ce n'est donc plus
« inconnu » comme le disait la note précédente : **Oceamo ne publie de dispersion pour aucun
élément que cette comparaison utilise.**

**Nuance de la table « ce qui n'est pas publié »** : Oceamo passe de « aucune donnée
d'incertitude » à « publie exactitude et précision sur échantillons de contrôle et CRM,
hors rapport client ». Précision typique de la méthode, pas barre d'erreur par résultat.

**EPA 200.7 rétrogradé** en repli, marqué `borrowed: true` et `role: 'fallback'`, avec un
`noiseThreshold.preferenceOrder` qui fait passer une dispersion par élément devant lui.
La préférence ne se déclenche pour aucun élément du tableau : transférer ±1,85 % sur le
nickel à 10 ppb vers le calcium à 400 mg/L serait inventer un chiffre. Le générateur
imprime maintenant d'où vient le seuil au lieu de le présenter comme acquis.

**Correction de cadrage.** La conclusion « Oceamo publie une incertitude » n'était pas
nouvelle : elle avait déjà été établie et corrigée le 02/08. Ce qui est nouveau ici, c'est
la couverture — et elle est négative.

### 2026-08-05 — Un « test ICP » est un composite : le champ `measurementFamily`

Point soulevé par un membre du forum, et il invalide une partie de l'analyse : un test ICP
commercial n'est pas une mesure, c'est un assemblage d'instruments.

**Source directe** — Oceamo est le **seul des six labos** à publier la répartition par
paramètre (<https://en.oceamo.com/product-page/oceamo-icp-ms-meerwasseranalyse/>, lu en
brut le 05/08/2026) :

```
ICP-MS:      Mg, Ca, K, B, Sr, Li, Si, I, Ba, Mo, Ni, Mn, Cr, Co, Fe, Cu, V, Zn, Sn, P,
             Al, Sb, Pb, Cd, Ti, Hg, As, Rb, La, U, Ti, Cs, Ga, Ru, Th, Te, Nd, W
IC:          Na, K, Mg, Ca, Nitrat, Fluorid, Sulfat, Nitrit, Bromid, Chlorid
Titrimetric: KH
Other:       Conductivity (salinity), phosphate, SAK254
```

**`measurementFamily` ajouté au registre canonique**, par défaut `unknown`. Table de
preuves générée dans `src/lib/data/measurement-families.json` (une seule source de vérité,
lue par le registre TS et par le générateur d'article — deux copies auraient divergé).

**Pourquoi beaucoup restent `unknown` :** les labos ne documentent généralement pas la
méthode par paramètre. ATI, Triton, Fauna Marin et Reef Labs vendent « ICP » comme nom de
produit et ne disent jamais, ligne par ligne, ce qui a mesuré quoi. Une famille qui semble
évidente reste une supposition. Répartition actuelle sur 50 paramètres : 31 `icp`,
6 `ion-chromatography`, 1 `titration`, 1 `physical`, 1 `colorimetric-or-other`,
**10 `unknown`**.

**Trois écarts par rapport à ce qui était demandé, tous dictés par la source :**
- Le nitrate n'est **pas** colorimétrique chez Oceamo, il est sur le chromatographe.
  Famille `ion-chromatography`, pas `colorimetric-or-other`. Une cinquième famille a donc
  été ajoutée : l'IC n'est ni de l'ICP ni de la photométrie.
- **Ca, Mg et K restent `unknown`** : la seule page qui documente les méthodes les range
  sous *deux* rubriques à la fois (ICP-MS et IC). Contradiction enregistrée (`conflict`),
  pas arbitrée.
- **Cl, Na, Br, S, F sortent de la famille ICP.** Cinq des dix éléments conservatifs qui
  servent à la normalisation par la salinité sont sur un chromatographe chez le seul labo
  qui le documente. La normalisation elle-même reste valable — c'est une règle de chimie,
  pas de méthode — mais aucun raisonnement sur la dispersion ne traverse cette frontière.

**Ce que la séparation détruit.** Toutes les bandes plus étroites que le plancher de bruit
de 3 % étaient des paramètres non-ICP : Mg/Triton 1,9 %, Ca/Fauna Marin 2,3 %, salinité
3,1 %. Une fois les familles séparées, la table ICP compte **0 bande sur 18** sous le
plancher, et la plus étroite est Mo/Fauna Marin à 9,1 %. L'accroche « des bandes plus fines
que ce que l'instrument peut résoudre » ne tenait que par le mélange des familles.
Idem côté désaccords : KH, Mg et Ca ne sont plus comptés ni comme bruit ni comme
résultats — ils sont **injugeables**, troisième issue distincte des deux autres.

**Nickel Oceamo** enregistré dans `precisionData` : 4 entrées ICP-MS (1/5/10 ppb + CRM
1,04 ppb), `readDirectly: false`, `readBy: "read by user, not by agent"`, source = le fil
R2R que cet agent ne peut pas lire (403). Ne change pas la couverture : traces en ICP-MS
1-10 ppb, toujours `majorElementsCovered: false`.

### 2026-08-05 — Le PDF Oceamo 2023, lu en entier. Le seuil emprunté est retiré.

**Ce qui remplace tout ce qui précède sur la précision.** Le PDF `PAC_2023` (49 pages, une
page par paramètre) a été fourni directement — R2R renvoie toujours 403, donc il n'a pas pu
être récupéré ici, mais il a été **parsé localement**, pas transcrit à la main.
`scripts/extract-oceamo-precision.mjs` produit
`src/lib/data/oceamo-precision-2023.json` : **49 paramètres, 145 niveaux**, chacun avec
méthode, niveau, exactitude moyenne, dispersion, n et durée. Le PDF **n'est pas commité**
(pièce jointe de forum) et est ajouté au `.gitignore`.

L'extracteur refuse d'écrire si une seule ligne ne matche pas — il a d'ailleurs échoué au
premier passage sur deux lignes CRM coupées en fin de page (plomb, cadmium), corrigé par un
recollage sur parenthèses non fermées plutôt qu'en relâchant le motif.

**Vérification croisée des chiffres transmis :** les 19 dispersions citées correspondent
exactement au PDF. Aucune correction à faire de ce côté.

**1. Couverture — presque totale, une exception.** `majorElementsCovered` reste **false**,
et pour une seule raison : **le chlorure n'est pas dans le document**. Bromure, fluorure et
sulfate y sont, donc ce n'est pas un trou dans la série anionique — c'est le chlorure
précisément, l'ion le plus abondant de l'eau de mer, qui n'a aucune dispersion publiée. Dix
majeurs sur onze sont couverts. Le champ garde la valeur calculée plutôt qu'un `true`
approximatif, avec `majorsNotCovered: ['Cl']` et une note pour que `false` ne se lise pas
« aucun ».

**2. EPA 200.7 retiré comme référence.** Le seuil est désormais **par élément et par
niveau**, interpolé entre les niveaux publiés qui encadrent la valeur mesurée, et *clampé*
(jamais extrapolé) hors de la plage — sous le niveau le plus bas la dispersion réelle est
pire que la publiée, ce qui est marqué comme sous-estimation connue. L'EPA ne subsiste que
comme repli pour les paramètres non couverts, toujours marqué emprunté.

**3. Les trois issues, recalculées sur les vraies données.**

| | marge | dispersion applicable | rapport | issue |
| --- | --- | --- | --- | --- |
| Ca | 0,39 % | ±0,70 % (interpolé 400→550 ppm) | 0,56× | **dans le bruit** |
| KH | 0,53 % | ±0,48 % (interpolé 7→10 dKH) | 1,11× | **hors du bruit, de justesse** |
| Mg | 0,83 % | ±0,61 % (interpolé 1250→1600 ppm) | 1,36× | **hors du bruit** |

**Écart avec le chiffre annoncé pour KH.** Le ±0,52 % cité est la valeur publiée **à
10 dKH**, alors que la mesure est à 7,54 dKH. Interpolé entre 7 (±0,47 %) et 10 (±0,52 %),
le chiffre applicable est ±0,48 %, et KH sort du bruit au lieu d'être « à la limite ». Les
deux lectures défendables — niveau le plus proche et interpolation — donnent la même issue.
Mais le rapport est de 1,11 : le générateur imprime maintenant ce rapport partout, parce
que « hors du bruit » à 1,11× et « hors du bruit » à 8769× ne sont pas la même affirmation.

**4. La dépendance au niveau existe, mais ce n'est pas un seul motif.** Trois éléments
(I, Co, Fe) chutent fortement quand la concentration monte — Fe d'un facteur 7,9 entre 1 et
10 ppb, la forme attendue près d'une limite de détection. Mais quatre (Ni, K, Ca, Mg) sont
**au pire au milieu de leur plage publiée**, pas en bas. Aucune histoire « la précision
s'améliore avec la concentration » n'explique ça ; la forme est enregistrée, pas
interprétée. Conséquence de méthode : interpoler depuis la valeur mesurée est correct pour
les deux formes, prendre le chiffre du bas de plage comme pire cas ne l'est que pour la
première.

**5. Les biais systématiques sont eux aussi dépendants du niveau, et peuvent changer de
signe.** Le plomb lit **90 % à 1-10 ppb et 115 % sur CRM à 0,098 ppb** — bas aux niveaux de
travail, haut près de la limite de détection. Le thorium lit 81 % à 0,33 ppb mais 91-92 % à
1,67 et 3,34 ppb. Un chiffre de biais unique par élément serait donc faux à un bout, comme
une dispersion unique. Stocké séparément de la dispersion, et jamais versé dans un seuil de
bruit : un seuil demande « cet écart est-il résolvable », un biais demande « ce nombre
est-il au bon endroit ».

**6. Méthodes — les 49 paramètres du PDF font autorité** et remplacent la page produit
(qui rangeait Ca, Mg et K sous deux instruments à la fois). Répartition : 38 ICP-MS,
9 chromatographie ionique (Br, Ca, F, K, Mg, Na, NO2, NO3, S), 1 titrage (KH),
1 photométrie UV/VIS (PO4). Restent `unknown` les paramètres qu'Oceamo ne mesure pas du
tout (Ag, Ge, Nb, Zr…), ce qui est correct : personne ne documente leur méthode.

**Réserve maintenue.** Le PDF écrit « moyenne (±X)% » sans jamais dire si X est un
écart-type, une erreur standard ou une étendue. `dispersionType: 'unspecified'` partout,
aucun intervalle de confiance nulle part, et la réserve est imprimée dans la sortie
publiable.

### 2026-08-05 — Piège permanent : un poids sur un conservatif dépend de la vue

**Ce n'est pas un incident, c'est une propriété du produit.** Tout élément conservatif est
multiplié par le facteur de salinité en vue normalisée. Son écart à l'eau de mer, et donc
son poids, change avec la vue — parfois d'un facteur supérieur à 2, **et dans les deux
sens**.

Sur `ati-absolute-ocean-charge-2` (salinité 35,25 PSU, facteur 35/35,25 = 0,992908) :

| | vue normalisée | vue brute |
| --- | --- | --- |
| **Mg** | **2,18×** | 1,07× |
| **S** | 0,46× | **2,44×** |
| Ca | 0,23× | 1,28× |
| Na | 0,20× | 0,56× |
| Br | 0,62× | 0,14× |

Mg et S sont exactement symétriques : chacun est « un résultat » dans une vue et « du
bruit » dans l'autre. **Aucun poids sur un élément conservatif ne doit être cité sans dire
quelle vue l'a produit.** Un screenshot du tableau sans le bandeau de vue est
ininterprétable.

**Correctifs appliqués le 05/08/2026 :**

1. **Le poids suit la vue.** `weightForView(row, view)` et `dispersionForView(row, view)`
   remplacent les champs pré-calculés `row.dispersion` / `row.deviationWeight`. La
   dispersion est interpolée depuis la valeur **affichée**, pas depuis la valeur brute —
   avant, le numérateur venait d'une vue et le dénominateur de l'autre. Effet de bord :
   le Mg passe de 2,22× à **2,18×**, parce que la dispersion est maintenant interpolée à
   1295,7 mg/L et non à 1305.
2. **L'en-tête suit la vue** : « Measured » en vue brute, « Normalised to 35 PSU » en vue
   normalisée. Avant, l'en-tête disait « Measured » au-dessus de valeurs rescalées.
3. **Part de salinité affichée par ligne conservative.**
4. **Sensibilité à la salinité** affichée sous la vue normalisée.

**Bug trouvé en implémentant le point 3.** Exprimer la correction comme « part de l'écart »
donne des valeurs > 100 % dès que la correction rapproche la valeur de l'eau de mer au lieu
de l'en éloigner : Ca 444 %, S 436 %, Na 377 %, K 282 % sur cette fixture — quatre éléments
sur neuf. La décomposition « part de salinité + part de l'élément » **n'est pas valide en
général** : la correction peut réduire l'écart. Remplacé par les deux écarts, toujours
définis — `0,66 % non rescalé → 1,37 % rescalé` — et le ratio n'est fourni que lorsqu'il
est défini (correction élargissante, sans franchissement de l'eau de mer).

**Sensibilité du résultat Mg.** À ±0,25 PSU sur la salinité, le poids normalisé va de
**1,07× à 3,25×**. Il ne descend pas sous 1×, mais le bas de la plage tombe exactement sur
la dispersion. Aucun labo ne publie d'incertitude sur la salinité — c'est le seul paramètre
pour lequel même Oceamo n'en publie pas — donc ce facteur n'a **aucune marge connue** et
tous les poids conservatifs en héritent. Affiché comme sensibilité, jamais comme intervalle
de confiance.

### 2026-08-24 — Le poids divisait deux pourcentages de bases différentes

**Point soulevé par Lasse sur Reef2Reef le 08/08/2026**, contre les chiffres de dispersion
cités le 07 : *« you have to recalculate in real figures not use the percentage »*. Vérifié,
il a raison, et ce n'était pas une question de présentation.

`deviationWeight` faisait `|ratio - 1| × 100 / dispersionPercent`. L'écart est un
pourcentage **de la référence**, la dispersion est un pourcentage **de la lecture**. Diviser
l'un par l'autre ne tombe juste que tant que les deux dénominateurs sont proches, c'est-à-dire
tant que la lecture est près de la référence. Algébriquement, le quotient vaut le vrai
chiffre **multiplié par le ratio lui-même**.

**Où ça se voyait, et où ça ne se voyait pas :**

| | méthode % | base absolue | écart |
| --- | --- | --- | --- |
| Ca 418,34 sous le plancher 420 | 0,56× | 0,57× | 0,4 % |
| KH 7,54 au-dessus du plafond 7,5 | 1,11× | 1,11× | 0,5 % |
| Mg 1309 sous le plancher 1320 | 1,37× | 1,38× | 0,8 % |
| **Fe 18,79 contre le 0,2 de Fauna Marin** | **8769×** | **93×** | **×94** |

Sous 1 % sur les trois conclusions publiées, qui tiennent donc toutes. Facteur 94 sur le
fer — le seul résultat robuste du fil. Le bug était invisible exactement partout où il ne
comptait pas.

**Deux corrections, la même arithmétique des deux côtés :**
1. `deviationWeight` ([dispersion.mjs](src/lib/elements/dispersion.mjs)) divise désormais
   aussi par le ratio. Effet dans l'app : quasi nul, parce que `nswValue` ne couvre que les
   10 solutés de la Reference Composition, tous à ratio ≈ 1. Mg passe de 2,18× à 2,21×.
2. `marginInDispersions` + `worstInDispersions`
   ([build-comparison-table.mjs](scripts/build-comparison-table.mjs)) remplacent
   `marginPercent / threshold.percent` à **tous** les points de décision : verdict par
   ligne, `verdictOn`, `describe`, le contrôle de fragilité et la liste « barely ».
   `edgeCrossed` est extrait pour que le bord publié soit disponible sans le recalculer.

**Le fer n'a jamais eu de poids dans l'app**, et c'est un piège à connaître : `Fe` est dans
`unsourced`, sa valeur 0,057 µg/L est rangée dans `orderOfMagnitude` et n'est délibérément
pas une référence. La ligne est donc hors échelle (`no-seawater-reference`). Le 8769×
venait du **générateur**, qui compare aux bords de bande publiés, pas à l'eau de mer.

**Propriété nouvelle à ne pas perdre : la statistique sature.** Loin de la référence,
l'écart devient la lecture, donc le résultat converge vers `100 / dispersionPercent` — 94×
pour le fer à 1,06 %, que la lecture soit à 18 ou à 180 µg/L. Elle répond « est-ce du
bruit » et rien de plus. Ce n'est pas une distance. Test dédié dans `dispersion.test.ts`.

**Réserve ajoutée au passage.** Les 1,06 % du fer sont la dispersion publiée à 10 ppb ; la
lecture est à 18,79, donc au-dessus de tout niveau publié. `dispersionFor` le signalait déjà
(`isBound`), mais le chiffre avait été cité sans la réserve dans le fil. Corrigé dans la
réponse publiée le 24/08.

263 tests passent, `tsc --noEmit` propre, générateur ré-exécuté.

### 2026-08-29 — Politique de preuve stricte après la discussion Reef2Reef

La logique précédente associait encore des dispersions Oceamo à des lectures ATI et
interpolait entre les concentrations publiées. Même correctement attribuée, cette pratique
créait un chiffre que la source n'avait pas publié et transférait une caractérisation entre
laboratoires. Elle est retirée.

Règle actuelle, commune au code et à l'interface : une dispersion n'est utilisable que pour
le **même laboratoire**, la **même méthode** et la **concentration exacte publiée**. Entre
deux niveaux, au-dessous ou au-dessus, `dispersionFor` conserve le contexte mais renvoie
`percent: null`. Aucun seuil emprunté ne remplit un manque et aucune distance numérique ne
devient une recommandation de dosage.

Conséquence assumée pour la v0 : ATI est le seul format de rapport pris en charge et aucune
série de précision ATI n'est chargée. L'outil affiche donc les distances sourcées à l'eau de
mer naturelle, mais ne prétend pas décider si ATI peut les résoudre. La matrice publique de
preuves rend cette limite visible avant et après le dépôt d'un rapport.

### 2026-08-30 — Contraintes de publication Reef2Reef

Les conditions officielles et les deux fils épinglés du sous-forum Experiments and Research
ont été relus dans la session Chrome connectée. La stratégie de publication doit maintenant
respecter trois contraintes supplémentaires :

- Reef2Reef autorise l'IA pour la grammaire, l'orthographe, la mise en forme et la structure,
  mais interdit les messages principalement ou entièrement générés par IA. Le contenu doit
  donc venir de Pomma dans ses propres mots, puis être vérifié et édité, avec divulgation de
  l'assistance ; aucune faute artificielle ne doit servir à la masquer.
- Le forum interdit l'usage à des fins de gain commercial et encadre les liens vers un site
  dans lequel le membre a un intérêt commercial. Comme la monétisation est envisagée, aucun
  lien public vers l'outil ne sera posté sans clarification préalable d'un modérateur.
- Le sous-forum Experiments and Research n'accueille pas une annonce produit. Un nouveau fil
  doit être une expérience réelle ou proposée, avec titre, hypothèse, description,
  motivation, protocole ouvert à la critique, mises à jour, puis résultats et conclusion.

Sources : <https://www.reef2reef.com/help/terms/>,
<https://www.reef2reef.com/threads/threads-suited-to-this-forum.963660/> et
<https://www.reef2reef.com/threads/guidelines-for-posting-experiments-research-threads-in-this-forum.886739/>.

### 2026-08-31 — Retour bêta volontaire et sans contenu du rapport

Une relance courte a été envoyée à l'administrateur Reef2Reef **revhtree** le 30 août dans
la conversation privée déjà ouverte. Elle présente l'alpha ATI comme gratuite, sans compte,
paiement ni collecte d'adresse, puis demande si un lien de test limité est autorisé. Aucune
réponse le 31 août. La version envoyée ne mentionne pas une monétisation future : une
éventuelle autorisation ne vaudra donc que pour l'alpha gratuite.

Pendant l'attente, la page de résultat a reçu un bouton **Copy anonymous test summary**.
Le résumé contient uniquement : laboratoire, type d'eau, présence ou absence d'une
salinité, nombre de lignes, statuts de mesure, couverture de la référence, disponibilité de
la normalisation, nombre d'avertissements et trois questions de retour. Aucun envoi n'est
automatique.

La fonction `buildBetaSummary` ne reçoit volontairement ni nom de fichier, ni identité, ni
identifiant de rapport/soumission, ni date, ni valeur mesurée. Cette restriction par le type
d'entrée empêche une future modification de l'interface de les copier par accident. Deux
tests dédiés portent le total à **265 tests dans 15 fichiers** ; typecheck, lint et build de
production passent.

### 2026-12-03 — Publication du dépôt, et le PDF qui portait un nom

Le dépôt est public : <https://github.com/Thomasbonh/reef-icp>, relié au projet Vercel
`reef-icp` (push sur `main` = déploiement). L'historique repart d'un commit unique ; les 25
commits d'origine restent en local sur `full-history`, qui ne doit pas être poussée.

`PUBLISH-CHECKLIST.md` demandait une réécriture d'historique avec `git filter-repo` pour
trois raisons : le PDF Oceamo nommant un client, l'ancienne identité d'auteur sur 24
commits, et la même adresse dans le contenu de `report-reader.tsx`. Repartir de zéro règle
les trois d'un coup, sans filter-repo. Vérifié sur l'arbre publié, pas supposé : aucun
commit ni blob public ne porte l'ancienne adresse, l'identité est `reeficps`, et le PDF
Oceamo est absent.

Restait le point que la checklist laissait « à décider » : les rapports de génération A
portent une ligne `Benutzer:` avec un nom. Les `.txt` sont caviardés depuis longtemps, mais
`ati-absolute-ocean-charge-5.pdf` portait le nom en clair — et il faisait partie des deux
PDF conservés pour `sources/pdf.test.ts`. Il est parti en public environ vingt minutes
avant d'être retiré.

**Décision :** ce PDF n'est plus redistribué. Il reste en local, il est dans `.gitignore`,
et le test de comparaison d'extraction filtre maintenant sur l'existence du fichier — les
265 tests passent avec, et le test couvre une génération au lieu de deux sans. L'autre PDF
conservé, `ati-nsw-charge-208.pdf`, est de génération B et ne porte aucune ligne
`Benutzer:` : vérifié en extrayant son texte.

Le blob reste joignable par son SHA dans l'historique GitHub tant qu'aucun force-push n'est
fait. Le principe retenu : qu'ATI publie un document ne donne pas à ce dépôt une raison de
republier le nom de quelqu'un avec.
