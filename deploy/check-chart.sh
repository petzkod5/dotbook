#!/bin/sh
set -eu
chart=$(dirname "$0")/dotbook
helm lint "$chart" --set host=dotbook.test --set image=dotbook:verify
render() {
  helm template studio "$chart" --namespace proof --set image=dotbook:verify --set host=dotbook.test "$@"
}
render | grep -q 'kind: PersistentVolumeClaim'
render --set storage.existingClaim=retained | grep -q 'claimName: "retained"'
for invalid in 'host=' 'host=https://wrong' 'authSecret=' 'tlsSecret=' 'image='; do
  if render --set "$invalid" >/dev/null 2>&1; then
    echo "Unexpectedly accepted $invalid" >&2
    exit 1
  fi
done
