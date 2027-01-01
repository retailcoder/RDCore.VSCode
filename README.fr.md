# RDCore.VSCode
<sup>_This document is available in [English](./README.md)_</sup>

![VIVAT CUCUMIS](./assets/vivat-cucumis-stonecore.png)
<h6 align='center'>V I V A T ❤️ C U C U M I S ™</h6>
<p align='center'><small><a href='https://rubberduckvba.ca'>rubberduckvba.ca</a></small></p>
<hr/>

## Aperçu

Ce dépôt contient **RDCore pour VS Code**, l'extension qui amène le serveur de langage et l'adaptateur de débogage d'une plateforme [RDCore](https://github.com/rubberduck-vba/RDCore) dans Visual Studio Code.

L'extension est un simple client de la plateforme : elle parle les protocoles standard Language Server Protocol 3.17 et Debug Adapter Protocol à une plateforme que vous installez vous-même, et ce qu'elle affiche vient de la plateforme. Elle se situe entre l'interpréteur de commandes de RDCore (`rdc`), qui exécute du code à une invite, et l'[add-in pour HexIDE](https://github.com/rubberduck-vba/RDCore.HexIDE), qui ajoute des fonctionnalités propres à son hôte.

La plateforme elle-même, incluant le runtime RD-VBA, se trouve dans le dépôt [RDCore](https://github.com/rubberduck-vba/RDCore) et s'exécute dans des processus distincts.

[![Build and Test](https://github.com/rubberduck-vba/RDCore.VSCode/actions/workflows/build.yml/badge.svg)](https://github.com/rubberduck-vba/RDCore.VSCode/actions/workflows/build.yml)
[![Coverage](https://img.shields.io/endpoint?url=https://raw.githubusercontent.com/rubberduck-vba/RDCore.VSCode/badges/coverage.json)](https://github.com/rubberduck-vba/RDCore.VSCode/actions/workflows/build.yml)

### Ce que vous obtenez

Le serveur de langage dessert les modules des projets RD-VBA et VB6 : `.bas`, `.cls`, `.frm`, `.ctl`, `.pag`, `.dob`, `.doccls` et `.rdform`. Il dessert aussi les scripts VBScript (`.vbs`), qui s'ouvrent comme du VBScript.

| Domaine | Ce que VS Code affiche |
|---|---|
| Édition | Complétion, aide sur la signature, survol, indicateurs incrustés, mise en forme, repli, édition liée d'un nom local |
| Navigation | Go to Definition, Declaration et Implementation, Find References, symboles du document et de l'espace de travail, hiérarchies d'appels et de types |
| Analyse | Diagnostics avec actions de code (correctifs rapides et refactorisations), lentilles de code, coloration sémantique |
| Refactorisation | Renommage selon les liaisons, et les refactorisations de la plateforme en actions de code |
| Débogage | Exécution ou débogage du programme de l'espace de travail, points d'arrêt et points d'arrêt conditionnels, pas à pas, valeurs en ligne, console de débogage |
| Formulaires | Un concepteur pour le `.xaml` d'un formulaire RDForms, à côté de son texte : voir [Concevoir un formulaire](#concevoir-un-formulaire) |
| Outils pour l'assistant | Les outils de RDCore pour un assistant en mode agent, comme GitHub Copilot : diagnostics, symboles, définitions, références, correctifs et renommage |

La coloration vient des jetons sémantiques du serveur de langage. En dessous, une petite grammaire TextMate marque les chaînes et les commentaires et rien d'autre : elle les colore avant que le serveur réponde, et indique à VS Code de ne pas fermer automatiquement un guillemet, une parenthèse ou un crochet tapé à l'intérieur.

## Installation

L'extension est publiée en [préversions](https://github.com/rubberduck-vba/RDCore.VSCode/releases) **alpha**, pour évaluation.

### Prérequis

- **Une plateforme RDCore :** une version des [publications de RDCore](https://github.com/rubberduck-vba/RDCore/releases), comme la [v0.2.5-alpha](https://github.com/rubberduck-vba/RDCore/releases/tag/v0.2.5-alpha) ou une version ultérieure, ou une plateforme que vous avez compilée à partir des sources. Avec une version antérieure, VS Code peut démarrer sans la complétion, le survol, la coloration sémantique et les autres fonctionnalités du serveur. La page [Démarrer avec RDCore](https://rubberduck-vba.github.io/RDCore/getting-started.fr.html) explique comment en obtenir une.
- **L'environnement d'exécution .NET dont cette plateforme a besoin :** [.NET 11](https://dotnet.microsoft.com/download/dotnet/11.0) pour la v0.2.5-alpha.
- **Visual Studio Code** 1.146 ou une version ultérieure.

### Installer l'extension

Téléchargez le fichier `.vsix` de l'extension, `rdcore-vscode.vsix`, depuis les [publications](https://github.com/rubberduck-vba/RDCore.VSCode/releases). Le fichier `SHA256SUMS` qui l'accompagne permet de vérifier le téléchargement. Les noms de fichiers sont les mêmes à chaque version : téléchargez dans un dossier vide.

Ensuite, dans VS Code, lancez **Extensions: Install from VSIX...** depuis la palette de commandes et choisissez le fichier, ou exécutez ceci dans le dossier où vous l'avez téléchargé :

```powershell
code --install-extension rdcore-vscode.vsix
```

VS Code affiche la version de l'extension sans le suffixe de la publication : `0.1.1` pour `0.1.1-alpha`. [Compiler à partir des sources](#compiler-à-partir-des-sources) explique comment produire le `.vsix` vous-même.

## Paramètres

| Paramètre | Valeur |
|---|---|
| `rdcore.platformRoot` | La racine de la plateforme : le dossier du manifeste `rdcore.json` de la plateforme. Obligatoire. |
| `rdcore.trace.server` | `off` (par défaut), `messages` ou `verbose` : trace le protocole dans le canal de sortie **RDCore**. |

La racine de la plateforme est le dossier d'une archive de publication extraite, une version installée par `rdc install` (`RDCore/Platform/versions/<version>/` dans votre dossier de données d'application locales), ou le dossier `artifacts/rdcore-dev` d'une plateforme que vous avez compilée :

```json
{
  "rdcore.platformRoot": "C:\\Dev\\RDCore\\artifacts\\rdcore-dev"
}
```

Quand le paramètre est absent, ou que le dossier n'est pas une plateforme, l'extension le dit, avec un bouton qui ouvre le paramètre. Un changement du paramètre redémarre le serveur de langage, et la commande **RDCore: Restart the Language Server** le redémarre en tout temps.

Les paramètres de la plateforme sont aussi dans les paramètres de VS Code, sous **RDCore**, en catégories : Serveur, Mise en forme, Analyse, Indications dans le code, et Diagnostics pour l'extension de diagnostics. Un changement s'applique tout de suite, sans redémarrage, et la plateforme ne lit que ce que vous avez réglé : un paramètre que vous laissez tel quel garde la valeur de la plateforme. Les paramètres d'un dossier l'emportent sur ceux de l'espace de travail, qui l'emportent sur les vôtres. Les correctifs rapides qui désactivent un diagnostic ajoutent son code à `rdcore.analysis.disabledDiagnostics`, dans vos paramètres ou dans ceux de l'espace de travail.

Pour le VBA et le VBScript, l'extension règle aussi la valeur par défaut de quelques paramètres de VS Code :

| Paramètre | Défaut pour VBA et VBScript | Effet |
|---|---|---|
| `editor.formatOnType` | `true` | La touche Entrée est transmise au serveur de langage, qui met en forme pendant la frappe. |
| `editor.autoClosingOvertype` | `always` | Taper le guillemet, la parenthèse ou le crochet fermant qui suit déjà le curseur passe par-dessus, peu importe qui l'a tapé. |
| `editor.autoClosingDelete` | `always` | La touche Retour arrière dans une paire vide efface les deux caractères, peu importe qui les a tapés. |
| `editor.quickSuggestions` | `offWhenInlineCompletions` dans le code, les commentaires et les chaînes (le défaut de VS Code pour le code) | Les suggestions s'ouvrent pendant la frappe, dans les commentaires aussi, où les annotations sont complétées. |
| `files.autoGuessEncoding`, `files.candidateGuessEncodings` | `true`, et `utf8` puis `windows1252` | VS Code devine, à partir des 64 premiers Ko, si un module est en UTF-8 ou en Windows-1252 (ce qu'écrivent l'IDE de Visual Basic 6.0 et Excel dans les langues occidentales), et l'enregistre dans l'encodage où il l'a ouvert. Un module sans lettre accentuée s'ouvre en UTF-8. |

Ces valeurs par défaut l'emportent sur les mêmes paramètres réglés pour tous les langages. Pour en changer une, réglez le paramètre pour le langage dans vos paramètres :

```json
{
  "[vba]": { "editor.formatOnType": false },
  "[vbscript]": { "editor.formatOnType": false }
}
```

Si vos fichiers sont dans un autre encodage, `files.encoding` ne suffit plus à le choisir, parce que l'encodage deviné l'emporte. Quand vos paramètres choisissent un autre encodage, l'extension vous le signale et vous propose de le garder. Pour le faire vous-même, réglez `files.autoGuessEncoding` à `false` pour `[vba]` et `[vbscript]`, puis fermez et rouvrez les fichiers ouverts.

## Ouvrir un espace de travail

Ouvrez le dossier d'un projet RDCore : le dossier qui contient le fichier `.rdproj`. L'extension démarre quand le dossier ou l'un de ses sous-dossiers en contient un, ou quand vous ouvrez un module. Elle ouvre le dossier du premier `.rdproj` qu'elle trouve, dans le dossier ouvert ou jusqu'à quatre niveaux plus bas, comme espace de travail de la plateforme.

Un module que vous ouvrez hors du dossier, et un fichier sans titre dont le langage est VBA ou VBScript, sont servis aussi, chacun comme un projet à part : ils ont les diagnostics, la complétion et les autres fonctionnalités d'un module du projet, avec RDCore [v0.3.3-alpha](https://github.com/rubberduck-vba/RDCore/releases/tag/v0.3.3-alpha) ou une version ultérieure.

L'extension ouvre les fichiers `.bas` et `.cls` comme du VBA et les fichiers `.vbs` comme du VBScript (`files.associations`), parce que les langages Visual Basic et TeX intégrés à VS Code les revendiquent aussi. Une autre extension peut revendiquer l'extension de fichier d'un module, et le module s'ouvre alors dans le langage de cette extension. Le serveur de langage le sert quand même, d'après son fichier, et les fonctionnalités de l'autre extension s'y appliquent aussi. Pour l'ouvrir comme du VBA, choisissez **VBA** dans l'indicateur de langage de la barre d'état, ou ajoutez l'association à vos paramètres :

```json
{
  "files.associations": { "*.bas": "vba" }
}
```

Un module de classe ou de formulaire s'ouvre avec son en-tête replié : sa ligne `VERSION`, son bloc de concepteur et ses lignes `Attribute` de tête. VS Code affiche la première ligne de l'en-tête suivie de « … ». L'extension règle `editor.foldingImportsByDefault` pour le VBA; réglez-le à `false` dans vos paramètres pour ouvrir les modules dépliés.

## Concevoir un formulaire

Un formulaire RDForms est fait de deux fichiers côte à côte : un module `.rdform` et un document `.xaml`. Pour ouvrir le document dans le concepteur, utilisez le bouton **Ouvrir le concepteur de formulaires** dans la barre de titre de l'un ou l'autre, la commande **RDCore: Ouvrir le concepteur de formulaires**, ou **Reopen Editor With...** sur le `.xaml`. Un fichier `.xaml` s'ouvre toujours comme du texte, car d'autres cadres d'applications utilisent aussi cette extension.

La plateforme dessine le formulaire : l'image montre donc les contrôles comme RDForms les dessine. Aucun code du formulaire ne s'exécute. Ce que vous pouvez faire dépend de la plateforme :

| Plateforme | Ce que fait le concepteur |
|---|---|
| RDCore v0.7.2-alpha ou une version ultérieure | Affiche l'image, la liste des contrôles du formulaire et les propriétés de ceux que vous sélectionnez. Déplace, redimensionne, ajoute et supprime des contrôles, et change leurs propriétés. |
| Une version antérieure | Il indique que la plateforme ne peut pas afficher un formulaire. |

RDCore v0.8.0-alpha ou une version ultérieure ajoute une icône pour chaque contrôle dans la boîte à outils, et ce que décrit [le code d'un formulaire](#le-code-dun-formulaire). Avec une version antérieure, ces icônes, ces commandes et ces contrôles ne sont pas affichés.

- **Sélectionner :** cliquez sur un contrôle, ou choisissez-le dans la liste. La liste contient aussi les contrôles d'une page qui n'est pas affichée, et en choisir un affiche sa page.
- **Le texte à côté :** **Ouvrir le texte du formulaire à côté** affiche le texte du document à côté de l'image. Un changement dans l'un se voit dans l'autre, tout comme le contrôle que vous sélectionnez.
- **Le code :** F7 dans le concepteur mène au fichier `.rdform` du formulaire, et Maj+F7 dans ce code ouvre le concepteur, ou le ramène à l'avant. Pour changer l'une ou l'autre touche, ouvrez les **raccourcis clavier** de VS Code (Ctrl+K Ctrl+S) et cherchez `RDCore`.
- **Panneaux :** glissez la bordure de la boîte à outils ou des propriétés pour changer sa largeur, ou déplacez-la avec les flèches, Début et Fin. Une boîte à outils étroite n'affiche que ses icônes, comme les onglets des propriétés quand leurs noms n'y tiennent pas. Dans un éditeur étroit, les panneaux rétrécissent avant le dessin.
- **Propriétés :** l'onglet **Par catégorie** les affiche en groupes, et l'onglet **De A à Z** en une seule liste. Le nom s'affiche comme **(Name)** et vient en premier, comme dans le VBE et VB6.
- **Couleurs :** la flèche d'une propriété de couleur, un clic dans son champ ou Alt+Bas affiche la liste des couleurs système, que la saisie filtre. Vous pouvez aussi taper une couleur, comme `#336699`, ou cliquer sur le carré devant la valeur pour en choisir une. Le carré d'une couleur système est vide, avec une ligne en travers.
- **Images :** avec une plateforme qui prend une image par son chemin, le bouton **…** d'une propriété comme **Picture** ou **Icon** demande un fichier. Un fichier hors du projet est copié dans son dossier `assets`, et un fichier du projet reste où il est. Vous pouvez aussi taper le chemin à partir du dossier du projet, comme `assets/logo.png`. Le bouton **✕** retire l'image, tout comme la touche Suppr sur l'un des deux boutons. Avec RDCore 0.8.0 ou une version ultérieure, un fichier image modifié sur le disque est dessiné tel qu'il est maintenant quand vous revenez au concepteur.
- **Anchor :** avec une plateforme qui donne ses côtés au concepteur, un bouton pour chaque côté du conteneur, et le contrôle est ancré aux côtés activés. Quand plusieurs contrôles sont ancrés à des côtés différents, en activer un en fait le seul côté de tous.
- **Grille :** **Afficher la grille** dessine un point à chaque endroit du formulaire, et de ses conteneurs, où les contrôles s'alignent; c'est **Aligner sur la grille** qui aligne les déplacements et les tailles. Ce sont deux boutons à bascule de la barre, qui restent comme vous les avez laissés.
- **Groupes :** les groupes de la boîte à outils et des propriétés se replient. Les groupes repliés, la largeur des panneaux et l'onglet restent comme vous les avez laissés.
- **Ajouter :** glissez un outil de la boîte à outils sur le formulaire, ou cliquez sur l'outil et dessinez le contrôle sur le formulaire. Un double-clic sur l'outil, ou Entrée, ajoute le contrôle tout de suite. Un contrôle déposé sur un cadre ou une page va dedans.
- **Annuler :** chaque changement est une petite modification du texte, que VS Code annule et enregistre comme toute autre. Vos commentaires et vos espaces restent.
- **Agir avant que l'image soit redessinée :** vous n'avez pas à l'attendre. Ce que vous faites s'applique dans l'ordre : un glissement dès que l'image du dernier texte est là, et une valeur entrée ensuite, après lui. Hors d'un panneau qui place ses contrôles, les touches fléchées déplacent le contrôle aussitôt, et les pas en attente forment une seule modification du texte. Tant qu'un geste est en attente, Ctrl+Z annule le dernier en attente, et Échap renonce à tous.

Les touches sur l'image sont :

| Touche | Effet |
|---|---|
| Tab, Maj+Tab | Sélectionne le contrôle suivant, ou le précédent |
| Flèches | Déplacent la sélection le long de la grille |
| Ctrl et une flèche | La déplacent d'un pixel |
| Maj et une flèche | Redimensionnent le contrôle |
| Suppr | Supprime la sélection |
| Échap | Abandonne un glissement, ou va à la liste des contrôles |

Désactivez **Aligner sur la grille** pour déplacer et redimensionner sans alignement sur la grille. Avec une plateforme v0.7.2-alpha, renommez un contrôle dans le code.

### Les panneaux de disposition

Un `StackPanel`, un `WrapPanel`, un `DockPanel` et un `GridPanel` placent les contrôles qu'ils contiennent. Avec une plateforme qui décrit ses panneaux au concepteur, vous y glissez des contrôles, les en sortez et les déplacez à l'intérieur :

- **Pendant le glissement :** le conteneur sous le pointeur est encadré, avec la place où le contrôle ira, et les autres contrôles glissent pour lui faire de la place. Un `StackPanel` ou un `WrapPanel` que le contrôle quitte se referme; un `DockPanel` le fait une fois que vous relâchez. Dans un panneau très rempli, seule la place est affichée.
- **Relâcher** y met le contrôle, même quand la plateforme n'a pas encore dit où il va. Échap remet tout en place.
- **Nouveaux contrôles :** glissez un outil dans un panneau, ou cliquez sur l'outil puis sur le panneau, et le contrôle va dedans. Dessinez le contrôle par-dessus un panneau, et il se place au-dessus, dans ce qui contient le panneau, à l'endroit et de la taille que vous avez dessinés. Glissez-le pour le mettre dans le panneau.
- **Places libres :** dans une cellule d'un `GridPanel` et au milieu d'un `DockPanel`, le contrôle va où vous le déposez, le long de la grille.
- **Un conteneur qui ne peut pas recevoir un contrôle** a un contour rouge, et la raison s'affiche sous ce que vous glissez.
- **Sélectionner un panneau :** cliquez sur sa bordure, ou appuyez sur Alt+Haut pour sélectionner ce qui contient la sélection. Un panneau sans nom est dans la liste sous sa classe et ses premiers contrôles, comme `(StackPanel: cmdOK, cmdCancel, …)`.
- **Flèches :** elles déplacent un contrôle que son panneau place vers la place suivante du panneau dans cette direction.

### Le code d'un formulaire

- **Procédures d'événement :** double-cliquez sur un contrôle ou sur le formulaire, ou appuyez sur Entrée, pour aller à la procédure de son événement par défaut. La plateforme l'écrit quand le module n'en a pas, et vous l'enregistrez comme tout autre changement.
- **Événements :** l'onglet **Événements** contient les événements du contrôle sélectionné, ou du formulaire. Ceux que le module gère sont en gras, et celui par défaut est marqué. Le bouton **…** d'un événement, un double-clic sur sa ligne ou Entrée mène à sa procédure, que la plateforme écrit quand le module n'en a pas.
- **Renommer :** appuyez sur F2, utilisez **Renommer…** dans le menu contextuel, ou changez la propriété **Name**. La plateforme renomme le contrôle avec ses procédures d'événement et ses utilisations. Le formulaire se renomme de la même façon, et ses deux fichiers avec lui.
- **Police :** le bouton à côté d'une police ouvre une boîte de dialogue avec son nom, sa taille et ses styles.
- **Items :** le bouton à côté de **Items** d'un ComboBox ou d'un ListBox ouvre un tableau avec une ligne par élément. Tapez dans la ligne marquée d'une étoile pour en ajouter un, appuyez sur Entrée pour le suivant, ou collez des lignes, ou deux colonnes d'une feuille de calcul. Coller dans Value, Name ou Tag remplit cette colonne vers le bas à partir de la ligne courante, et aussi les colonnes à sa droite si vous en collez plusieurs. Alt avec Haut ou Bas déplace une ligne, Ctrl+Suppr la supprime, et Ctrl+Entrée vaut OK. OK fait un seul changement du texte, et une seule annulation.
- **Ordre de tabulation :** le bouton **Ordre de tabulation** affiche, à côté de chaque contrôle où la touche Tab s'arrête, son rang.
- **Nouveau formulaire :** **RDCore: Nouveau formulaire…** est dans la palette de commandes, le menu **New File…** et le menu contextuel d'un dossier dans l'explorateur; le bouton **+** dans la barre de titre d'un concepteur crée un formulaire dans le dossier du formulaire ouvert. La commande demande un nom, crée le `.rdform` et le `.xaml` ensemble, si bien qu'une seule annulation retire les deux, et ouvre le concepteur.

## Déboguer

Appuyez sur F5. Sans `launch.json`, l'extension exécute le programme à partir de son point d'entrée : `Main`, dans le seul module standard qui le déclare. Pour en choisir un autre, ajoutez une configuration de type `rdcore` (les extraits **RDCore: Launch**) :

```json
{
  "type": "rdcore",
  "request": "launch",
  "name": "Run the program (RDCore)",
  "module": "Program",
  "entryPoint": "Main"
}
```

| Attribut | Signification |
|---|---|
| `module` | Le module qui contient le point d'entrée. Sans lui, le seul module standard qui déclare le point d'entrée. |
| `entryPoint` | La procédure par laquelle le programme commence : `Main` par défaut. |
| `program` | Le fichier de module où commence le programme. Sans lui, les modules de l'espace de travail. |
| `noDebug` | Exécute le programme sans le déboguer. |

Sans dossier ouvert, F5 exécute le fichier de l'éditeur comme un projet à part, à partir de son point d'entrée. Enregistrez d'abord un nouveau fichier : une exécution lit le fichier.

Une configuration `attach` (**RDCore: Attach**) démarre la plateforme pour l'espace de travail sans exécuter de programme, et la console de débogage exécute des instructions comme à une invite.

## Outils pour l'assistant (MCP)

L'extension donne à VS Code un serveur MCP nommé **RDCore** : le `rdc mcp` de la plateforme, sur le dossier du `.rdproj` de l'espace de travail. Un assistant en mode agent, comme GitHub Copilot, peut alors demander à RDCore les diagnostics, les symboles, les définitions et les références de l'espace de travail, le plan d'un module et la description d'un nom, et lister, prévisualiser et appliquer des correctifs et des renommages. Il faut RDCore [v0.2.11-alpha](https://github.com/rubberduck-vba/RDCore/releases/tag/v0.2.11-alpha) ou une version ultérieure, et le paramètre `rdcore.platformRoot`. Sans projet ou sans racine de plateforme, l'extension ne donne aucun serveur.

Les outils paraissent dans le sélecteur d'outils du clavardage (**Configure Tools...**), sous **RDCore** : décochez sa case pour les désactiver, et cochez-la pour les réactiver. **MCP: List Servers** montre le serveur et le démarre, l'arrête ou le redémarre. Un correctif ou un renommage que l'assistant applique est écrit dans les fichiers de l'espace de travail.

Dans un espace de travail sans l'extension, un fichier `.vscode/mcp.json` donne à VS Code le même serveur. Il nomme le `rdc` de la plateforme, dans la racine de la plateforme : `rdc.exe` sous Windows, `rdc` ailleurs.

```json
{
  "servers": {
    "rdcore": {
      "type": "stdio",
      "command": "C:\\Dev\\RDCore\\artifacts\\rdcore-dev\\rdc.exe",
      "args": ["mcp", "--workspace", "${workspaceFolder}"]
    }
  }
}
```

## Compiler à partir des sources

À la racine du dépôt, avec Node.js et npm :

```powershell
npm install
npm run package
```

`npm run package` vérifie les types, regroupe l'extension et écrit `rdcore-vscode-<version>.vsix` avec `vsce package`.

- `npm run build` regroupe l'extension dans `dist/`, et `npm run watch` continue de le faire.
- F5 dans ce dépôt démarre un hôte de développement d'extension sur `samples/hello`, un petit projet pour essayer l'extension.
- `npm run try-designer` ouvre le concepteur de formulaires dans une fenêtre VS Code distincte, sur un formulaire avec les quatre panneaux de disposition, avec un remplaçant de la plateforme. Vous y essayez les glissements, sans toucher à vos paramètres ni à vos extensions. `npm run try-designer -- --drop 1500` rend le remplaçant lent à dire où un contrôle peut aller.
- `npm run smoke` démarre le serveur de langage et l'adaptateur de débogage d'une plateforme avec le code de lancement de l'extension elle-même, envoie à chacun sa requête `initialize` et affiche leurs réponses. Il vérifie la complétion et le survol dans l'exemple : un membre de sa classe, un membre de l'objet `Debug` de la bibliothèque standard, une variable et `CStr`. Il exécute ensuite le programme d'exemple jusqu'à un point d'arrêt conditionnel. Il prend `--platform-root <dossier>` (ou `RDCORE_SMOKE_PLATFORM_ROOT`) et `--workspace <dossier>`. Le flux de travail de compilation l'exécute sous Linux avec la dernière version publiée de RDCore.
- `npm run mcp-check` démarre le serveur MCP de la plateforme avec le code de lancement de l'extension elle-même, sur une copie d'un espace de travail, et vérifie ses réponses sur son entrée et sa sortie standard : `initialize`, la liste des outils, et des appels de `outline`, `find_symbol`, `definition`, `references`, `describe_at`, `get_diagnostics`, `list_fixes`, `preview_fix` et `rename`, dont il vérifie la modification dans la copie. Un appel auquel le serveur répond « encore en cours de chargement » est refait, et aucun appel ne commence une fois 5 minutes écoulées depuis le premier : la vérification échoue alors, en disant que l'espace de travail était encore en cours de chargement. Il prend les mêmes options que `npm run smoke`.

### Publier

Le `.vsix` et le `SHA256SUMS` de chaque publication sont produits à partir de son étiquette `v*` par le flux de travail de publication du dépôt (`.github/workflows/release.yml`), qui atteste aussi la provenance de compilation du `.vsix` : personne ne produit une publication à la main.

Une publication se fait de l'une de deux façons. Poussez l'étiquette `v*`, et le flux de travail joint le `.vsix` et `SHA256SUMS` à une publication brouillon qu'il crée, qu'un mainteneur publie ensuite. Ou créez la publication avec ses notes dans la page **Releases** et publiez-la, ce qui crée l'étiquette, et le flux de travail les joint à cette publication, sans toucher à son titre ni à ses notes.

### Comment elle démarre la plateforme

- **Serveur de langage :** l'exécutable que le manifeste nomme `langService`, sous la racine de la plateforme, démarré dans son propre dossier avec `--pipe-name <nom> --workspace <URI du dossier> --client-process-id <pid>`, et `RDCORE_PLATFORM_ROOT` réglé à la racine de la plateforme. Le serveur écoute sur le canal nommé et l'extension s'y connecte : `\\.\pipe\<nom>` sous Windows, un socket de domaine Unix dans le dossier temporaire ailleurs.
- **Adaptateur de débogage :** le même exécutable, avec `--dap --workspace <URI du dossier>`, qui parle DAP sur son entrée et sa sortie standard. Sans dossier ouvert, il est démarré avec `--dap` seul, et exécute le fichier qu'un lancement nomme comme `program`.
- **Serveur MCP :** l'exécutable que le manifeste nomme `hostService` (`rdc`), sous la racine de la plateforme, démarré dans son propre dossier avec `mcp --workspace <dossier>` et `RDCORE_PLATFORM_ROOT` réglé à la racine de la plateforme, qui parle MCP sur son entrée et sa sortie standard.

## Voir aussi

- [Démarrer avec RDCore](https://rubberduck-vba.github.io/RDCore/getting-started.fr.html) : obtenir une plateforme, dans la documentation de RDCore
- [RDCore](https://github.com/rubberduck-vba/RDCore) : la plateforme, son _runtime_ et son serveur de langage
- [RDCore.HexIDE](https://github.com/rubberduck-vba/RDCore.HexIDE) : le module d'extension qui intègre RDCore à HexIDE
- [Code de conduite](https://github.com/rubberduck-vba/RDCore/blob/main/CODE_OF_CONDUCT.fr.md)
- [Contribuer](https://github.com/rubberduck-vba/RDCore/blob/main/CONTRIBUTING.md) : ouvert aux individus selon le [CLA de RDCore](https://github.com/rubberduck-vba/RDCore/blob/main/CLA.fr.md), une seule signature pour tous les dépôts de RDCore; les contributions corporatives sont prévues

> [!IMPORTANT]
> **Licence :** RDCore.VSCode est distribué sous la Licence publique générale GNU, version 3 ou toute version ultérieure ([LICENSE-GPLv3.md](LICENSE-GPLv3.md)). Le fichier de licence reproduit le texte officiel, en anglais. Une version française de la licence est disponible sur demande. Ce que vous construisez avec RDCore vous appartient (voir l'[AVIS de RDCore](https://github.com/rubberduck-vba/RDCore/blob/main/NOTICE.md)).

<hr/>
<p align='center'><img alt='Logo™ 9562-7303 Québec inc.' src='./assets/ducky.png' style='width:200px; align:center;' /></p>
<h6 align='center'>V I V A T ❤️ C U C U M I S ™</h6>
<p align='center' style='font-size:8pt;'>
<small>© Copyright <strong>9562-7303 Québec inc.</strong> (2026)<br/><em>Seul, &quot;Rubberduck&quot; est utilisé pour fins de référence au projet open-source legacy <strong>utilisé publiquement ainsi depuis 2015</strong> et sans lien ni affiliation avec tout tiers détenteur d'une marque semblable dans quelque juridiction que ce soit.<br/>&quot;Rubberduck VBA&quot;, &quot;RDCore&quot; et &quot;VIVAT CUCUMIS&quot; sont des marques de commerce revendiquées par 9562-7303 Québec inc. (en attente); Toutes les marques appartiennent à leur détenteur respectif.<br/>RDCore.VSCode n'est pas un produit de Microsoft et n'est pas affilié à Microsoft, ni directement, ni indirectement.</em><br/><br/><em>If used alone, &quot;Rubberduck&quot; is used as a reference to the legacy open-source project <strong>the same way it has been used publicly since 2015</strong> and without any links or affiliation with any third-party trademark holders of a similar trademark in any jurisdiction.<br/>&quot;Rubberduck VBA&quot;, &quot;RDCore&quot; and &quot;VIVAT CUCUMIS&quot; are trademarks claimed by 9562-7303 Québec inc. (pending). All trademarks belong to their respective owners.<br/>RDCore.VSCode is not a Microsoft product and is not affiliated with Microsoft, directly or indirectly.</em></small>
</p>
