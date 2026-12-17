#!/usr/bin/env bash
# Use only a new disposable kind cluster, with no inherited Kubernetes credentials.
set -euo pipefail
cd "$(dirname "$0")/.."
work=$(mktemp -d)
export KUBECONFIG="$work/kubeconfig"
cluster="dotbook-$(python -c 'import secrets; print(secrets.token_hex(6))')"
cleanup() {
  kind delete cluster --name "$cluster"
  rm -rf "$work"
}
trap cleanup EXIT
baseline=f71a6632d2c6f1b71cc5458ca1c228096752265c
if [[ -n "${DOTBOOK_BASELINE_ARCHIVE:-}" ]]; then
  gzip -dc "$DOTBOOK_BASELINE_ARCHIVE" > "$work/source.tar"
  test "$(git get-tar-commit-id < "$work/source.tar")" = "$baseline"
  tar -xzf "$DOTBOOK_BASELINE_ARCHIVE" --strip-components=1 -C "$work"
else
  git archive "$baseline" deploy/dotbook | tar -xf - -C "$work"
fi
helm package deploy/dotbook -d "$work"

# The old chart unconditionally creates Traefik resources. Only the CRDs are
# needed here. Exercise the real app over pod loopback without an exposed port.
curl -fsSL --retry 3 -o "$work/crds.yaml" \
  https://raw.githubusercontent.com/traefik/traefik/v3.5.0/docs/content/reference/dynamic-configuration/kubernetes-crd-definition-v1.yml
echo "77cb52154221904ceecaffd4af8f01ee2fa0f147b2ed5681a20a9bb718c16f9c  $work/crds.yaml" | sha256sum -c -
kind create cluster --name "$cluster" --wait 120s \
  --image kindest/node:v1.34.11@sha256:44e222ee2132dab25ff87301682f89eb82c7880ea3a1bf543bfe9708fd08d67d
kind load docker-image dotbook:test --name "$cluster"
kubectl apply --server-side -f "$work/crds.yaml"
kubectl wait --for=condition=Established crd/ingressroutes.traefik.io crd/middlewares.traefik.io
test "$(kubectl get storageclass standard -o jsonpath='{.volumeBindingMode}')" = WaitForFirstConsumer
kubectl create namespace proof
release=(studio -n proof --wait --wait-for-jobs --timeout 3m)
helm install "${release[@]}" "$work/deploy/dotbook" \
  --set image=dotbook:test,host=studio.test,storage.size=1Gi
studio() {
  kubectl -n proof exec deployment/studio -c studio -- python -c "$1"
}
claim() {
  kubectl -n proof get pvc studio-books -o jsonpath='{.metadata.uid}'
}
project=$(studio 'import json,urllib.request as u; print(json.load(u.urlopen("http://127.0.0.1:8000/api/books?example=true",data=b""))["id"])')
pdf() {
  studio "import hashlib,urllib.request as u; print(hashlib.sha256(u.urlopen('http://127.0.0.1:8000/api/books/$project/export/interior?revision=1').read()).hexdigest())"
}
original=$(pdf)
uid=$(claim)
helm upgrade "${release[@]}" "$work"/dotbook-*.tgz --reset-then-reuse-values \
  --set backup.enabled=true,backup.suspend=true,backup.storage.size=1Gi
test "$(kubectl -n proof get pvc studio-backups -o jsonpath='{.status.phase}')" = Bound
test "$(claim)" = "$uid"
test "$(pdf)" = "$original"
kubectl -n proof create job check-snapshot --from=cronjob/studio-backup
kubectl -n proof wait --for=condition=complete job/check-snapshot --timeout=120s
helm rollback "${release[@]}" 1
kubectl -n proof rollout status deployment/studio --timeout=120s
test "$(claim)" = "$uid"
test "$(pdf)" = "$original"
helm uninstall studio -n proof --wait
test "$(claim)" = "$uid"
