# Conversion des pièces Activepieces : avancement

Fichier écrit par `node scripts/import-activepieces/index.mjs` ; ne pas modifier à la main.

| | |
|---|---|
| Pièces lues | 749 |
| Converties | 162 |
| Déjà au catalogue (faites main, version comparée dans `compare/`) | 4 |
| Écartées | 583 |
| Actions converties | 1019 |
| Actions écartées | 12512 |
| Déclencheurs (lot suivant : webhooks entrants, sondage) | 1647 |

## Paquets

### Paquet 1 : Développement, messagerie et paiement

| Pièce | Connecteur | Authentification | Actions converties | Actions écartées | Déclencheurs |
|---|---|---|---|---|---|
| github | `connecteurs/github` | SecretText | 33 | 59 | 14 |
| gitlab | `connecteurs/gitlab` | OAuth2 | 0 | 113 | 1 |
| slack | `connecteurs/slack` | CustomAuth | 0 | 72 | 15 |
| discord | `connecteurs/discord` | SecretText | 4 | 56 | 2 |
| stripe | `connecteurs/stripe` | SecretText | 24 | 73 | 13 |
| resend | `connecteurs/resend` | SecretText | 44 | 13 | 1 |
| postmark | `connecteurs/postmark` | SecretText | 1 | 3 | 0 |
| pagerduty | `connecteurs/pagerduty` | SecretText | 0 | 5 | 3 |
| asana | `connecteurs/asana` | OAuth2 | 45 | 80 | 0 |
| webflow | `connecteurs/webflow` | OAuth2 | 53 | 37 | 1 |
| hubspot | `connecteurs/hubspot` | CustomAuth | 7 | 46 | 24 |
| gmail | `connecteurs/gmail` | OAuth2 | 1 | 35 | 4 |
| google-calendar | `connecteurs/google-calendar` | OAuth2 | 2 | 22 | 7 |
| typeform | `connecteurs/typeform` | OAuth2 | 0 | 27 | 1 |

### Paquet 2 : IA, courriel marketing et analyse d'audience

| Pièce | Connecteur | Authentification | Actions converties | Actions écartées | Déclencheurs |
|---|---|---|---|---|---|
| groq | `connecteurs/groq` | SecretText | 1 | 9 | 0 |
| cohere | `connecteurs/cohere` | SecretText | 0 | 1 | 0 |
| open-router | `connecteurs/open-router` | SecretText | 3 | 5 | 0 |
| firecrawl | `connecteurs/firecrawl` | SecretText | 10 | 10 | 0 |
| tavily | `connecteurs/tavily` | SecretText | 5 | 2 | 0 |
| convertkit | `connecteurs/convertkit` | SecretText | 6 | 62 | 12 |
| klaviyo | `connecteurs/klaviyo` | SecretText | 0 | 10 | 2 |
| mailer-lite | `connecteurs/mailer-lite` | SecretText | 8 | 39 | 4 |
| sendinblue | `connecteurs/sendinblue` | SecretText | 21 | 17 | 8 |
| attio | `connecteurs/attio` | SecretText | 39 | 52 | 5 |
| clockify | `connecteurs/clockify` | SecretText | 36 | 60 | 3 |
| plausible | `connecteurs/plausible` | SecretText | 12 | 7 | 1 |
| umami | `connecteurs/umami` | SecretText | 2 | 4 | 2 |
| bitly | `connecteurs/bitly` | CustomAuth | 2 | 3 | 1 |
| dub | `connecteurs/dub` | SecretText | 1 | 4 | 2 |
| ticktick | `connecteurs/ticktick` | OAuth2 | 29 | 24 | 1 |
| heygen | `connecteurs/heygen` | SecretText | 3 | 6 | 2 |
| wistia | `connecteurs/wistia` | SecretText | 2 | 5 | 2 |

### Paquet 3 : Productivité, formulaires et messagerie

| Pièce | Connecteur | Authentification | Actions converties | Actions écartées | Déclencheurs |
|---|---|---|---|---|---|
| emailoctopus | `connecteurs/emailoctopus` | SecretText | 16 | 16 | 5 |
| sendfox | `connecteurs/sendfox` | SecretText | 21 | 2 | 0 |
| getresponse | `connecteurs/getresponse` | CustomAuth | 0 | 5 | 0 |
| omnisend | `connecteurs/omnisend` | SecretText | 3 | 2 | 0 |
| typefully | `connecteurs/typefully` | SecretText | 5 | 3 | 1 |
| feedhive | `connecteurs/feedhive` | SecretText | 3 | 4 | 2 |
| pushbullet | `connecteurs/pushbullet` | SecretText | 5 | 5 | 1 |
| retable | `connecteurs/retable` | SecretText | 5 | 1 | 0 |
| softr | `connecteurs/softr` | SecretText | 3 | 28 | 1 |
| glide | `connecteurs/glide` | SecretText | 1 | 4 | 0 |
| ninox | `connecteurs/ninox` | SecretText | 3 | 4 | 1 |
| clicksend | `connecteurs/clicksend` | BasicAuth | 1 | 8 | 1 |
| telnyx | `connecteurs/telnyx` | SecretText | 1 | 1 | 1 |
| everhour | `connecteurs/everhour` | SecretText | 3 | 0 | 0 |
| motion | `connecteurs/motion` | SecretText | 2 | 4 | 1 |
| mem | `connecteurs/mem` | SecretText | 3 | 17 | 2 |
| savvycal | `connecteurs/savvycal` | CustomAuth | 8 | 6 | 3 |
| tidycal | `connecteurs/tidycal` | SecretText | 0 | 0 | 3 |
| fillout-forms | `connecteurs/fillout-forms` | SecretText | 0 | 3 | 1 |
| meistertask | `connecteurs/meistertask` | OAuth2 | 4 | 8 | 9 |

### Paquet 4 : Services connus : agenda, données, ventes et communication

| Pièce | Connecteur | Authentification | Actions converties | Actions écartées | Déclencheurs |
|---|---|---|---|---|---|
| cal-com | `connecteurs/cal-com` | SecretText | 17 | 8 | 3 |
| google-bigquery | `connecteurs/google-bigquery` | OAuth2 | 0 | 9 | 4 |
| surveymonkey | `connecteurs/surveymonkey` | OAuth2 | 0 | 0 | 1 |
| hootsuite | `connecteurs/hootsuite` | OAuth2 | 1 | 2 | 2 |
| constant-contact | `connecteurs/constant-contact` | OAuth2 | 1 | 0 | 0 |
| salesloft | `connecteurs/salesloft` | SecretText | 1 | 6 | 0 |
| aircall | `connecteurs/aircall` | BasicAuth | 0 | 7 | 5 |
| webex | `connecteurs/webex` | OAuth2 | 3 | 2 | 2 |
| grok-xai | `connecteurs/grok-xai` | SecretText | 0 | 4 | 0 |
| clay | `connecteurs/clay` | SecretText | 0 | 3 | 1 |
| smartlead | `connecteurs/smartlead` | SecretText | 0 | 20 | 1 |
| acuity-scheduling | `connecteurs/acuity-scheduling` | OAuth2 | 1 | 6 | 2 |
| sage-accounting | `connecteurs/sage-accounting` | OAuth2 | 6 | 23 | 8 |
| lokalise | `connecteurs/lokalise` | SecretText | 4 | 7 | 3 |
| missive | `connecteurs/missive` | SecretText | 0 | 5 | 5 |
| knock | `connecteurs/knock` | SecretText | 0 | 6 | 0 |
| vapi | `connecteurs/vapi` | SecretText | 0 | 3 | 0 |
| buttondown | `connecteurs/buttondown` | SecretText | 0 | 3 | 3 |
| circle | `connecteurs/circle` | SecretText | 5 | 1 | 2 |

### Paquet 5 : IA, voix et extraction de données

| Pièce | Connecteur | Authentification | Actions converties | Actions écartées | Déclencheurs |
|---|---|---|---|---|---|
| clarifai | `connecteurs/clarifai` | SecretText | 0 | 9 | 0 |
| chatbase | `connecteurs/chatbase` | SecretText | 3 | 1 | 0 |
| gladia | `connecteurs/gladia` | SecretText | 0 | 2 | 0 |
| murf-api | `connecteurs/murf-api` | SecretText | 2 | 2 | 0 |
| photoroom | `connecteurs/photoroom` | CustomAuth | 1 | 3 | 0 |
| browse-ai | `connecteurs/browse-ai` | SecretText | 2 | 1 | 2 |
| skyvern | `connecteurs/skyvern` | SecretText | 3 | 2 | 0 |
| supadata | `connecteurs/supadata` | SecretText | 0 | 15 | 0 |
| cometapi | `connecteurs/cometapi` | SecretText | 0 | 1 | 0 |
| straico | `connecteurs/straico` | SecretText | 0 | 16 | 0 |
| image-router | `connecteurs/image-router` | SecretText | 5 | 5 | 0 |
| griptape | `connecteurs/griptape` | SecretText | 2 | 2 | 4 |
| valyu | `connecteurs/valyu` | SecretText | 1 | 5 | 0 |
| vlm-run | `connecteurs/vlm-run` | SecretText | 0 | 5 | 0 |
| camb-ai | `connecteurs/camb-ai` | SecretText | 0 | 4 | 0 |
| scrapegrapghai | `connecteurs/scrapegrapghai` | SecretText | 16 | 7 | 0 |
| alt-text-ai | `connecteurs/alt-text-ai` | SecretText | 0 | 1 | 0 |
| parseur | `connecteurs/parseur` | SecretText | 15 | 15 | 5 |
| enrichlayer | `connecteurs/enrichlayer` | SecretText | 25 | 0 | 0 |

### Paquet 6 : Marketing, analyse et produit

| Pièce | Connecteur | Authentification | Actions converties | Actions écartées | Déclencheurs |
|---|---|---|---|---|---|
| elastic-email | `connecteurs/elastic-email` | SecretText | 3 | 7 | 0 |
| fathom-analytics | `connecteurs/fathom-analytics` | SecretText | 4 | 1 | 0 |
| fathom | `connecteurs/fathom` | SecretText | 0 | 13 | 1 |
| granola | `connecteurs/granola` | SecretText | 0 | 2 | 2 |
| slite | `connecteurs/slite` | SecretText | 0 | 8 | 0 |
| zeplin | `connecteurs/zeplin` | SecretText | 2 | 3 | 2 |
| katana | `connecteurs/katana` | SecretText | 1 | 2 | 0 |
| truelayer | `connecteurs/truelayer` | OAuth2 | 27 | 11 | 0 |
| tapfiliate | `connecteurs/tapfiliate` | SecretText | 1 | 3 | 0 |
| woodpecker | `connecteurs/woodpecker` | SecretText | 2 | 3 | 20 |
| reachinbox | `connecteurs/reachinbox` | SecretText | 2 | 10 | 7 |
| respond-io | `connecteurs/respond-io` | CustomAuth | 2 | 6 | 7 |
| plunk | `connecteurs/plunk` | CustomAuth | 1 | 3 | 0 |
| beamer | `connecteurs/beamer` | SecretText | 1 | 3 | 1 |
| frill | `connecteurs/frill` | SecretText | 0 | 8 | 2 |
| senja | `connecteurs/senja` | SecretText | 2 | 8 | 1 |
| placid | `connecteurs/placid` | SecretText | 0 | 7 | 0 |
| robolly | `connecteurs/robolly` | SecretText | 2 | 8 | 0 |
| serpstat | `connecteurs/serpstat` | SecretText | 0 | 2 | 0 |

### Paquet 7 : Formulaires, rendez-vous et outils d'équipe

| Pièce | Connecteur | Authentification | Actions converties | Actions écartées | Déclencheurs |
|---|---|---|---|---|---|
| kizeo-forms | `connecteurs/kizeo-forms` | SecretText | 0 | 10 | 6 |
| add-event | `connecteurs/add-event` | SecretText | 2 | 6 | 2 |
| waitwhile | `connecteurs/waitwhile` | SecretText | 3 | 1 | 2 |
| deftform | `connecteurs/deftform` | SecretText | 4 | 3 | 1 |
| surveytale | `connecteurs/surveytale` | SecretText | 0 | 0 | 3 |
| uscreen | `connecteurs/uscreen` | SecretText | 0 | 2 | 5 |
| intruder | `connecteurs/intruder` | SecretText | 1 | 4 | 0 |
| ninety | `connecteurs/ninety` | SecretText | 1 | 12 | 3 |
| appfollow | `connecteurs/appfollow` | SecretText | 2 | 0 | 2 |
| bonjoro | `connecteurs/bonjoro` | CustomAuth | 0 | 1 | 0 |
| editionguard | `connecteurs/editionguard` | SecretText | 1 | 0 | 0 |
| timelines-ai | `connecteurs/timelines-ai` | SecretText | 3 | 7 | 7 |
| slidespeak | `connecteurs/slidespeak` | SecretText | 1 | 3 | 1 |
| presentation | `connecteurs/presentation` | SecretText | 0 | 16 | 1 |
| wafeq | `connecteurs/wafeq` | SecretText | 2 | 12 | 4 |
| sendr | `connecteurs/sendr` | SecretText | 5 | 13 | 4 |
| promotekit | `connecteurs/promotekit` | SecretText | 12 | 1 | 3 |

### Paquet 8 : Assistants IA et agents

| Pièce | Connecteur | Authentification | Actions converties | Actions écartées | Déclencheurs |
|---|---|---|---|---|---|
| air-ops | `connecteurs/air-ops` | SecretText | 0 | 3 | 0 |
| chatling | `connecteurs/chatling` | SecretText | 1 | 1 | 2 |
| chatnode | `connecteurs/chatnode` | SecretText | 1 | 0 | 0 |
| chatsistant | `connecteurs/chatsistant` | SecretText | 0 | 1 | 1 |
| chaindesk | `connecteurs/chaindesk` | SecretText | 2 | 1 | 0 |
| aidbase | `connecteurs/aidbase` | SecretText | 0 | 6 | 8 |
| guidelite | `connecteurs/guidelite` | SecretText | 1 | 0 | 1 |
| raia-ai | `connecteurs/raia-ai` | SecretText | 1 | 1 | 0 |
| swarmnode | `connecteurs/swarmnode` | SecretText | 1 | 1 | 0 |
| cody | `connecteurs/cody` | SecretText | 21 | 4 | 0 |
| promptmate | `connecteurs/promptmate` | SecretText | 8 | 0 | 1 |
| prompthub | `connecteurs/prompthub` | SecretText | 0 | 4 | 0 |
| openmic-ai | `connecteurs/openmic-ai` | SecretText | 3 | 2 | 1 |
| fliqr-ai | `connecteurs/fliqr-ai` | SecretText | 2 | 0 | 0 |
| sofya | `connecteurs/sofya` | SecretText | 3 | 1 | 0 |
| strale | `connecteurs/strale` | SecretText | 0 | 4 | 0 |
| lobstermail | `connecteurs/lobstermail` | SecretText | 5 | 4 | 5 |
| fragment | `connecteurs/fragment` | SecretText | 3 | 2 | 2 |

### Paquet 9 : Outils divers : données, messagerie et suivi

| Pièce | Connecteur | Authentification | Actions converties | Actions écartées | Déclencheurs |
|---|---|---|---|---|---|
| simpliroute | `connecteurs/simpliroute` | SecretText | 30 | 4 | 0 |
| whatsscale | `connecteurs/whatsscale` | SecretText | 18 | 37 | 5 |
| pubrio | `connecteurs/pubrio` | SecretText | 17 | 10 | 1 |
| linkupapi | `connecteurs/linkupapi` | SecretText | 8 | 3 | 2 |
| produktly | `connecteurs/produktly` | SecretText | 8 | 6 | 4 |
| quizell | `connecteurs/quizell` | SecretText | 4 | 3 | 0 |
| socialkit | `connecteurs/socialkit` | SecretText | 3 | 1 | 0 |
| sardis | `connecteurs/sardis` | SecretText | 2 | 3 | 0 |
| tidely | `connecteurs/tidely` | SecretText | 2 | 0 | 0 |
| sessions-us | `connecteurs/sessions-us` | SecretText | 1 | 2 | 13 |
| floqer | `connecteurs/floqer` | SecretText | 0 | 3 | 0 |
| gender-api | `connecteurs/gender-api` | SecretText | 0 | 5 | 0 |
| peekshot | `connecteurs/peekshot` | SecretText | 0 | 1 | 0 |
| saastic | `connecteurs/saastic` | SecretText | 0 | 2 | 0 |
| time-ops | `connecteurs/time-ops` | SecretText | 0 | 5 | 4 |
| uxsniff | `connecteurs/uxsniff` | SecretText | 0 | 0 | 2 |
| validatedmails | `connecteurs/validatedmails` | SecretText | 0 | 1 | 0 |
| xquik | `connecteurs/xquik` | SecretText | 0 | 6 | 0 |

162 pièces publiées en 9 paquets.

## Connecteurs faits main : versions comparées

| Pièce | Connecteur | Actions candidates (à relire avant tout ajout) |
|---|---|---|
| airtable | `connecteurs/airtable` | get_current_user, create_field, list_record_comments |
| mistral-ai | `connecteurs/mistral` | list_models |
| openai | `connecteurs/openai` | — |
| todoist | `connecteurs/todoist` | delete_task, reopen_task, get_task, get_project, unarchive_project, update_section, get_section, delete_section, get_label, delete_label, rename_shared_label, remove_shared_label, create_task_comment, create_project_comment, get_comment, get_productivity_stats |

## Écartées, par raison

| Raison | Pièces |
|---|---|
| `sans_appel_libre` | 248 |
| `pas_de_test` | 141 |
| `hote_variable` | 38 |
| `auth_composee` | 29 |
| `oauth2_props` | 29 |
| `condition` | 13 |
| `typeof_symbolique` | 13 |
| `oauth2_scopes` | 11 |
| `adresse_saisie` | 8 |
| `basic_forme` | 6 |
| `plusieurs_secrets` | 6 |
| `basic_cle_seule` | 5 |
| `index_symbolique` | 5 |
| `relecture` | 4 |
| `auth_forme` | 3 |
| `auth_membre` | 3 |
| `nom_inconnu` | 3 |
| `regexp` | 3 |
| `auth_illisible` | 2 |
| `paquet_externe` | 2 |
| `sans_auth` | 2 |
| `affectation_module` | 1 |
| `auth_absente` | 1 |
| `classe` | 1 |
| `encodeURIComponent` | 1 |
| `erreur_levee` | 1 |
| `JSON.parse` | 1 |
| `oauth2_donnees` | 1 |
| `String` | 1 |
| `texte_symbolique` | 1 |

## Actions écartées, par raison

| Raison | Actions |
|---|---|
| `piece_ecartee` | 8534 |
| `condition` | 1162 |
| `typeof_symbolique` | 543 |
| `new` | 449 |
| `valeur_composee` | 445 |
| `defaut_symbolique` | 192 |
| `instruction` | 112 |
| `nom_inconnu` | 110 |
| `Array.isArray` | 105 |
| `appel` | 97 |
| `paquet_externe` | 77 |
| `String` | 69 |
| `appel_externe` | 68 |
| `classe` | 67 |
| `operation_symbolique` | 52 |
| `corps_vide` | 51 |
| `url_hors_base` | 35 |
| `regexp` | 34 |
| `calcul` | 33 |
| `methode_liste` | 28 |
| `Object.entries` | 24 |
| `membre_de_fonction` | 19 |
| `texte_symbolique` | 17 |
| `Object.keys` | 15 |
| `erreur_levee` | 14 |
| `action_double` | 13 |
| `auth_differente` | 13 |
| `corps_non_json` | 13 |
| `etalement` | 13 |
| `secret_dans_corps` | 12 |
| `syntaxe` | 12 |
| `acces_symbolique` | 10 |
| `rendu_different` | 9 |
| `propriete` | 8 |
| `boucle` | 6 |
| `corps_delete` | 5 |
| `switch_symbolique` | 5 |
| `affectation_conditionnelle` | 4 |
| `type_nombre` | 4 |
| `essai_concret` | 3 |
| `oauth2_donnees` | 3 |
| `secret_dans_url` | 3 |
| `valeur_nulle` | 3 |
| `auth_en_texte` | 2 |
| `Boolean` | 2 |
| `index_symbolique` | 2 |
| `plusieurs_requetes` | 2 |
| `reponse_binaire` | 2 |
| `schema` | 2 |
| `url_calculee` | 2 |
| `auth_composee` | 1 |
| `defaut_ambigu` | 1 |
| `JSON.parse` | 1 |
| `Object.values` | 1 |
| `query` | 1 |
| `replace` | 1 |
| `type_texte` | 1 |

## À faire

- 0 pièces converties pas encore rangées dans un paquet (`paquets.yaml`) : —.
- Déclencheurs (webhooks entrants, sondage) : lot suivant, listés par pièce dans `import-report.json`.
- Pièces écartées : voir les raisons ci-dessus et le détail de chaque pièce dans `import-report.json`.
