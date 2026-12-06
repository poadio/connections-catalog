#!/usr/bin/env bash
# Compile le plugin Steampipe d'un type, tel que publié par son auteur, pour linux amd64 et arm64, de façon
# reproductible (image Go épinglée, -trimpath, sans buildid ni VCS) ; écrit son schéma (connecteurs/<id>/steampipe/
# schema.json) et les binaires compressés (build/plugins/<plugin>/<version>/). Le sha256 de chaque binaire
# décompressé doit être celui épinglé dans le type (steampipe.sha256) : la CI le vérifie avant de publier.
#
#   scripts/steampipe/build.sh <id du type>          compile, écrit le schéma, affiche les sha256
#   scripts/steampipe/build.sh <id> --check          échoue si un sha256 diffère de celui du type
set -euo pipefail
id="$1"; mode="${2:-}"
root="$(cd "$(dirname "$0")/../.." && pwd)"
IMAGE="golang:1.26.11-bookworm@sha256:ea47ee45f1284d60f9cc09cb2c3bb4f508c256b640bd8bb30342ff13d1adcb52"
read -r plugin repo version commit sha_amd64 sha_arm64 < <(node --input-type=module -e '
import { readFileSync } from "node:fs"; import { parse } from "yaml";
const t = parse(readFileSync(process.argv[1], "utf8")); const s = t.steampipe;
if (!s) { console.error("pas de steampipe dans le type"); process.exit(1); }
console.log([s.plugin, s.repo, s.version, s.commit, s.sha256?.linux_amd64 ?? "-", s.sha256?.linux_arm64 ?? "-"].join(" "));
' "$root/connecteurs/$id/$id.yaml")
out="build/plugins/$plugin/$version"
mkdir -p "$root/$out" "$root/connecteurs/$id/steampipe"
# NATIVE=1 (hors CI, sans Docker) : même compilation avec la chaîne Go native épinglée (GOTOOLCHAIN=go1.26.11, même
# version que l'image) ; binaires identiques à ceux de la CI. Le schéma est lu sur un binaire de la machine, jeté
# ensuite, comme le clone.
GO_VERSION=go1.26.11
if [ "${NATIVE:-}" = 1 ]; then
  tmp=$(mktemp -d)
  trap 'rm -rf "$tmp"' EXIT
  git clone --quiet --depth 1 --branch "$version" "https://github.com/$repo" "$tmp/src"
  test "$(git -C "$tmp/src" rev-parse HEAD)" = "$commit" || { echo "étiquette $version : commit inattendu" >&2; exit 1; }
  for a in amd64 arm64; do
    (cd "$tmp/src" && CGO_ENABLED=0 GOOS=linux GOARCH=$a GOFLAGS=-mod=readonly GOTOOLCHAIN=$GO_VERSION go build -trimpath -buildvcs=false -ldflags='-s -w -buildid=' -o "$root/$out/steampipe-plugin-${plugin}_linux_$a" .)
  done
  (cd "$tmp/src" && CGO_ENABLED=0 GOFLAGS=-mod=readonly GOTOOLCHAIN=$GO_VERSION go build -trimpath -o "$tmp/host-plugin" .)
  (cd "$root/scripts/steampipe/schema" && GOTOOLCHAIN=$GO_VERSION go run . "$tmp/host-plugin" > "$root/connecteurs/$id/steampipe/schema.json")
  for a in amd64 arm64; do gzip -n -9 -c "$root/$out/steampipe-plugin-${plugin}_linux_$a" > "$root/$out/steampipe-plugin-${plugin}_linux_$a.gz"; done
else
# Hors CI : cache des modules Go gardé entre deux compilations (volume Docker poad-steampipe-gomod ; le contenu est
# vérifié par go.sum, le binaire ne change pas). docker volume rm poad-steampipe-gomod pour le retirer.
cache=()
[ -n "${CI:-}" ] || cache=(-v poad-steampipe-gomod:/go/pkg/mod)
docker run --rm ${cache[@]+"${cache[@]}"} -v "$root:/w" -w /w -e GOFLAGS=-mod=readonly -e GOTOOLCHAIN=local "$IMAGE" bash -euo pipefail -c "
  git clone --quiet --depth 1 --branch '$version' 'https://github.com/$repo' /tmp/src
  test \"\$(git -C /tmp/src rev-parse HEAD)\" = '$commit' || { echo 'étiquette $version : commit inattendu' >&2; exit 1; }
  cd /tmp/src
  for a in amd64 arm64; do
    CGO_ENABLED=0 GOOS=linux GOARCH=\$a go build -trimpath -buildvcs=false -ldflags='-s -w -buildid=' -o /w/$out/steampipe-plugin-${plugin}_linux_\$a .
  done
  cd /w/scripts/steampipe/schema
  go run . /w/$out/steampipe-plugin-${plugin}_linux_\$(go env GOARCH) > /w/connecteurs/$id/steampipe/schema.json
  cd /w/$out
  for a in amd64 arm64; do gzip -n -9 -c steampipe-plugin-${plugin}_linux_\$a > steampipe-plugin-${plugin}_linux_\$a.gz; done
  chown -R $(id -u):$(id -g) /w/$out /w/connecteurs/$id/steampipe
"
fi
got_amd64=$(sha256sum "$root/$out/steampipe-plugin-${plugin}_linux_amd64" 2>/dev/null | cut -d' ' -f1 || shasum -a 256 "$root/$out/steampipe-plugin-${plugin}_linux_amd64" | cut -d' ' -f1)
got_arm64=$(sha256sum "$root/$out/steampipe-plugin-${plugin}_linux_arm64" 2>/dev/null | cut -d' ' -f1 || shasum -a 256 "$root/$out/steampipe-plugin-${plugin}_linux_arm64" | cut -d' ' -f1)
echo "$plugin $version"
echo "  linux_amd64: $got_amd64"
echo "  linux_arm64: $got_arm64"
if [ "$mode" = "--check" ]; then
  [ "$got_amd64" = "$sha_amd64" ] && [ "$got_arm64" = "$sha_arm64" ] || { echo "sha256 différent de celui épinglé dans connecteurs/$id/$id.yaml : binaire non reproductible ou épingle à mettre à jour" >&2; exit 1; }
  echo "sha256 conformes aux épingles"
fi
