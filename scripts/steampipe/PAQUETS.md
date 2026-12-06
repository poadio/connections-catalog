# Paquets de plugins Steampipe

Écrit par scripts/steampipe/import.mjs.

## Paquet 1

| Plugin | Version | Type | Résultat | Tables | Remarque |
|---|---|---|---|---:|---|
| turbot/steampipe-plugin-slack | v1.3.0 | slack | ajouté au type existant | 8 |  |
| turbot/steampipe-plugin-hubspot | v1.3.1 | hubspot | ajouté au type existant | 15 |  |
| turbot/steampipe-plugin-openai | v1.3.0 | openai | ajouté au type existant | 3 |  |
| turbot/steampipe-plugin-pagerduty | v1.4.0 | pagerduty | ajouté au type existant | 15 |  |
| turbot/steampipe-plugin-cloudflare | v1.6.2 | cloudflare | ajouté au type existant | 29 |  |
| turbot/steampipe-plugin-datadog | v1.3.0 | datadog | nouveau type | 12 |  |
| turbot/steampipe-plugin-linear | v1.3.0 | linear | nouveau type | 10 |  |
| turbot/steampipe-plugin-zendesk | v1.3.0 | zendesk | nouveau type | 8 |  |
| turbot/steampipe-plugin-shopify | v1.3.0 | shopify | nouveau type | 9 |  |
| turbot/steampipe-plugin-okta | v1.4.0 | okta | nouveau type | 20 |  |
| turbot/steampipe-plugin-digitalocean | v1.3.0 | digitalocean | nouveau type | 24 |  |
| turbot/steampipe-plugin-tailscale | v1.3.0 | tailscale | nouveau type | 7 |  |
| turbot/steampipe-plugin-vercel | v1.3.0 | vercel | nouveau type | 7 |  |
| turbot/steampipe-plugin-heroku | v1.3.0 | heroku | nouveau type | 12 |  |
| turbot/steampipe-plugin-trello | v1.3.0 | trello | nouveau type | 13 |  |
| turbot/steampipe-plugin-twilio | v1.3.0 | twilio | nouveau type | 14 |  |
| turbot/steampipe-plugin-bitbucket | v1.4.0 | bitbucket | nouveau type | 13 |  |
| turbot/steampipe-plugin-sentry | v1.3.0 | sentry | nouveau type | 9 |  |
| turbot/steampipe-plugin-hackernews | v1.3.0 | hackernews | nouveau type | 8 |  |
| turbot/steampipe-plugin-ipinfo | v1.3.0 | ipinfo | nouveau type | 2 |  |

## Paquet 2

| Plugin | Version | Type | Résultat | Tables | Remarque |
|---|---|---|---|---:|---|
| turbot/steampipe-plugin-aws | v1.38.0 | aws | nouveau type | 589 |  |
| turbot/steampipe-plugin-azure | v1.19.0 | azure | nouveau type | 181 |  |
| turbot/steampipe-plugin-gcp | v1.15.0 | gcp | nouveau type | 123 |  |
| turbot/steampipe-plugin-azuread | v1.11.1 | azuread | nouveau type | 32 |  |
| turbot/steampipe-plugin-microsoft365 | v1.3.0 | microsoft365 | nouveau type | 22 |  |
| turbot/steampipe-plugin-googleworkspace | v1.4.0 | googleworkspace | nouveau type | 15 |  |
| ellisvalentiner/steampipe-plugin-confluence | v0.0.12 | confluence | nouveau type | 7 |  |
| turbot/steampipe-plugin-salesforce | v1.3.1 | salesforce | nouveau type | 24 |  |
| turbot/steampipe-plugin-servicenow | v1.3.1 | servicenow | nouveau type | 19 |  |
| turbot/steampipe-plugin-mongodbatlas | v1.3.0 | mongodbatlas | nouveau type | 12 |  |
| turbot/steampipe-plugin-newrelic | v1.3.0 | newrelic | nouveau type | 15 |  |
| turbot/steampipe-plugin-auth0 | v1.2.0 | auth0 | nouveau type | 15 |  |
| turbot/steampipe-plugin-circleci | v1.3.0 | circleci | nouveau type | 8 |  |
| turbot/steampipe-plugin-mailchimp | v1.3.0 | mailchimp | nouveau type | 12 |  |
| turbot/steampipe-plugin-jumpcloud | v1.3.0 | jumpcloud | nouveau type | 9 |  |
| turbot/steampipe-plugin-fly | v1.3.0 | fly | nouveau type | 9 |  |
| turbot/steampipe-plugin-algolia | v1.3.0 | algolia | nouveau type | 5 |  |
| turbot/steampipe-plugin-launchdarkly | v1.3.0 | launchdarkly | nouveau type | 7 |  |
| turbot/steampipe-plugin-azuredevops | v1.3.0 | azuredevops | nouveau type | 13 |  |
| turbot/steampipe-plugin-duo | v1.3.0 | duo | nouveau type | 11 |  |
| turbot/steampipe-plugin-wiz | v1.5.0 | wiz | nouveau type | 14 |  |
| turbot/steampipe-plugin-godaddy | v1.3.0 | godaddy | nouveau type | 6 |  |
| francois2metz/steampipe-plugin-gandi | v1.1.0 | gandi | nouveau type | 6 |  |
| turbot/steampipe-plugin-dockerhub | v1.3.0 | dockerhub | nouveau type | 4 |  |
| turbot/steampipe-plugin-abuseipdb | v1.3.0 | abuseipdb | nouveau type | 4 |  |
| theapsgroup/steampipe-plugin-clickup | v0.1.0 | clickup | nouveau type | 11 |  |
| turbot/steampipe-plugin-kubernetes | v1.8.0 | kubernetes | écarté |  | configuration par fichier kubeconfig (config_path) et hôte du cluster variable ; schéma dynamique |
| turbot/steampipe-plugin-terraform | v1.2.0 | terraform | écarté |  | lit des fichiers locaux (configurations, états), pas une API |
| turbot/steampipe-plugin-snowflake | v1.3.0 | snowflake | écarté |  | hôtes incertains : le pilote Snowflake joint aussi des répondeurs OCSP et des stockages de résultats (S3, GCS, Azure) selon le compte |
| theapsgroup/steampipe-plugin-gitlab | v0.6.0 | gitlab | écarté |  | impossibilité réelle avec la connexion OAuth existante : le plugin envoie son jeton en PRIVATE-TOKEN (go-gitlab NewClient), en-tête que GitLab réserve aux jetons personnels ; un jeton OAuth n'y est pas accepté (seulement en Authorization: Bearer). À trancher : champ « jeton personnel » facultatif sur le type gitlab, ou plugin modifié |
| francois2metz/steampipe-plugin-airtable | v0.7.0 | airtable | écarté |  | impossibilité réelle : schéma dynamique (SchemaModeDynamic), les tables sont celles des bases du compte ; aucune table sans configuration, rien à décrire dans le catalogue |
