#!/usr/bin/env bash
# Empaquette la vérification du catalogue par meta (checkCatalog de services/meta/src/catalog-online.ts : même code,
# pas une copie de la règle) pour une version de l'engine : la CI de ce dépôt refuse ainsi exactement ce que meta
# refuserait en ligne (scripts/meta-check.mjs). À relancer à chaque version de meta qui change ses règles.
#
#   scripts/meta/bundle.sh <dossier de poadio/infra> <commit de la version> <version de l'engine>
#   ex. scripts/meta/bundle.sh ~/prj/poad-io/infra 9716e7b8 0.78.0
set -euo pipefail
infra=$1 commit=$2 engine=$3
here=$(cd "$(dirname "$0")" && pwd)
work=$(mktemp -d)
trap 'git -C "$infra" worktree remove --force "$work/infra" >/dev/null 2>&1 || true; rm -rf "$work"' EXIT
git -C "$infra" worktree add -q --detach "$work/infra" "$commit"
full=$(git -C "$work/infra" rev-parse HEAD)
meta=$work/infra/services/meta
ln -s "$infra/services/meta/node_modules" "$meta/node_modules"
printf "export { checkCatalog } from './catalog-online';\n" > "$meta/src/meta-check-entry.ts"
mkdir -p "$here/engine-$engine"
(cd "$meta" && bun build src/meta-check-entry.ts --target=node --format=esm --minify --outfile="$here/engine-$engine/check.mjs")
version=$(node -p "require('$meta/package.json').version")
printf 'poadio/infra %s\nmeta %s (engine %s)\nbun %s\nservices/meta/src/catalog-online.ts › checkCatalog, empaqueté par scripts/meta/bundle.sh\n' "$full" "$version" "$engine" "$(bun --version)" > "$here/engine-$engine/SOURCE"
echo "scripts/meta/engine-$engine/check.mjs : meta $version, infra $full"
