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
