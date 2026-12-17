#!/bin/sh
# No cluster access. With KUBECONFORM=1, also check upstream Kubernetes and CRD schemas.
set -eu
cd "$(dirname "$0")"
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
helm lint --strict dotbook -f examples/traefik.yaml
helm package dotbook --destination "$work"
set -- "$work"/dotbook-*.tgz
export DOTBOOK_CHART="$1"
for config in examples/*.yaml; do
  helm template studio "$DOTBOOK_CHART" --namespace proof --values "$config" > "$work/$(basename "$config")"
done
uv run --locked --isolated --only-group helm python -m pytest -q tests/chart.py
if [ "${KUBECONFORM:-0}" = 1 ]; then
  kubeconform -strict -summary -kubernetes-version "${KUBE_VERSION:-1.37.0}" \
    -schema-location default \
    -schema-location 'https://raw.githubusercontent.com/datreeio/CRDs-catalog/main/{{.Group}}/{{.ResourceKind}}_{{.ResourceAPIVersion}}.json' \
    "$work"/*.yaml
fi
if [ -n "${CHART_OUTPUT:-}" ]; then
  mkdir -p "$CHART_OUTPUT"
  cp "$DOTBOOK_CHART" "$CHART_OUTPUT/"
fi
