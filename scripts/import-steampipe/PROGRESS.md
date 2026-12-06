# Avancement de la reprise des tables Steampipe

Écrit à partir de `import-report.json` et des tables du dépôt. « auto » : écrite par `scripts/import-steampipe` ; « main » : écrite ou reprise à la main ; « à écrire » : extraite (colonnes, clés) mais appels HTTP à écrire.

| Plugin | Licence | Version | Tables du plugin | Publiées | Dont auto | À écrire |
|---|---|---|---|---|---|---|
| francois2metz/steampipe-plugin-ovh | Apache-2.0 | v0.14.0 | 24 | 23 | 21 | 1 |
| turbot/steampipe-plugin-github | Apache-2.0 | v1.11.2 | 73 | 3 | 0 | 70 |
| turbot/steampipe-plugin-jira | Apache-2.0 | v2.0.5 | 18 | 2 | 0 | 16 |
| turbot/steampipe-plugin-stripe | Apache-2.0 | v1.3.0 | 9 | 3 | 0 | 6 |

## Tables publiées

- **ovh** : bill (main), bill_detail, ceph, cloud_ai_app, cloud_ai_job, cloud_ai_notebook, cloud_data_job, cloud_database, cloud_flavor, cloud_image, cloud_instance, cloud_postgres, cloud_project, cloud_region, cloud_ssh_key, cloud_storage_s3, cloud_storage_swift, cloud_volume, cloud_volume_snapshot, dedicated_server (main), log_self, refund, refund_detail
- **github** : issues (main), pull_requests (main), repositories (main)
- **jira** : issues (main), projects (main)
- **stripe** : charges (main), customers (main), invoices (main)

## Restant

- ovh : iam_resource (API v2, `/v2/iam/resource`, hors de l'adresse de base `/1.0`).
- github, jira, stripe : le plugin passe par GraphQL ou par la bibliothèque du service ; colonnes et clés extraites automatiquement (voir `import-report.json` après une conversion), appels REST à écrire à la main. Seules les tables du lot 1 sont écrites.

## Classement des plugins (automatique ou à la main)

Passés en revue le 06/12/2026 : les plugins de Turbot et ceux de la communauté sous licence Apache 2.0, MIT ou BSD, non archivés, qui ont des tables (209 plugins) ; ceux dont GitHub ne reconnaît pas la licence (43) ou sous GPL, MPL sont écartés. « automatique » : `scripts/import-steampipe` écrit des tables sans ambiguïté (appels REST `client.Get(fmt.Sprintf(…))`). Classement refait par `go run . -write=false` sur un clone de chaque plugin, plus un relevé des appels HTTP directs et de GraphQL.

automatique : 1 · à la main : 163 · à la main (convertisseur à étendre) : 45

| Plugin | Licence | Étoiles | Tables | Classement | Pourquoi |
|---|---|---:|---:|---|---|
| francois2metz/steampipe-plugin-ovh | Apache-2.0 | 10 | 24 | automatique | 22 tables converties sans ambiguïté (client REST, chemins fmt.Sprintf) |
| turbot/steampipe-plugin-aws | Apache-2.0 | 231 | 595 | à la main | GraphQL |
| turbot/steampipe-plugin-github | Apache-2.0 | 90 | 73 | à la main | GraphQL |
| turbot/steampipe-plugin-kubernetes | Apache-2.0 | 64 | 40 | à la main | bibliothèque Go du service (SDK) |
| turbot/steampipe-plugin-gcp | Apache-2.0 | 48 | 124 | à la main | bibliothèque Go du service (SDK) |
| turbot/steampipe-plugin-azure | Apache-2.0 | 40 | 184 | à la main (convertisseur à étendre) | appels HTTP regroupés dans une fonction d’aide |
| turbot/steampipe-plugin-sdk | Apache-2.0 | 40 | 7 | à la main | bibliothèque Go du service (SDK) |
| turbot/steampipe-plugin-googlesheets | Apache-2.0 | 32 | 4 | à la main | bibliothèque Go du service (SDK) |
| turbot/steampipe-plugin-terraform | Apache-2.0 | 30 | 7 | à la main | bibliothèque Go du service (SDK) |
| turbot/steampipe-plugin-shodan | Apache-2.0 | 29 | 12 | à la main | bibliothèque Go du service (SDK) |
| turbot/steampipe-plugin-jira | Apache-2.0 | 26 | 18 | à la main | bibliothèque Go du service (SDK) |
| theapsgroup/steampipe-plugin-gitlab | Apache-2.0 | 25 | 39 | à la main | bibliothèque Go du service (SDK) |
| turbot/steampipe-plugin-net | Apache-2.0 | 25 | 6 | à la main (convertisseur à étendre) | appels HTTP regroupés dans une fonction d’aide |
| turbot/steampipe-plugin-virustotal | Apache-2.0 | 23 | 5 | à la main | bibliothèque Go du service (SDK) |
| turbot/steampipe-plugin-csv | Apache-2.0 | 22 | 1 | à la main | bibliothèque Go du service (SDK) |
| turbot/steampipe-plugin-googleworkspace | Apache-2.0 | 22 | 15 | à la main | bibliothèque Go du service (SDK) |
| turbot/steampipe-plugin-prometheus | Apache-2.0 | 20 | 8 | à la main | bibliothèque Go du service (SDK) |
| turbot/steampipe-plugin-stripe | Apache-2.0 | 20 | 9 | à la main | bibliothèque Go du service (SDK) |
| turbot/steampipe-plugin-code | Apache-2.0 | 19 | 1 | à la main (convertisseur à étendre) | appels HTTP regroupés dans une fonction d’aide |
| turbot/steampipe-plugin-oci | Apache-2.0 | 19 | 166 | à la main | bibliothèque Go du service (SDK) |
| turbot/steampipe-plugin-hackernews | Apache-2.0 | 18 | 8 | à la main (convertisseur à étendre) | appels HTTP regroupés dans une fonction d’aide |
| turbot/steampipe-plugin-slack | Apache-2.0 | 18 | 8 | à la main | bibliothèque Go du service (SDK) |
| turbot/steampipe-plugin-twitter | Apache-2.0 | 18 | 7 | à la main | bibliothèque Go du service (SDK) |
| turbot/steampipe-plugin-whois | Apache-2.0 | 18 | 2 | à la main | bibliothèque Go du service (SDK) |
| francois2metz/steampipe-plugin-airtable | Apache-2.0 | 17 | 3 | à la main | bibliothèque Go du service (SDK) |
| turbot/steampipe-plugin-reddit | Apache-2.0 | 17 | 16 | à la main | bibliothèque Go du service (SDK) |
| turbot/steampipe-plugin-alicloud | Apache-2.0 | 15 | 68 | à la main | bibliothèque Go du service (SDK) |
| theapsgroup/steampipe-plugin-vault | Apache-2.0 | 14 | 9 | à la main | bibliothèque Go du service (SDK) |
| turbot/steampipe-plugin-mastodon | Apache-2.0 | 14 | 26 | à la main | bibliothèque Go du service (SDK) |
| turbot/steampipe-plugin-scaleway | Apache-2.0 | 14 | 28 | à la main (convertisseur à étendre) | appels HTTP regroupés dans une fonction d’aide |
| turbot/steampipe-plugin-cloudflare | Apache-2.0 | 13 | 29 | à la main | bibliothèque Go du service (SDK) |
| turbot/steampipe-plugin-finance | Apache-2.0 | 13 | 5 | à la main | bibliothèque Go du service (SDK) |
| turbot/steampipe-plugin-googledirectory | Apache-2.0 | 13 | 9 | à la main | bibliothèque Go du service (SDK) |
| turbot/steampipe-plugin-zendesk | Apache-2.0 | 13 | 8 | à la main | bibliothèque Go du service (SDK) |
| francois2metz/steampipe-plugin-scalingo | Apache-2.0 | 12 | 32 | à la main | bibliothèque Go du service (SDK) |
| turbot/steampipe-plugin-datadog | Apache-2.0 | 12 | 12 | à la main (convertisseur à étendre) | appels HTTP regroupés dans une fonction d’aide |
| turbot/steampipe-plugin-rss | Apache-2.0 | 12 | 2 | à la main | bibliothèque Go du service (SDK) |
| turbot/steampipe-plugin-salesforce | Apache-2.0 | 12 | 25 | à la main (convertisseur à étendre) | appels HTTP regroupés dans une fonction d’aide |
| turbot/steampipe-plugin-steampipe | Apache-2.0 | 12 | 2 | à la main (convertisseur à étendre) | appels HTTP regroupés dans une fonction d’aide |
| turbot/steampipe-plugin-config | Apache-2.0 | 11 | 8 | à la main | bibliothèque Go du service (SDK) |
| turbot/steampipe-plugin-exec | Apache-2.0 | 11 | 2 | à la main | bibliothèque Go du service (SDK) |
| turbot/steampipe-plugin-azuread | Apache-2.0 | 10 | 32 | à la main | bibliothèque Go du service (SDK) |
| turbot/steampipe-plugin-crtsh | Apache-2.0 | 10 | 5 | à la main | bibliothèque Go du service (SDK) |
| turbot/steampipe-plugin-grafana | Apache-2.0 | 10 | 9 | à la main | bibliothèque Go du service (SDK) |
| turbot/steampipe-plugin-imap | Apache-2.0 | 10 | 2 | à la main | bibliothèque Go du service (SDK) |
| turbot/steampipe-plugin-linkedin | Apache-2.0 | 10 | 1 | à la main | bibliothèque Go du service (SDK) |
| turbot/steampipe-plugin-trivy | Apache-2.0 | 10 | 7 | à la main | bibliothèque Go du service (SDK) |
| jreyesr/steampipe-plugin-samplerest | Apache-2.0 | 9 | 1 | à la main | bibliothèque Go du service (SDK) |
| turbot/steampipe-plugin-digitalocean | Apache-2.0 | 9 | 24 | à la main | bibliothèque Go du service (SDK) |
| turbot/steampipe-plugin-hypothesis | Apache-2.0 | 9 | 2 | à la main | bibliothèque Go du service (SDK) |
| turbot/steampipe-plugin-openai | Apache-2.0 | 9 | 3 | à la main (convertisseur à étendre) | appels HTTP regroupés dans une fonction d’aide |
| turbot/steampipe-plugin-openapi | Apache-2.0 | 9 | 11 | à la main | bibliothèque Go du service (SDK) |
| ellisvalentiner/steampipe-plugin-confluence | Apache-2.0 | 8 | 7 | à la main (convertisseur à étendre) | appels HTTP regroupés dans une fonction d’aide |
| turbot/steampipe-plugin-abuseipdb | Apache-2.0 | 8 | 4 | à la main (convertisseur à étendre) | appels HTTP regroupés dans une fonction d’aide |
| turbot/steampipe-plugin-crowdstrike | Apache-2.0 | 8 | 8 | à la main | bibliothèque Go du service (SDK) |
| turbot/steampipe-plugin-docker | Apache-2.0 | 8 | 11 | à la main | bibliothèque Go du service (SDK) |
| turbot/steampipe-plugin-ipstack | Apache-2.0 | 8 | 2 | à la main | bibliothèque Go du service (SDK) |
| turbot/steampipe-plugin-ldap | Apache-2.0 | 8 | 3 | à la main | bibliothèque Go du service (SDK) |
| turbot/steampipe-plugin-microsoft365 | Apache-2.0 | 8 | 22 | à la main | bibliothèque Go du service (SDK) |
| turbot/steampipe-plugin-onepassword | Apache-2.0 | 8 | 11 | à la main | bibliothèque Go du service (SDK) |
| turbot/steampipe-plugin-shopify | Apache-2.0 | 8 | 9 | à la main | GraphQL |
| theapsgroup/steampipe-plugin-freshservice | Apache-2.0 | 7 | 38 | à la main | bibliothèque Go du service (SDK) |
| theapsgroup/steampipe-plugin-keycloak | Apache-2.0 | 7 | 8 | à la main | bibliothèque Go du service (SDK) |
| turbot/steampipe-plugin-chaos | Apache-2.0 | 7 | 33 | à la main | bibliothèque Go du service (SDK) |
| turbot/steampipe-plugin-databricks | Apache-2.0 | 7 | 51 | à la main | bibliothèque Go du service (SDK) |
| turbot/steampipe-plugin-hibp | Apache-2.0 | 7 | 4 | à la main | bibliothèque Go du service (SDK) |
| turbot/steampipe-plugin-okta | Apache-2.0 | 7 | 21 | à la main | bibliothèque Go du service (SDK) |
| turbot/steampipe-plugin-supabase | Apache-2.0 | 7 | 6 | à la main | bibliothèque Go du service (SDK) |
| turbot/steampipe-plugin-tfe | Apache-2.0 | 7 | 13 | à la main | bibliothèque Go du service (SDK) |
| Smirl/steampipe-plugin-cortex | Apache-2.0 | 6 | 8 | à la main | bibliothèque Go du service (SDK) |
| ajmaradiaga/steampipe-plugin-btp | Apache-2.0 | 6 | 5 | à la main (convertisseur à étendre) | appels HTTP regroupés dans une fonction d’aide |
| akeyless-community/steampipe-plugin-akeyless | Apache-2.0 | 6 | 5 | à la main | bibliothèque Go du service (SDK) |
| ernw/steampipe-plugin-openstack | Apache-2.0 | 6 | 24 | à la main | bibliothèque Go du service (SDK) |
| francois2metz/steampipe-plugin-gitguardian | Apache-2.0 | 6 | 4 | à la main | bibliothèque Go du service (SDK) |
| jreyesr/steampipe-plugin-postgres | Apache-2.0 | 6 | 2 | à la main | bibliothèque Go du service (SDK) |
| marekjalovec/steampipe-plugin-make | Apache-2.0 | 6 | 16 | à la main | bibliothèque Go du service (SDK) |
| theapsgroup/steampipe-plugin-vsphere | Apache-2.0 | 6 | 4 | à la main | bibliothèque Go du service (SDK) |
| turbot/steampipe-plugin-bitbucket | Apache-2.0 | 6 | 13 | à la main | bibliothèque Go du service (SDK) |
| turbot/steampipe-plugin-ipinfo | Apache-2.0 | 6 | 2 | à la main | bibliothèque Go du service (SDK) |
| turbot/steampipe-plugin-linode | Apache-2.0 | 6 | 17 | à la main | bibliothèque Go du service (SDK) |
| vadimklimov/steampipe-plugin-cpi | Apache-2.0 | 6 | 5 | à la main (convertisseur à étendre) | appels HTTP regroupés dans une fonction d’aide |
| ellisvalentiner/steampipe-plugin-weatherkit | Apache-2.0 | 5 | 6 | à la main (convertisseur à étendre) | appels HTTP regroupés dans une fonction d’aide |
| francois2metz/steampipe-plugin-gandi | Apache-2.0 | 5 | 6 | à la main | bibliothèque Go du service (SDK) |
| ip2location/steampipe-plugin-ip2locationio | Apache-2.0 | 5 | 3 | à la main | bibliothèque Go du service (SDK) |
| judell/steampipe-plugin-hello | Apache-2.0 | 5 | 2 | à la main | bibliothèque Go du service (SDK) |
| turbot/steampipe-plugin-ibm | Apache-2.0 | 5 | 24 | à la main | bibliothèque Go du service (SDK) |
| turbot/steampipe-plugin-jenkins | Apache-2.0 | 5 | 8 | à la main | bibliothèque Go du service (SDK) |
| turbot/steampipe-plugin-jumpcloud | Apache-2.0 | 5 | 9 | à la main | bibliothèque Go du service (SDK) |
| turbot/steampipe-plugin-linear | Apache-2.0 | 5 | 10 | à la main | GraphQL |
| turbot/steampipe-plugin-namecheap | Apache-2.0 | 5 | 2 | à la main | bibliothèque Go du service (SDK) |
| turbot/steampipe-plugin-snowflake | Apache-2.0 | 5 | 18 | à la main (convertisseur à étendre) | appels HTTP regroupés dans une fonction d’aide |
| turbot/steampipe-plugin-tailscale | Apache-2.0 | 5 | 7 | à la main | bibliothèque Go du service (SDK) |
| 1024pix/steampipe-plugin-metabase | Apache-2.0 | 4 | 7 | à la main | bibliothèque Go du service (SDK) |
| becash143/steampipe-plugin-proxmox | Apache-2.0 | 4 | 9 | à la main (convertisseur à étendre) | appels HTTP regroupés dans une fonction d’aide |
| chussenot/steampipe-plugin-backstage | Apache-2.0 | 4 | 11 | à la main | bibliothèque Go du service (SDK) |
| dihedron/steampipe-plugin-osquery | MIT | 4 | 16 | à la main | bibliothèque Go du service (SDK) |
| jplanckeel/steampipe-plugin-alertmanager | Apache-2.0 | 4 | 4 | à la main | bibliothèque Go du service (SDK) |
| kaggrwal/steampipe-plugin-bitfinex | Apache-2.0 | 4 | 2 | à la main | bibliothèque Go du service (SDK) |
| l-teles/steampipe-plugin-fleetdm | Apache-2.0 | 4 | 50 | à la main (convertisseur à étendre) | appels HTTP regroupés dans une fonction d’aide |
| theapsgroup/steampipe-plugin-clickup | Apache-2.0 | 4 | 11 | à la main | bibliothèque Go du service (SDK) |
| turbot/steampipe-plugin-aiven | Apache-2.0 | 4 | 10 | à la main | bibliothèque Go du service (SDK) |
| turbot/steampipe-plugin-ansible | Apache-2.0 | 4 | 4 | à la main | bibliothèque Go du service (SDK) |
| turbot/steampipe-plugin-auth0 | Apache-2.0 | 4 | 15 | à la main | bibliothèque Go du service (SDK) |
| turbot/steampipe-plugin-awscfn | Apache-2.0 | 4 | 4 | à la main | bibliothèque Go du service (SDK) |
| turbot/steampipe-plugin-dockerhub | Apache-2.0 | 4 | 4 | à la main | bibliothèque Go du service (SDK) |
| turbot/steampipe-plugin-env0 | Apache-2.0 | 4 | 9 | à la main (convertisseur à étendre) | appels HTTP regroupés dans une fonction d’aide |
| turbot/steampipe-plugin-equinix | Apache-2.0 | 4 | 12 | à la main | bibliothèque Go du service (SDK) |
| turbot/steampipe-plugin-fastly | Apache-2.0 | 4 | 13 | à la main | bibliothèque Go du service (SDK) |
| turbot/steampipe-plugin-fly | Apache-2.0 | 4 | 9 | à la main | GraphQL |
| turbot/steampipe-plugin-hcloud | Apache-2.0 | 4 | 11 | à la main | bibliothèque Go du service (SDK) |
| turbot/steampipe-plugin-heroku | Apache-2.0 | 4 | 12 | à la main | bibliothèque Go du service (SDK) |
| turbot/steampipe-plugin-mongodbatlas | Apache-2.0 | 4 | 12 | à la main | bibliothèque Go du service (SDK) |
| turbot/steampipe-plugin-newrelic | Apache-2.0 | 4 | 15 | à la main | GraphQL |
| turbot/steampipe-plugin-servicenow | Apache-2.0 | 4 | 20 | à la main | bibliothèque Go du service (SDK) |
| turbot/steampipe-plugin-trello | Apache-2.0 | 4 | 13 | à la main | bibliothèque Go du service (SDK) |
| turbot/steampipe-plugin-twilio | Apache-2.0 | 4 | 14 | à la main | bibliothèque Go du service (SDK) |
| turbot/steampipe-plugin-updown | Apache-2.0 | 4 | 4 | à la main | bibliothèque Go du service (SDK) |
| turbot/steampipe-plugin-urlscan | Apache-2.0 | 4 | 16 | à la main | bibliothèque Go du service (SDK) |
| 1024pix/steampipe-plugin-learningcontent | Apache-2.0 | 3 | 13 | à la main | bibliothèque Go du service (SDK) |
| claranet/steampipe-plugin-nutanix | MIT | 3 | 14 | à la main (convertisseur à étendre) | appels HTTP regroupés dans une fonction d’aide |
| dihedron/steampipe-plugin-openstack | MIT | 3 | 10 | à la main | bibliothèque Go du service (SDK) |
| francois2metz/steampipe-plugin-tiime | Apache-2.0 | 3 | 7 | à la main | bibliothèque Go du service (SDK) |
| gabrielsoltz/steampipe-plugin-semgrep | Apache-2.0 | 3 | 4 | à la main (convertisseur à étendre) | appels HTTP regroupés dans une fonction d’aide |
| l-teles/steampipe-plugin-detectify | Apache-2.0 | 3 | 10 | à la main (convertisseur à étendre) | appels HTTP regroupés dans une fonction d’aide |
| lyda/steampipe-plugin-oapigen | Apache-2.0 | 3 | 1 | à la main | bibliothèque Go du service (SDK) |
| richarda23/steampipe-plugin-rspace | Apache-2.0 | 3 | 3 | à la main | bibliothèque Go du service (SDK) |
| turbot/steampipe-plugin-buildkite | Apache-2.0 | 3 | 6 | à la main | GraphQL |
| turbot/steampipe-plugin-circleci | Apache-2.0 | 3 | 8 | à la main | GraphQL |
| turbot/steampipe-plugin-mailchimp | Apache-2.0 | 3 | 12 | à la main | bibliothèque Go du service (SDK) |
| turbot/steampipe-plugin-nomad | Apache-2.0 | 3 | 12 | à la main | bibliothèque Go du service (SDK) |
| turbot/steampipe-plugin-pagerduty | Apache-2.0 | 3 | 15 | à la main | bibliothèque Go du service (SDK) |
| turbot/steampipe-plugin-panos | Apache-2.0 | 3 | 4 | à la main | bibliothèque Go du service (SDK) |
| turbot/steampipe-plugin-pipes | Apache-2.0 | 3 | 21 | à la main | bibliothèque Go du service (SDK) |
| turbot/steampipe-plugin-planetscale | Apache-2.0 | 3 | 10 | à la main | bibliothèque Go du service (SDK) |
| turbot/steampipe-plugin-sentry | Apache-2.0 | 3 | 9 | à la main | bibliothèque Go du service (SDK) |
| turbot/steampipe-plugin-splunk | Apache-2.0 | 3 | 6 | à la main (convertisseur à étendre) | appels HTTP regroupés dans une fonction d’aide |
| turbot/steampipe-plugin-vanta | Apache-2.0 | 3 | 9 | à la main | GraphQL |
| turbot/steampipe-plugin-vercel | Apache-2.0 | 3 | 7 | à la main | bibliothèque Go du service (SDK) |
| turbot/steampipe-plugin-wiz | Apache-2.0 | 3 | 14 | à la main | GraphQL |
| turbot/steampipe-plugin-workos | Apache-2.0 | 3 | 5 | à la main | bibliothèque Go du service (SDK) |
| turbot/steampipe-plugin-zoom | Apache-2.0 | 3 | 10 | à la main | bibliothèque Go du service (SDK) |
| Mr-Destructive/steampipe-plugin-cohereai | Apache-2.0 | 2 | 7 | à la main | bibliothèque Go du service (SDK) |
| SvenTo/steampipe-plugin-cf | Apache-2.0 | 2 | 11 | à la main | bibliothèque Go du service (SDK) |
| claranet/steampipe-plugin-pve | MIT | 2 | 16 | à la main | bibliothèque Go du service (SDK) |
| laws-africa/steampipe-plugin-xero | MIT | 2 | 1 | à la main (convertisseur à étendre) | appels HTTP regroupés dans une fonction d’aide |
| mlavrinenko/steampipe-plugin-mattermost | Apache-2.0 | 2 | 12 | à la main | bibliothèque Go du service (SDK) |
| mlavrinenko/steampipe-plugin-redmine | Apache-2.0 | 2 | 36 | à la main | bibliothèque Go du service (SDK) |
| somoore/steampipe-plugin-turbopuffer | Apache-2.0 | 2 | 6 | à la main | bibliothèque Go du service (SDK) |
| turbot/steampipe-plugin-algolia | Apache-2.0 | 2 | 5 | à la main | bibliothèque Go du service (SDK) |
| turbot/steampipe-plugin-bluesky | Apache-2.0 | 2 | 7 | à la main | bibliothèque Go du service (SDK) |
| turbot/steampipe-plugin-doppler | Apache-2.0 | 2 | 7 | à la main | bibliothèque Go du service (SDK) |
| turbot/steampipe-plugin-duo | Apache-2.0 | 2 | 11 | à la main | bibliothèque Go du service (SDK) |
| turbot/steampipe-plugin-godaddy | Apache-2.0 | 2 | 6 | à la main | bibliothèque Go du service (SDK) |
| turbot/steampipe-plugin-googlesearchconsole | Apache-2.0 | 2 | 5 | à la main | bibliothèque Go du service (SDK) |
| turbot/steampipe-plugin-guardrails | Apache-2.0 | 2 | 14 | à la main | GraphQL |
| turbot/steampipe-plugin-html | Apache-2.0 | 2 | 3 | à la main (convertisseur à étendre) | appels HTTP regroupés dans une fonction d’aide |
| turbot/steampipe-plugin-launchdarkly | Apache-2.0 | 2 | 7 | à la main | bibliothèque Go du service (SDK) |
| turbot/steampipe-plugin-papertrail | Apache-2.0 | 2 | 1 | à la main | bibliothèque Go du service (SDK) |
| turbot/steampipe-plugin-pokemon | Apache-2.0 | 2 | 2 | à la main | bibliothèque Go du service (SDK) |
| turbot/steampipe-plugin-prismacloud | Apache-2.0 | 2 | 26 | à la main | bibliothèque Go du service (SDK) |
| xybytes/steampipe-plugin-sentinelone | Apache-2.0 | 2 | 8 | à la main (convertisseur à étendre) | appels HTTP regroupés dans une fonction d’aide |
| CleverCloud/steampipe-plugin-clevercloud | Apache-2.0 | 1 | 2 | à la main | bibliothèque Go du service (SDK) |
| Mr-Destructive/steampipe-plugin-appwrite | Apache-2.0 | 1 | 10 | à la main | bibliothèque Go du service (SDK) |
| assakafpix/steampipe-plugin-nextcloud | Apache-2.0 | 1 | 2 | à la main (convertisseur à étendre) | appels HTTP regroupés dans une fonction d’aide |
| aswinkevin/steampipe-plugin-quasar | MIT | 1 | 1 | à la main | bibliothèque Go du service (SDK) |
| carped99/steampipe-plugin-openfga | Apache-2.0 | 1 | 2 | à la main | bibliothèque Go du service (SDK) |
| codenio/steampipe-plugin-pdns | Apache-2.0 | 1 | 4 | à la main | bibliothèque Go du service (SDK) |
| dantecatalfamo/steampipe-plugin-xkcd | MIT | 1 | 1 | à la main | bibliothèque Go du service (SDK) |
| dihedron/steampipe-plugin-satellite | MIT | 1 | 3 | à la main (convertisseur à étendre) | appels HTTP regroupés dans une fonction d’aide |
| huntbase-io/steampipe-plugin-anthropic | Apache-2.0 | 1 | 26 | à la main (convertisseur à étendre) | appels HTTP regroupés dans une fonction d’aide |
| huntbase-io/steampipe-plugin-criminalip | Apache-2.0 | 1 | 16 | à la main (convertisseur à étendre) | appels HTTP regroupés dans une fonction d’aide |
| jccr/steampipe-plugin-linear | Apache-2.0 | 1 | 1 | à la main | GraphQL |
| joseongil/steampipe-plugin-aws | Apache-2.0 | 1 | 323 | à la main | GraphQL |
| jplanckeel/steampipe-plugin-opsgenie | Apache-2.0 | 1 | 2 | à la main | bibliothèque Go du service (SDK) |
| jreyesr/steampipe-plugin-blockchain | Apache-2.0 | 1 | 2 | à la main (convertisseur à étendre) | appels HTTP regroupés dans une fonction d’aide |
| jreyesr/steampipe-plugin-mongodb | Apache-2.0 | 1 | 1 | à la main | bibliothèque Go du service (SDK) |
| justlikeef/steampipe-plugin-aci | Apache-2.0 | 1 | 5 | à la main (convertisseur à étendre) | appels HTTP regroupés dans une fonction d’aide |
| justlikeef/steampipe-plugin-ndo | Apache-2.0 | 1 | 7 | à la main (convertisseur à étendre) | appels HTTP regroupés dans une fonction d’aide |
| mrprofessor/steampipe-plugin-rackspace | MIT | 1 | 16 | à la main (convertisseur à étendre) | appels HTTP directs dans 9 fichiers, hors du motif reconnu |
| necaris/steampipe-plugin-frontegg | Apache-2.0 | 1 | 1 | à la main (convertisseur à étendre) | appels HTTP regroupés dans une fonction d’aide |
| s0rbus/steampipe-plugin-locationiq-geolocation | Apache-2.0 | 1 | 3 | à la main | bibliothèque Go du service (SDK) |
| s0rbus/steampipe-plugin-openmeteo | Apache-2.0 | 1 | 2 | à la main | bibliothèque Go du service (SDK) |
| seruman/steampipe-plugin-readwisereader | MIT | 1 | 1 | à la main | bibliothèque Go du service (SDK) |
| somoore/steampipe-plugin-agentreach | MIT | 1 | 18 | à la main | bibliothèque Go du service (SDK) |
| tnelson-doghouse/steampipe-plugin-hubspot | Apache-2.0 | 1 | 2 | à la main | bibliothèque Go du service (SDK) |
| tomba-io/steampipe-plugin-tomba | Apache-2.0 | 1 | 6 | à la main | bibliothèque Go du service (SDK) |
| turbot/steampipe-plugin-azuredevops | Apache-2.0 | 1 | 13 | à la main | bibliothèque Go du service (SDK) |
| turbot/steampipe-plugin-chaosratelimit | Apache-2.0 | 1 | 2 | à la main | bibliothèque Go du service (SDK) |
| turbot/steampipe-plugin-consul | Apache-2.0 | 1 | 10 | à la main | bibliothèque Go du service (SDK) |
| turbot/steampipe-plugin-hubspot | Apache-2.0 | 1 | 15 | à la main (convertisseur à étendre) | appels HTTP regroupés dans une fonction d’aide |
| turbot/steampipe-plugin-openshift | Apache-2.0 | 1 | 8 | à la main | bibliothèque Go du service (SDK) |
| turbot/steampipe-plugin-uptimerobot | Apache-2.0 | 1 | 4 | à la main | bibliothèque Go du service (SDK) |
| vthiery/steampipe-plugin-incidentio | Apache-2.0 | 1 | 12 | à la main (convertisseur à étendre) | appels HTTP regroupés dans une fonction d’aide |
| vthiery/steampipe-plugin-iru | Apache-2.0 | 1 | 17 | à la main (convertisseur à étendre) | appels HTTP regroupés dans une fonction d’aide |
| vthiery/steampipe-plugin-knowbe4 | Apache-2.0 | 1 | 13 | à la main (convertisseur à étendre) | appels HTTP regroupés dans une fonction d’aide |
| vthiery/steampipe-plugin-torii | Apache-2.0 | 1 | 12 | à la main (convertisseur à étendre) | appels HTTP regroupés dans une fonction d’aide |
| vthiery/steampipe-plugin-upguard | Apache-2.0 | 1 | 11 | à la main (convertisseur à étendre) | appels HTTP regroupés dans une fonction d’aide |
| Gaia3D/steampipe-plugin-acl | Apache-2.0 | 0 | 2 | à la main | bibliothèque Go du service (SDK) |
| dev404ai/steampipe-plugin-yandexcloud | Apache-2.0 | 0 | 26 | à la main (convertisseur à étendre) | appels HTTP directs dans 6 fichiers, hors du motif reconnu |
| joseongil/steampipe-plugin-googleworkspace | Apache-2.0 | 0 | 18 | à la main (convertisseur à étendre) | appels HTTP regroupés dans une fonction d’aide |
| judell/steampipe-plugin-odbc | Apache-2.0 | 0 | 1 | à la main | bibliothèque Go du service (SDK) |
| konfirmity/steampipe-plugin-ninjaone | Apache-2.0 | 0 | 25 | à la main (convertisseur à étendre) | appels HTTP regroupés dans une fonction d’aide |
| rajlearner17/steampipe-plugin-pokemon | Apache-2.0 | 0 | 1 | à la main | bibliothèque Go du service (SDK) |
| samikroy/steampipe-plugin-azuread | Apache-2.0 | 0 | 21 | à la main | bibliothèque Go du service (SDK) |
| saw2881/steampipe-plugin-pokemon | Apache-2.0 | 0 | 3 | à la main | bibliothèque Go du service (SDK) |
| shunyeka-spl/steampipe-plugin-abaiazure | Apache-2.0 | 0 | 1 | à la main | bibliothèque Go du service (SDK) |
| turbot/steampipe-plugin-wordpress | Apache-2.0 | 0 | 6 | à la main | bibliothèque Go du service (SDK) |
| vthiery/steampipe-plugin-serval | Apache-2.0 | 0 | 3 | à la main (convertisseur à étendre) | appels HTTP regroupés dans une fonction d’aide |
| waynehamadi/steampipe-plugin-datacircle | MIT | 0 | 4 | à la main (convertisseur à étendre) | appels HTTP regroupés dans une fonction d’aide |
