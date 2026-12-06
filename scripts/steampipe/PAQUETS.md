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
| turbot/steampipe-plugin-zendesk | v1.3.0 | zendesk | écarté |  | pas d'appel « Tester » possible : un jeton d'API Zendesk s'envoie en Basic avec l'identifiant « email/token », que l'auth de meta ne compose pas (le plugin, lui, veut l'adresse seule) |
| turbot/steampipe-plugin-shopify | v1.3.0 | shopify | nouveau type | 9 |  |
| turbot/steampipe-plugin-okta | v1.4.0 | okta | nouveau type | 20 |  |
| turbot/steampipe-plugin-digitalocean | v1.3.0 | digitalocean | nouveau type | 24 |  |
| turbot/steampipe-plugin-tailscale | v1.3.0 | tailscale | nouveau type | 7 |  |
| turbot/steampipe-plugin-vercel | v1.3.0 | vercel | nouveau type | 7 |  |
| turbot/steampipe-plugin-heroku | v1.3.0 | heroku | nouveau type | 12 |  |
| turbot/steampipe-plugin-trello | v1.3.0 | trello | écarté |  | pas d'appel « Tester » possible : chaque appel porte deux secrets (clé et jeton), que l'auth de meta ne compose pas |
| turbot/steampipe-plugin-twilio | v1.3.0 | twilio | nouveau type | 14 |  |
| turbot/steampipe-plugin-bitbucket | v1.4.0 | bitbucket | nouveau type | 13 |  |
| turbot/steampipe-plugin-sentry | v1.3.0 | sentry | nouveau type | 9 |  |
| turbot/steampipe-plugin-hackernews | v1.3.0 | hackernews | nouveau type | 8 |  |
| turbot/steampipe-plugin-ipinfo | v1.3.0 | ipinfo | nouveau type | 2 |  |
