# Conversion des pièces Activepieces : avancement

Fichier écrit par `node scripts/import-activepieces/index.mjs` ; ne pas modifier à la main.

| | |
|---|---|
| Pièces lues | 749 |
| Converties | 166 |
| Déjà au catalogue (faites main, version comparée dans `compare/`) | 4 |
| Écartées | 579 |
| Actions converties | 1035 |
| Actions écartées | 12496 |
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

52 pièces publiées en 3 paquets.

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
| `piece_ecartee` | 8483 |
| `condition` | 1168 |
| `typeof_symbolique` | 570 |
| `new` | 450 |
| `valeur_composee` | 446 |
| `defaut_symbolique` | 194 |
| `instruction` | 112 |
| `nom_inconnu` | 111 |
| `Array.isArray` | 105 |
| `appel` | 98 |
| `paquet_externe` | 77 |
| `String` | 69 |
| `appel_externe` | 68 |
| `classe` | 67 |
| `operation_symbolique` | 52 |
| `corps_vide` | 51 |
| `regexp` | 35 |
| `url_hors_base` | 35 |
| `calcul` | 33 |
| `methode_liste` | 28 |
| `Object.entries` | 24 |
| `membre_de_fonction` | 19 |
| `texte_symbolique` | 17 |
| `erreur_levee` | 16 |
| `Object.keys` | 15 |
| `action_double` | 13 |
| `auth_differente` | 13 |
| `corps_non_json` | 13 |
| `etalement` | 13 |
| `secret_dans_corps` | 12 |
| `syntaxe` | 12 |
| `acces_symbolique` | 10 |
| `propriete` | 8 |
| `corps_delete` | 7 |
| `boucle` | 6 |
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

- 114 pièces converties pas encore rangées dans un paquet (`paquets.yaml`) : simpliroute, truelayer, enrichlayer, cody, whatsscale, cal-com, pubrio, scrapegrapghai, parseur, promotekit, linkupapi, produktly, promptmate, sage-accounting, circle, image-router, lobstermail, sendr, deftform, elastic-email, fathom-analytics, lokalise, quizell, aianswer, chatbase, fragment, omni-co, openmic-ai, skyvern, socialkit, sofya, timelines-ai, waitwhile, webex, add-event, appfollow, browse-ai, chaindesk, fliqr-ai, griptape, murf-api, reachinbox, respond-io, robolly, sardis, senja, tidely, wafeq, woodpecker, zeplin, acuity-scheduling, beamer, chatling, chatnode, constant-contact, editionguard, guidelite, hootsuite, intruder, katana, ninety, photoroom, plunk, raia-ai, salesloft, sessions-us, slidespeak, swarmnode, tapfiliate, valyu, vouchery-io, aidbase, air-ops, aircall, alt-text-ai, bonjoro, buttondown, camb-ai, chatsistant, clarifai, clay, cometapi, fathom, floqer, frill, gender-api, gladia, google-bigquery, granola, grok-xai, kizeo-forms, knock, missive, peekshot, placid, presentation, prompthub, saastic, serpstat, slite, smartlead, straico, strale, supadata, surveymonkey, surveytale, time-ops, toggl-track, uscreen, uxsniff, validatedmails, vapi, vlm-run, xquik.
- Déclencheurs (webhooks entrants, sondage) : lot suivant, listés par pièce dans `import-report.json`.
- Pièces écartées : voir les raisons ci-dessus et le détail de chaque pièce dans `import-report.json`.
