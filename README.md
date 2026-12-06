# Catalogue des connexions de poad

Ce dépôt décrit les **types de connexion** que propose [poad](https://poad.io), le backend auto-hébergeable : Airtable,
Notion, OpenAI, OVHcloud, PostgreSQL… Chaque type tient dans un fichier YAML qui dit à poad :

- quel formulaire afficher pour créer une connexion (les champs, dont les secrets) ;
- comment s'authentifier auprès du service (jeton, en-tête, signature…) ;
- à quels hôtes, et à eux seuls, la sortie de poad a le droit d'envoyer le secret ;
- comment vérifier que la connexion fonctionne (bouton « Tester ») ;
- au besoin, comment lire les données du service comme des tables ;
- au besoin, quelles **actions** un flow peut y mener (créer, modifier, lister, générer).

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
scripts/compat.mjs                   le contrôle de compatibilité des actions avec la version publiée
scripts/build.mjs                    la construction de dist/catalog.json
scripts/import-activepieces/         le convertisseur des pièces Activepieces (voir « Connecteurs convertis »)
test/                                les cas de refus du validateur, le contrôle des actions converties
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

### Provenance, vérification, catégories

```yaml
source:                           # seulement pour un type repris d'un autre projet (convertisseur)
  origin: activepieces
  piece: postmark                 # le nom de la pièce
  version: 0.1.3                  # la version de son paquet au moment de la conversion
  license: MIT
verified: false                   # true seulement pour un connecteur essayé en vrai contre le service
categories: [communication, marketing]
```

`categories` (facultatif) se choisit parmi `ai`, `productivity`, `marketing`, `communication`, `sales-crm`,
`developer-tools`, `content-files`, `business-intelligence`, `commerce`, `forms-surveys`, `accounting`,
`customer-support`, `payments`, `human-resources`. `verified` absent vaut `false`.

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

### `auth_modes` : un service, plusieurs façons de s'authentifier (schéma 4, engine 0.81.0)

Un service qui accepte un jeton **et** OAuth est un seul type, avec un mode par façon de s'authentifier. La console
montre une seule fiche « Todoist » et un groupe de boutons « Jeton | OAuth » ; la connexion enregistre son mode
(`auth_mode: oauth` dans `poad/connections/<nom>.yaml`). Actions, tables, plugin Steampipe et serveur MCP sont
communs : une seule connexion sert partout, quel que soit son mode.

```yaml
id: todoist
fields: [ { key: token, … } ]          # le premier mode : le type tel que décrit
auth: { type: bearer, secret: token }
auth_modes:
  - { id: token, label: Jeton, label_en: Token }
  - id: oauth
    label: OAuth
    label_en: OAuth
    fields: [ { key: client_id, … }, { key: client_secret, kind: secret, … } ]
    per_user_default: true
    auth: { type: oauth2, … }
    test: { method: GET, path: /projects }
```

- Le premier mode ne donne que `id`, `label` et `label_en` : c'est le type lui-même.
- Un autre mode ne donne que ce qui change parmi `description`, `docs`, `base_url`, `base_url_editable`,
  `hosts`, `fields`, `auth`, `headers`, `test`, `rules`, `per_user`, `per_user_default`, `webhooks` ; il se
  résout comme un `extends` du service (même fusion), et chaque mode résolu passe les mêmes règles qu'un type.
- Jamais de fiche en double pour un même service : les anciens types `todoist-oauth`, `notion-oauth` et
  `google-sheets-oauth` sont devenus le mode `oauth` de leur service, et ne sont plus reconnus.
- `plugin_unavailable` (engine 0.81.1) : dans ce mode, le plugin du service ne lit pas ; meta refuse ses tables avec
  cette raison (424 `plugin_unavailable`), les actions restent. GitLab : le plugin n'accepte que le jeton personnel
  (`PRIVATE-TOKEN`), son mode OAuth sert aux actions seulement.
- Les engines d'avant la 0.81 refusent la clé `auth_modes` : le catalogue passe au schéma 4 (`min_engine` 0.81.0) ;
  elles gardent le catalogue qu'elles ont.
- `plugin_unavailable` peut aussi se poser à la racine (engine 0.84.0) : il vaut alors pour le premier mode seul ;
  un mode ne l'hérite jamais d'un autre. Google : le mode OAuth sert les actions, le plugin `googleworkspace` lit avec
  le compte de service.

### Produits à cocher, adresses nommées, actions à fichiers (engine 0.84.0)

Un service à plusieurs produits (Google, Microsoft 365) est un seul type. `scope_groups` liste ses produits : chacun
porte ses portées (`scopes`) ou des niveaux (`levels`, le premier = le moins sensible, choisi par défaut),
`restricted: true` pour une portée restreinte chez le fournisseur, et les `actions` qu'il sert. La connexion écrit
`scope_groups: [gmail, drive:full]` et ne demande que ces portées ; une action d'un produit non coché est refusée.
`notice` / `notice_en` : l'avertissement montré au-dessus des produits.

```yaml
apis:                       # adresses de base nommées, hôtes couverts par hosts
  gmail: https://gmail.googleapis.com/gmail/v1
scope_groups:
  notice: Gmail en lecture/écriture et Drive complet sont des portées restreintes…
  groups:
    - id: gmail
      label: Gmail
      levels:
        - { id: send, label: Envoi seul, scopes: [https://www.googleapis.com/auth/gmail.send], actions: [gmail_send] }
        - { id: full, label: Lecture et écriture, scopes: [https://www.googleapis.com/auth/gmail.modify], restricted: true, actions: [gmail_list_messages] }
```

Actions : `api: gmail` (adresse nommée) ; paramètre `type: file` (chemin `bucket/chemin` du Stockage du projet) ou
`list` d'`items: file` ; `message` (courriel RFC 5322 rendu en `{{$message}}`, pièces jointes = paramètres fichiers) ;
`upload: { file, as: multipart|raw }` ; `download: { to }` (réponse écrite dans le Stockage) ; `then` (seconde
requête, `{{$prev.x}}`) ; corps `{ $each: "{{champs}}", item }` (`{{$field}}`, `{{$value}}`) ; `shape` d'un paramètre
liste (`{{$item}}`, `{{$name}}`, `{{$base64}}`…). `auth.subject` (signature Google) : champ de l'utilisateur dont le
compte de service prend l'identité. Le schéma reste le 4 ; `min_engine` passe à 0.84.0.

Les anciens types `gmail`, `google-calendar`, `google-sheets`, `google-bigquery` et `googleworkspace` sont retirés
pour de bon (le contrôle de compatibilité le signale une fois, au commit qui les retire) : leurs actions sont celles
du type `google`, produit coché.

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

### Actions : écrire dans le service depuis un flow

Un type peut décrire des **actions** : une requête que poad exécute dans une étape de flow « Connexion » (créer une
tâche Todoist, ajouter une ligne Airtable, générer un texte…), comme les nœuds de n8n. Une action reste une
description : poad la remplit avec les paramètres de l'étape et l'envoie **par sa sortie**, qui pose
l'authentification de la connexion (le secret ne quitte jamais le coffre).

```yaml
actions:
  - id: create_task                # ^[a-z][a-z0-9_]{0,40}$, unique dans le type
    label: Créer une tâche         # libellés en français…
    label_en: Create a task        # … et en anglais (obligatoire)
    description: Ajoute une tâche…
    description_en: Adds a task…
    docs: https://developer.todoist.com/api/v1/#tag/Tasks/operation/create_task_api_v1_tasks_post   # page officielle
    method: POST                   # GET | POST | PUT | PATCH | DELETE, ou "{{param}}" (liste de méthodes)
    path: "/tasks"                 # relatif à base_url ; "{{x}}" dans un segment (encodé), ou "{{chemin}}" entier
    query: { lang: "{{lang}}" }    # paramètres d'URL ; ou "{{objet}}" pour tout un objet
    headers: { X-Trace: "{{t}}" }  # rares ; jamais Authorization, Cookie, x-api-key ni x-poad-*
    body:                          # gabarit JSON
      content: "{{content}}"
      due_string: "{{due_string}}"
    params:                        # le formulaire de l'étape, dans la console
      - { key: content, label: Titre, label_en: Title, type: text, required: true }
      - { key: due_string, label: Échéance, label_en: Due date, type: text, hint: "« demain 9h »" }
    pagination: { type: cursor, param: cursor, next: next_cursor, size_param: limit, size: 100, max_pages: 10 }
    output:                        # ce que l'étape rend
      type: object                 # object | list | none
      items: results               # list : où est le tableau (racine si absent)
      fields: { id: id, due_date: due.date }   # champs utiles, par chemin (pointé, index compris : content.0.text)
      sample: { id: "123", due_date: "2026-12-05" }   # aperçu dans la console
    errors:                        # messages clairs pour les erreurs connues
      - { status: 404, match: not_found, message: Projet introuvable., message_en: Project not found. }
```

**Paramètres** (`type`) : `text`, `textarea`, `number`, `integer`, `boolean`, `date` (AAAA-MM-JJ), `datetime`
(RFC 3339), `select` (`options`), `list` (`items` : text, number, object), `object`, `path` (un chemin relatif
entier, pour l'appel libre). `integer` et `number` peuvent avoir des `options` (la valeur envoyée reste un nombre).
`default_from: { path, value }` lit un défaut sur l'API (l'organisation Calendly). Chaque paramètre déclaré sert
quelque part, et un paramètre d'un segment de chemin est obligatoire (ou a un défaut).

**Gabarits** `{{param}}` (seulement les paramètres de l'action, jamais un champ de la connexion) :

- une valeur qui est **exactement** `"{{x}}"` prend la valeur typée (nombre, booléen, liste, objet) ; si `x` est
  vide, la clé disparaît, un objet vidé disparaît aussi, et un élément de liste dont un gabarit manque disparaît
  (le message « system » d'une IA sans consigne système) ;
- dans un texte (`"Titre : {{x}}"`), la valeur est écrite en texte (un objet ou une liste y est refusé) ;
- une **clé** peut être un gabarit (`"{{title_property}}": …`, la colonne titre d'une base Notion) ;
- la clé `"...": "{{objet}}"` étale un paramètre objet dans l'objet qui la porte (les autres propriétés Notion).

**Liste dynamique** (`options_from`) : les valeurs possibles d'un paramètre, lues sur l'API au moment de remplir
l'étape (même forme que la liste d'un objet tabulaire : `method`, `path`, `body`, `items`, `value`, `label`,
`pagination`). Un `{{x}}` d'un autre paramètre de l'action est permis dans `path` et `body` (la liste des propriétés
d'une base Notion choisie juste avant) :

```yaml
params:
  - key: database_id
    type: text
    options_from: { method: POST, path: /search, body: { filter: { value: database, property: object } }, items: results, value: id, label: title.0.plain_text }
  - key: property
    type: text
    options_from: { path: "/databases/{{database_id}}", items: properties, value: name, label: name }
```

**Pagination** (`cursor`, `offset`, `page`, dans la query ou, en POST, dans le corps) : poad lit au plus `max_pages`
pages (10 par défaut, 50 au plus) et rend `{ items, count, pages, truncated }`.

**Héritage** : les actions d'un générique passent à tout type qui l'étend (l'appel libre `http_request` des
génériques HTTP), une action de même `id` et de même majeure remplace celle du parent.

Le validateur refuse un gabarit qui ne désigne aucun paramètre, un paramètre inutilisé, un corps avec GET ou
DELETE, un en-tête d'authentification, une pagination sur une sortie objet, une action sans `docs` (sauf l'appel
libre, et sauf une action convertie dont le type donne sa propre `docs`) ou sans `label_en`.

### Versions des actions

Chaque action porte une `version` semver (`1.0.0` si elle est absente, comme pour tous les fichiers écrits avant).
Une étape de flow enregistre la **majeure** de l'action qu'elle utilise (`action_version`, 1 par défaut) ; poad
prend la plus haute version de cette majeure. Une nouvelle étape prend la dernière majeure.

- Une correction ou un ajout compatible (paramètre facultatif, paramètre obligatoire avec un défaut, sortie plus
  riche, libellés) monte la mineure ou le correctif : `1.0.0` → `1.1.0`.
- Un changement incompatible demande une **nouvelle majeure, à côté de l'ancienne** : on ajoute une action de même
  `id` en `version: 2.0.0` et l'on garde la `1.x` pour les flows qui s'en servent. `(id, majeure)` est unique dans
  un type ; l'héritage fusionne par `(id, majeure)`.

`npm run compat` (lancé par l'intégration continue) compare chaque action `(id, majeure)` à la dernière version
publiée et refuse, sans montée de majeure : un paramètre retiré, un type de paramètre changé, un paramètre
obligatoire ajouté (ou devenu obligatoire) sans défaut, une majeure retirée. La base comparée est `origin/main` dans
une demande de fusion, le commit précédent (`HEAD^`) sur `main` ; `CATALOG_COMPAT_BASE=<commit>` la force.

### Clés réservées

`per_user` (une connexion par utilisateur de l'application), `webhooks` (webhooks entrants du service) et, dans
`auth`, `client_id`, `client_secret`, `authorize_url`, `token_url`, `scopes` et `pkce` (`auth.type: oauth2`) sont
acceptées par le schéma pour préparer OAuth 2 ; poad 0.70 ne les lit pas encore.

`per_user_default: true` (OAuth 2 seulement) : une nouvelle connexion de ce type agit par défaut avec le compte de
l'utilisateur qui déclenche (services personnels : Todoist, Google Sheets, Notion). La connexion peut choisir le
compte du projet (`per_user: false`).

## Connecteurs convertis

Une partie du catalogue est convertie depuis les pièces communautaires
d'[Activepieces](https://github.com/activepieces/activepieces) (licence MIT, voir `NOTICE`) par
`scripts/import-activepieces`. Le convertisseur lit le code TypeScript des pièces avec le compilateur TypeScript et
l'interprète sur un petit sous-ensemble du langage : **il ne l'exécute jamais**. Il en tire l'adresse de base,
l'authentification (rattachée à un générique), l'appel de test et les actions dont la requête s'écrit sans perte en
gabarits du catalogue.

```sh
node scripts/import-activepieces/index.mjs <activepieces>/packages/pieces/community             # analyse seule
node scripts/import-activepieces/index.mjs <…>/community --write --simple-icons <simple-icons>   # écrit les paquets
```

Règles :

- au moindre doute, la pièce ou l'action est **écartée**, jamais devinée : adresse de base calculée ou saisie, hôte
  variable, plusieurs secrets, OAuth 2 aux adresses variables, licence autre que MIT, condition ou conversion que les
  gabarits ne rendent pas à l'identique (un `0` ou un `false` omis par Activepieces mais envoyé par poad), corps vide,
  requête vers un autre hôte que l'adresse de base, authentification différente de l'appel libre… ;
- `hosts` vaut l'hôte de l'adresse de base, et lui seul ;
- un connecteur fait main (sans `source.origin: activepieces`) n'est jamais écrasé : sa version convertie est écrite
  dans `scripts/import-activepieces/compare/<id>.yaml`, pour relecture ;
- un connecteur converti porte `source` (pièce, version, licence) et `verified: false` ; ses actions sont en version
  `1.0.0` ;
- chaque action convertie est rendue comme poad la rend, avec les valeurs d'essai : paramètres d'URL ou corps différents
  de ceux d'Activepieces (valeur vide envoyée, objet vide gardé…) et l'action est écartée (`rendu_different`) ;
- une pièce convertie peut encore être écartée à la relecture (`ECARTEES_A_LA_RELECTURE` dans `index.mjs`, code
  `relecture`) : hôte de développement ou de bac à sable, sous-domaine d'exemple, plusieurs authentifications aux
  adresses différentes ;
- icônes : simple-icons à la version épinglée, sur correspondance exacte du nom, sinon un monogramme neutre ; jamais
  d'image d'Activepieces. Un homonyme (même nom, autre produit, liste `HOMONYMES` de `icons.mjs`) reçoit le monogramme.

Le convertisseur écrit aussi `scripts/import-activepieces/import-report.json` (chaque pièce et chaque action, avec la
raison d'un écart), `PROGRESS.md` (le résumé) et `test/fixtures/activepieces/<id>.json` : pour chaque action, la
requête qu'enverrait le code d'Activepieces avec des valeurs d'essai factices. `test/activepieces.test.mjs` rend
chaque action comme poad la rend, l'envoie par une émulation de la sortie à un faux serveur HTTP local et compare
méthode, chemin, paramètres d'URL, authentification, en-têtes et corps. Les pièces publiées sont choisies par paquets
dans `scripts/import-activepieces/paquets.yaml`, un commit par paquet.
## Tables d'API

Une table d'API se lit en SQL comme une table Postgres, sans rien importer : chaque requête appelle l'API du service
par la sortie de l'engine, avec la connexion du projet (ou, pour un type par utilisateur, le jeton OAuth de
l'utilisateur qui fait la requête). Une même connexion sert aux tables et aux actions des flows. Les tables sont
rangées sous `tables` de leur type dans `dist/catalog.json` (schéma de catalogue 2, engine 0.77 au moins).
La publication (branche `publication`) dépose chaque catalogue sous `<commit>/catalog.json` et
`latest-schema-<N>.json` ; `latest.json` ne suit que les schémas jusqu'à celui de `publication-schema`, à relever
quand l'engine qui lit le schéma suivant est publié.

```sql
select number, title, author_login, created_at from github.issues where repository_full_name = 'poadio/connectors' and state = 'OPEN';
select id, description, status from ovh.cloud_projects;
select id, email, created from stripe.customers where created > now() - interval '30 days';
```

Deux façons de décrire les tables d'un type :

### Plugin Steampipe exécuté tel quel (`steampipe:`)

OVH, GitHub, Jira et Stripe font lire leurs tables par le plugin Steampipe de leur service (licence Apache 2.0, MIT ou
BSD seulement ; rien du moteur Steampipe, AGPL). poad-files lance le binaire, lui parle par son protocole gRPC, le
garde dans une cage (aucune connexion directe, sortie forcée par la sortie de l'engine, vers les seuls hôtes du type)
et l'arrête au repos. Conception : `infra/docs/2026-12-06-plugins-steampipe.md`.

```yaml
steampipe:
  plugin: github                          # nom du plugin (préfixe de ses tables)
  repo: turbot/steampipe-plugin-github
  version: v1.11.2                        # étiquette
  commit: 2cdcb718c86a672f5f8a056e82c8ab4c6c168c10
  license: Apache-2.0
  sha256:                                 # binaire décompressé, compilé par scripts/steampipe/build.sh
    linux_amd64: "…"
    linux_arm64: "…"
  config:                                 # configuration HCL de la connexion : {{champ}}, {{base_url}}, {{access_token}}
    token: "{{api_key}}"
```

- `scripts/steampipe/build.sh <id>` compile le plugin de façon reproductible (image Go épinglée, `-trimpath`, sans
  buildid), écrit son schéma (`connecteurs/<id>/steampipe/schema.json`, d'après `GetSchema`) et affiche les sha256 à
  épingler. `--check` échoue si un sha256 diffère.
- Le workflow `plugins.yml` compile, en parallèle, chaque plugin dont `<plugin>/<version>/` manque encore sur la
  branche `plugins`, vérifie les sha256 et le schéma, et y dépose le binaire compressé
  (`<plugin>/<version>/steampipe-plugin-<plugin>_linux_<arch>.gz`), jamais remplacé ni recompilé (lancement manuel
  `all` : vérification de reproductibilité de tous les plugins).
  poad-files le télécharge par la sortie à la première lecture et revérifie le sha256 à chaque lancement.
- `npm run build` tire les tables du schéma : nom sans le préfixe du plugin, au pluriel (`github_issue` →
  `github.issues`), colonnes typées, colonnes clés et colonnes obligatoires du plugin. Les traductions relues sont
  dans `connecteurs/<id>/steampipe/fr.yaml` (table → `description_fr`, `columns` : colonne → traduction).
- Le bloc `steampipe` fait partie de la partie sensible du type : une mise à jour en ligne qui change de binaire ou de
  configuration attend l'accord du projet, comme un changement d'hôte.
- Un type ne peut pas avoir à la fois `steampipe:` et des tables écrites à la main.

#### Empaquetage en masse (`scripts/steampipe/paquets.yaml`)

Les plugins sont publiés par paquets. `scripts/steampipe/paquets.yaml` ne porte, par plugin, que ce qui demande un
jugement : l'étiquette épinglée et son commit, les hôtes que la sortie laissera joindre au plugin, le type existant du
même service s'il y en a un (le plugin s'y ajoute : une connexion, des actions et des tables), et au besoin un réglage
de champ. `node scripts/steampipe/import.mjs --paquet N --simple-icons <simple-icons 16.39.0 déballé>` fait le reste :

- clone de l'étiquette (commit vérifié, ou relevé puis écrit dans `paquets.yaml`), licence reconnue (Apache-2.0, MIT,
  BSD) ;
- lecture du code sans l'exécuter (`scripts/steampipe/inspect`) : champs de la configuration (structure à étiquettes
  `hcl`/`cty` de `ConnectionConfigSchema`), hôtes des adresses littérales du plugin et de ses bibliothèques clientes ;
  exemples de `config/<plugin>.spc`, nom et catégorie de `docs/index.md` ;
- auth et « Tester » : `http:` quand meta sait composer l'auth du service (base_url, auth, GET léger de test) ;
  sinon `auth: { type: plugin }` et `test: { kind: plugin, table }` (engine 0.79.1) : le plugin s'authentifie seul
  avec les champs de la connexion (SigV4, client_credentials, deux secrets…), « Tester » lit une ligne d'une table
  choisie par le script (compte, utilisateur…) ou par `test_table`. Un plugin n'est jamais écarté pour son auth :
  seulement pour la sécurité (hôtes incertains) ou une impossibilité réelle (fichiers locaux, schéma dynamique) ;
- vérification par meta : `npm run meta-check` (CI) passe `dist/catalog.json` au code même de meta
  (`scripts/meta/engine-<v>/check.mjs`, `scripts/meta/bundle.sh`) pour chaque engine ≥ `min_engine`, sans aucun type
  écarté ;
- contrôle des hôtes : chaque hôte déclaré (ou le suffixe d'un joker) doit figurer parmi les hôtes relevés, sinon
  `hosts_evidence` dit d'où il vient ; un plugin aux hôtes incertains est écarté (`excluded`, avec la raison) ;
- champs : secret ou non d'après le nom, réglages internes (délais, essais, tailles de page), chemins de fichiers et
  listes jamais proposés ; configuration HCL `clé = "{{clé}}"` ;
- type neuf lu seulement par le plugin (`auth: none`, `provides: [tabular]`, `hosts`, sans test HTTP) ou bloc
  `steampipe` seul pour un type existant ; icône simple-icons (CC0) ou monogramme poad ; NOTICE ;
- compilation (`build.sh`) : sha256 épinglés, `schema.json` ; un plugin sans table sans configuration (schéma
  dynamique) ou dont le binaire compressé dépasse 95 Mo (limite d'un fichier GitHub) est écarté.

Le résultat de chaque paquet est dans `scripts/steampipe/PAQUETS.md`.

### Tables décrites appel par appel (`tables/`)

Pour une API sans plugin, une table vit dans `connecteurs/<id>/tables/<nom>.yaml` (schéma : `schema/table.schema.json`)
et poad-files fait les appels HTTP qu'elle décrit. Un type du projet (`poad/connections/types/`) peut aussi déclarer
ses `tables` dans ce format.

| Clé | Rôle |
|---|---|
| `key_columns` | Colonnes clés : `required` (sans elle, la requête est refusée avec « précisez … »), `operators`, `pattern` (forme contrôlée avant tout appel), `query` (opérateur → paramètre de l'API, `format` rfc3339, date, unix ou quoted, `template`, `join`), `options` (saisie guidée d'après une autre table) |
| `list` | Appel de liste : `path` (`{colonne}` remplacé par la valeur filtrée), `query` fixe, `items`, `skip`, `pagination` (cursor, offset, page, link, `next_item`, `stop`), `each` (un appel par identifiant rendu, `{item}`) |
| `get` | Appel « lire un élément », choisi quand toutes ses `key_columns` sont données par une égalité |
| `columns` | Colonnes typées et décrites ; `from` : chemin JSON, `@<colonne clé>` ou `@item` ; `transform: unix` pour des secondes Unix |
| `limits.max_calls` | Appels au plus par requête (100 par défaut, 2000 au plus) : au-delà, la lecture s'arrête avec un message clair |
| `source` | Attribution : `origin`, `plugin`, `author`, `version`, `commit`, `file`, `license`, et `changed` si la table a été modifiée |

`scripts/import-steampipe` (première approche, avant l'engine 0.77) lit le code Go d'un plugin sans l'exécuter et en
déduit des tables dans ce format ; il n'est plus utilisé pour les types qui déclarent `steampipe:`.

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
{ "format": 1, "schema_version": 3, "min_engine": "0.78.0", "commit": "<sha du commit>", "types": [ { "id": "airtable", "…": "…", "icon_svg": "<svg…>", "path": "connecteurs/airtable" } ] }
```

Les types y sont triés par famille (applications, ia, infra, bases, generique) puis par nom, avec leur icône en ligne.
`schema_version` ne monte que pour un changement que les engines déjà publiés ne sauraient pas lire ; `min_engine`
est la plus petite version d'engine qui le lit, à reprendre dans le permalink (`latest.json` la donne aussi).

| schéma | engine | ajout |
|---|---|---|
| 1 | 0.76.0 | catalogue en ligne, versions des actions, provenance |
| 2 | 0.77.0 | tables d'API |
| 3 | 0.78.0 | `mcp` : serveur MCP distant du service |
| 4 | 0.81.0 | `auth_modes` : modes d'authentification d'un même service |
| 4 | 0.81.1 | `plugin_unavailable` d'un mode : le plugin du service ne lit pas dans ce mode (GitLab en OAuth), raison dite à chaque lecture |

### Catalogue embarqué

L'engine de poad embarque **un commit** de ce dépôt : `services/meta/connections-catalog/VERSION` contient le sha
retenu, et le `catalog.json` construit à ce commit est livré dans le service meta. C'est le catalogue de départ, et
celui qui sert quand les mises à jour sont coupées.

### Catalogue en ligne

Le service meta de chaque projet relit aussi le catalogue publié, sans attendre une montée de version de l'engine :

1. **Permalink.** `https://raw.githubusercontent.com/poadio/permalink/main/poad.json` (dépôt `poadio/permalink`, tenu
   par le mainteneur, jamais écrit par ce dépôt ni par sa CI) donne le commit retenu :
   `"catalogs": { "connections": { "schema": 1, "commit": "<sha>", "sha256": "<hex>", "min_engine": "0.76.0" } }`.
   Clé absente : rien à faire, le catalogue embarqué sert.
2. **Adresse.** Le catalogue se lit à une adresse fixe, dérivée du commit :
   `https://raw.githubusercontent.com/poadio/connections-catalog/publication/<commit>/catalog.json`.
3. **Relecture.** Au démarrage (après 30 s) puis toutes les heures, par la sortie de l'engine. Le corps n'est retenu
   que si son sha256 est celui du permalink, si son `schema_version` est connu de l'engine et si `min_engine` ne
   dépasse pas la version de l'engine ; sinon le projet garde ce qu'il a (journal `catalog_refresh_failed`).
   `[catalogs] updates = false` dans `poad/config.toml` coupe la relecture.
4. **Épinglage.** Un type déjà **utilisé** par une connexion du projet garde sa partie sensible (`base_url`, `hosts`,
   `auth`, `headers`, la clé et la nature des `fields`) telle qu'elle était : une nouvelle version qui la change
   attend l'accord du développeur dans la console (journal `catalog_update_pending`). Les actions, libellés, icônes
   et paramètres nouveaux passent tout de suite. Un type nouveau ou inutilisé prend la nouvelle entrée.
5. **Versions des actions.** Une étape de flow garde la majeure de son action ; la console signale « version N
   disponible » et permet de passer l'étape à la nouvelle majeure.

## Intégration continue

`.github/workflows/validate.yml`, à chaque demande de fusion et à chaque poussée sur `main` : `npm ci`, validation
(schéma et règles), compatibilité des actions avec la version publiée (`npm run compat`, tout l'historique est
récupéré), tests, `ICONS.md` à jour, construction de `dist/catalog.json` (gardé comme artefact).

**Publication.** Sur une poussée verte vers `main`, le job `publish` dépose le catalogue construit sur la branche
`publication` : `<commit>/catalog.json` et `latest.json` (`{ commit, sha256, schema, built_at }`). La branche est
créée orpheline à la première publication ; on n'y pousse jamais en force, les commits déjà publiés gardent leur
adresse. Le mainteneur reporte ensuite `commit` et `sha256` dans `poadio/permalink` (clé `catalogs.connections`)
quand il veut que les projets la prennent.

Seul le `GITHUB_TOKEN` du dépôt sert (permission `contents: write` pour le job de publication) : aucun autre secret.

## Licence

Code, schéma et descriptions YAML : MIT (voir `LICENSE`) ; les connecteurs convertis depuis Activepieces gardent
la mention de leur origine (voir `NOTICE`). Icônes : leur propre licence, notée dans `icon_source` et
dans `ICON.md`.

## Serveur MCP distant (`mcp`, schéma 3, engine 0.78.0)

Un type peut nommer le serveur MCP distant officiel du service, à côté de ses actions REST :

```yaml
mcp:
  url: https://mcp.notion.com/mcp     # Streamable HTTP, https obligatoire
  same_as:                            # facultatif : outil MCP → action REST qui fait la même chose
    notion-create-pages: create_page
  hide: [notion-duplicate-page]       # facultatif : outils jamais proposés
  scopes: []                          # facultatif : portées si le serveur n'en annonce pas
```

Dans la console, la fiche du type montre alors **« Se connecter avec <service> »** : poad découvre l'autorisation
(RFC 9728, RFC 8414), s'enregistre seul (Client ID Metadata Document, sinon RFC 7591), et l'utilisateur n'a qu'à
accepter chez le service. La clé d'API ou « votre propre application » restent sous « Avancé ».

Règles appliquées par poad : une action REST utilisable passe toujours en premier ; les outils MCP complètent ;
un outil de même nom qu'une action REST (préfixe du service retiré : `notion-search` ≈ `search`) ou déclaré dans
`same_as` est caché quand l'action REST est utilisable. Les tables (sources) restent REST seulement.
