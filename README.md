# Catalogue des connexions de poad

Ce dépôt décrit les **types de connexion** que propose [poad](https://poad.io), le backend auto-hébergeable : Airtable,
Notion, OpenAI, OVHcloud, PostgreSQL… Chaque type tient dans un fichier YAML qui dit à poad :

- quel formulaire afficher pour créer une connexion (les champs, dont les secrets) ;
- comment s'authentifier auprès du service (jeton, en-tête, signature…) ;
- à quels hôtes, et à eux seuls, la sortie de poad a le droit d'envoyer le secret ;
- comment vérifier que la connexion fonctionne (bouton « Tester ») ;
- au besoin, comment lire les données du service comme des tables.

Aucun code n'est exécuté depuis ce catalogue : poad lit des descriptions, que sa sortie applique. Aucun secret n'y
figure jamais ; les valeurs saisies vivent dans le coffre de chaque projet.

Le même format sert dans un projet poad, pour un type maison : `poad/connections/types/<id>.yaml`, avec une icône
facultative `poad/connections/types/<id>.svg`.

## Organisation

```
schema/connection-type.schema.json   le schéma JSON (draft 2020-12) du format
generiques/<id>.yaml + <id>.svg      les types génériques (en-tête, Bearer, Basic, paramètre d'URL, OAuth 2.0, PostgreSQL, MySQL)
connecteurs/<id>/<id>.yaml           un connecteur par dossier…
connecteurs/<id>/icon.svg            … son icône…
connecteurs/<id>/ICON.md             … et l'origine et la licence de cette icône
scripts/validate.mjs                 le validateur (schéma + règles)
scripts/build.mjs                    la construction de dist/catalog.json
test/                                les cas de refus du validateur
```

## Le format, par l'exemple

```yaml
id: airtable                      # = nom du dossier ; ^[a-z][a-z0-9-]{1,40}$
name: Airtable                    # nom affiché
family: applications              # applications | ia | infra | bases | generique
description: Bases et tables Airtable, lues comme des tables, par un jeton d'accès personnel.
extends: generique-bearer         # hérite du générique « Bearer » (voir plus bas)
icon: icon.svg
icon_source:                      # d'où vient l'icône, et sous quelle licence
  origin: simple-icons
  version: "16.39.0"
  license: CC0-1.0
  url: https://github.com/simple-icons/simple-icons/blob/16.39.0/icons/airtable.svg
docs: https://airtable.com/developers/web/api/introduction
base_url: https://api.airtable.com/v0
base_url_editable: false          # true : le développeur saisit l'adresse (génériques, logiciel auto-hébergé)
hosts: [api.airtable.com]         # les SEULS hôtes qui reçoivent le secret
fields:                           # le formulaire de création
  - key: token
    label: Jeton d'accès personnel
    kind: secret                  # text | secret | number | boolean | select | textarea | secret_textarea
    required: true
    hint: Créé sur airtable.com/create/tokens…
test:                             # l'appel du bouton « Tester »
  method: GET
  path: /meta/whoami
rules:                            # défauts des règles de sortie, modifiables par connexion
  rate: 5/s
provides: [http, tabular]         # ce que la connexion sait fournir aux écrans de poad
tabular: …                        # lecture en table (voir plus bas)
```

La référence complète est le schéma `schema/connection-type.schema.json`.

### Familles

| Famille | Contenu |
|---|---|
| `applications` | services en ligne dont on lit ou écrit les données : Airtable, Notion, NocoDB, Todoist, Calendly, Google Sheets |
| `ia` | fournisseurs de modèles : Anthropic, OpenAI, Mistral AI, Gemini |
| `infra` | API d'hébergeurs et d'infrastructure : OVHcloud |
| `bases` | bases de données externes : PostgreSQL, MySQL |
| `generique` | les briques de base, pour toute API qui n'a pas (encore) son connecteur |

### `extends` : hériter d'un générique

Un connecteur part le plus souvent d'un générique et n'en redit que ce qui change. La fusion est superficielle :

- chaque clé donnée par le connecteur remplace celle du parent ;
- `fields` remplace la liste entière ;
- `auth`, `headers`, `rules` et `test` se fusionnent clé par clé (OpenAI hérite de `auth.type: bearer` et ne précise que
  `auth.secret: api_key`).

`dist/catalog.json` garde les types **tels que déclarés** : c'est poad qui résout `extends`.

### Hôtes autorisés : la règle de sécurité

> **La sortie de poad n'envoie le secret qu'aux hôtes déclarés par le type, y compris après une redirection.**

`hosts` est donc obligatoire pour tout type qui porte un secret HTTP. On y écrit des noms d'hôte exacts
(`api.airtable.com`), éventuellement un joker de sous-domaine (`*.exemple.fr`), ou le mot `base_url`, qui désigne
l'hôte de l'adresse saisie par le développeur et n'est permis qu'avec `base_url_editable: true`.

Le validateur vérifie que l'hôte d'une `base_url` fixe est couvert par `hosts`. Une adresse peut dépendre d'un champ
(`base_url: "{{endpoint}}"` chez OVHcloud) seulement si ce champ est une liste (`select`) : chaque valeur possible est
alors contrôlée. Un champ secret ne peut jamais être recopié dans un gabarit `{{…}}` (adresse, en-tête, chemin).

### Signatures nommées

Certains services n'acceptent pas un simple jeton : chaque requête doit être signée. Le type nomme alors un module de
la sortie de poad, qui calcule la signature sans que le secret quitte le coffre :

| `auth.signature` | Service | Champs nommés dans `auth` |
|---|---|---|
| `ovh` | OVHcloud : signature `$1$` SHA-1 horodatée (AK/AS/CK) | `application_key`, `application_secret`, `consumer_key` |
| `google-service-account` | API Google : jeton OAuth obtenu par un JWT signé avec la clé du compte de service | `service_account`, `scopes` |

Ajouter un module de signature demande une évolution de poad ; le catalogue ne fait que le nommer.

### Lecture tabulaire

Un type qui fournit `tabular` décrit comment présenter les données du service comme des tables (sources d'API,
lecteur « api » de poad-files) :

- `objects` : les niveaux à choisir dans l'assistant, dans l'ordre (une base, puis une table…). Chacun se choisit dans
  une liste lue sur l'API (`list`), dans des choix fixes (`choices`) ou par une saisie libre guidée (`input: true` et
  `hint`, comme l'identifiant d'une feuille Google Sheets). Son `id` devient `{id}` dans les chemins suivants.
- `records` : comment lire les enregistrements (méthode, chemin, tableau de la réponse, `root` des champs, `id`,
  `shape: rows` pour un tableau de tableaux dont la première ligne est l'en-tête) et comment paginer (`cursor`,
  `offset`, `page`, `link` ou `none`).
- `params` : les seuls paramètres que le développeur peut fixer dans sa source ; rien d'autre n'est transmis. Une valeur
  par défaut peut être lue sur l'API (`default_from`, comme l'organisation Calendly).
- `pushdown` : les filtres de Postgres (`WHERE`) que l'API sait appliquer elle-même (formule Airtable, bornes de dates
  Calendly).
- `values` : un décodeur nommé des valeurs, appliqué par poad (comme une signature, le catalogue ne fait que le
  nommer). `notion` aplatit chaque propriété d'une page en une colonne simple : titre et texte (texte), nombre, case
  (booléen), date (début), sélection et statut (texte), multi-sélection, personnes, relation et fichiers (tableau de
  textes, `text[]`), url, e-mail, téléphone (texte), formule (sa valeur), identifiant unique (`PRÉFIXE-n`).
- `each` : la liste ne rend que des identifiants (OVH : `GET /me/bill`) ; chaque enregistrement se lit par un appel de
  plus, `{item}` remplacé par l'identifiant (`/me/bill/{item}`), `max` appels au plus par lecture.
- `omit` : champs jamais proposés comme colonnes (le mot de passe d'une facture OVH et les liens qui le portent).
- Un choix fixe d'un niveau peut changer la lecture : `choices: [{ value, label, records: { path, each, params… } }]`
  (fusion superficielle avec `records`), comme les factures et la consommation d'OVHcloud, ou l'agenda de Todoist.

Un objet imbriqué aux valeurs simples (`due: { date, string }` chez Todoist, `priceWithTax: { value, currencyCode }`
chez OVH) est proposé en colonnes séparées (`due_date`, `pricewithtax_value`…).

### Clés réservées

`per_user` (une connexion par utilisateur de l'application), `webhooks` (webhooks entrants du service) et, dans
`auth`, `client_id`, `client_secret`, `authorize_url`, `token_url`, `scopes` et `pkce` (`auth.type: oauth2`) sont
acceptées par le schéma pour préparer OAuth 2 ; poad 0.70 ne les lit pas encore.

## Proposer un connecteur

1. Créez `connecteurs/<id>/<id>.yaml`, en partant d'un générique (`extends`) quand c'est possible.
2. Ajoutez `icon.svg` et `ICON.md` (voir ci-dessous).
3. Déclarez dans `hosts` tous les hôtes, et seulement eux, qui doivent recevoir le secret.
4. Choisissez un `test` qui ne lit presque rien et ne modifie rien (`GET /me`, `GET /models`…).
5. Vérifiez en local :

   ```sh
   npm ci
   npm run validate   # schéma et règles ; messages « fichier : chemin : problème »
   npm test           # tests du validateur
   npm run build      # produit dist/catalog.json
   npm run icons      # met à jour ICONS.md (provenance des icônes)
   ```

6. Ouvrez une demande de fusion : la même vérification tourne en intégration continue.

Libellés, aides et descriptions s'écrivent en français. N'écrivez jamais de vraie valeur secrète, pas même en
exemple de `placeholder`.

## Icônes

Les icônes des marques viennent de [simple-icons](https://simple-icons.org/) (licence CC0-1.0), à une **version
épinglée** (actuellement 16.39.0), avec la couleur officielle posée en `fill`. Chaque dossier de connecteur a un
`ICON.md` qui note l'origine, la version, la licence et l'URL du fichier. La licence CC0 couvre le dessin, pas la
marque : noms et logos restent la propriété de leurs titulaires.

Quand une marque est absente de simple-icons, on n'imite pas son logo : le catalogue dessine un monogramme neutre
(cercle et initiale, `currentColor`, origine `poad`, CC0). C'est le cas d'OpenAI et de NocoDB. Les icônes des
génériques sont dessinées pour ce catalogue, monochromes (`currentColor`), sous CC0.

La provenance de toutes les icônes est rassemblée dans [`ICONS.md`](ICONS.md), écrit par `npm run icons` et vérifié
par l'intégration continue (`npm run icons:check`).

Toute icône fait moins de 20 Ko et doit être un SVG nettoyé : ni `<script>`, ni attribut `on…=`, ni lien externe
(`href`), ni `<foreignObject>`, ni `url(http…)`, ni entité `<!ENTITY>`.

## Utilisation par poad

`npm run build` produit `dist/catalog.json` :

```json
{ "format": 1, "commit": "<sha du commit>", "types": [ { "id": "airtable", "…": "…", "icon_svg": "<svg…>", "path": "connecteurs/airtable" } ] }
```

Les types y sont triés par famille (applications, ia, infra, bases, generique) puis par nom, avec leur icône en ligne.

L'engine de poad épingle **un commit** de ce dépôt, comme il le fait pour le catalogue des flows : le fichier
`services/meta/connections-catalog/VERSION` de l'engine contient le sha retenu, et le `catalog.json` construit à ce
commit est embarqué dans le service meta. Une nouvelle version du catalogue n'atteint donc un projet qu'à la montée de
version de son engine.

## Intégration continue

`.github/workflows/validate.yml`, à chaque demande de fusion et à chaque poussée sur `main` : `npm ci`, validation
(schéma et règles), tests du validateur, `ICONS.md` à jour, construction de `dist/catalog.json` (gardé comme artefact).
Aucun secret n'est nécessaire : le dépôt n'en contient ni n'en lit aucun.

## Licence

Code, schéma et descriptions YAML : MIT (voir `LICENSE`). Icônes : leur propre licence, notée dans `icon_source` et
dans `ICON.md`.
