# Deployment and recovery

## Single-host installation

Run `docker compose up --build -d` in the repository root. Docker builds React in a Node stage and copies the static output into the Python image. One non-root process serves the app and API. The image runs as UID/GID 10001 with a read-only container filesystem, writable temporary storage and a persistent volume mounted at `/data`.

| Setting | Default | Purpose |
| --- | --- | --- |
| DOTBOOK_PORT | 8000 | Host port published on 127.0.0.1 by Compose |
| DOTBOOK_DATA | ./data for native Python, /data in the image | Directory holding anonymous telemetry.sqlite3 (no user photos or books). Changing it in a container requires a matching writable mount. |
| DOTBOOK_BENCH | unset | Enables the synthetic 50-page performance test |
| DOTBOOK_PROOFS | unset | Existing directory for browser screenshots and optional photo comparisons |

Use `.env.example` as a reference. Compose reads the port from the shell or local `.env`. For native Python, set the environment directly. Check `GET /api/health` for HTTP 200 and a successful database read. Use `docker compose logs studio` for startup problems. Photos and PDFs are never sent to an external conversion service. The browser sends photos to the instance you open. A remote installation processes them in memory on that host and then discards them.

## Storage and backups

Use the project's folder menu to export portable projects before upgrades. A `.dotbook` file is an unencrypted ZIP with a versioned JSON manifest and original files. Import creates a new book and rebuilds working images. Retain an exported PDF and a fixed palette to reproduce previously printed assignments after an engine upgrade.

On the first start with an older database, Studio creates the `photos_book_id_thumb` index automatically. This takes a SQLite write lock and can delay readiness while SQLite scans the photos. Allow disk space for an extra copy of the thumbnails and temporary index construction. Originals, working images, manifests and revisions stay unchanged. A previous Studio version can use the indexed database.

For a complete snapshot, the CLI uses the online SQLite backup API. It checks database integrity, foreign keys, manifests and photo references. It publishes only to a new file. Omit the path to use stdout for save or stdin for restore. Use a private destination outside the checkout. Avoid a terminal on the binary stream.

```sh
umask 077
mkdir -p "$HOME/dotbook-backups"
snapshot="$HOME/dotbook-backups/studio-$(date +%Y%m%d-%H%M%S).sqlite3"
docker compose exec -T studio python -m dotbook.backup save > "$snapshot" && test -s "$snapshot"
```

Keep only successful snapshots. Encrypt them at rest and retain a copy away from the volume. To rehearse restore, choose an unused project name and a free port. Restore **before** the first app startup. The command refuses to overwrite an existing database.

```sh
recovery="dotbook-recovery-$(date +%s)"
docker compose -p "$recovery" run --rm -T --no-deps studio python -m dotbook.backup restore < "$snapshot" &&
  DOTBOOK_PORT=8001 docker compose -p "$recovery" up -d --wait
curl -fsS http://127.0.0.1:8001/api/health
```

Open the restored instance on port 8001. Compare a book's order, settings, numbers and PDF with the source on the same image version. Stop the rehearsal with `docker compose -p "$recovery" down`. Delete its dedicated volume only after checking its identity and confirming the data is disposable. Keep the original image and volume through every upgrade and rollback.

## Public deployment (e.g. dotbook.app behind Cloudflare)

Because books and photos live in browser IndexedDB and the API is stateless, DotBook Studio can be deployed publicly without user accounts. Start from `deploy/examples/public.yaml`:

- Set `host: dotbook.app` and `ingress.public: true` to omit BasicAuth middleware.
- Keep `storage.enabled: true` with `storage.size: 1Gi` for persistent `telemetry.sqlite3`, or set `storage.enabled: false` to run with an ephemeral `emptyDir`.
- Set `tests.expectedStatus: 200` so `helm test` verifies `/`, `/api/health`, and `/api/examples` return HTTP 200.

## Private Kubernetes installation

See the [chart guide](../deploy/dotbook/README.md) and [complete profiles](../deploy/examples) for an internal-only service, authenticated Traefik, standard Ingress or Gateway API. Use Helm 3 or 4 and Kubernetes 1.27 or newer. Install the Studio image and chart from matching source versions, especially when enabling scheduled backups. CI produces a tested chart archive. The image is built separately.

The default Traefik profile requires a private DNS name, a locally available or privately published Studio image, a default or named storage class with reliable SQLite locking, an enforcing NetworkPolicy implementation and Traefik's Kubernetes CRD provider with the `websecure` entry point. Restrict the ingress to the private network. Studio is a single shared workspace. Every authenticated account can see every book. Do not expose the raw service, pod, backup directory or a second unauthenticated route.

1. Build the repository Dockerfile and distribute the image to the chosen nodes. Pin the image by immutable tag or digest. Use a dedicated namespace in the intended cluster and a private certificate matching the hostname. Pass the context explicitly.
2. Set `LAB_CONTEXT`, `STUDIO_HOST`, `STUDIO_REPOSITORY`, `STUDIO_DIGEST` (including sha256:), `TLS_CERT` and `TLS_KEY` in the shell. The last two are paths to the certificate chain and key. Use a fresh namespace or adapt the names to the intended release. The password prompt below creates a bcrypt hash without putting a password in shell history. Keep the secrets outside Git.

```sh
: "${LAB_CONTEXT:?}" "${STUDIO_HOST:?}" "${STUDIO_REPOSITORY:?}" "${STUDIO_DIGEST:?}" "${TLS_CERT:?}" "${TLS_KEY:?}"
kubectl --context "$LAB_CONTEXT" create namespace dotbook
kubectl --context "$LAB_CONTEXT" -n dotbook create secret tls dotbook-tls --cert="$TLS_CERT" --key="$TLS_KEY"
umask 077
users=$(mktemp)
htpasswd -nB studio > "$users" &&
  kubectl --context "$LAB_CONTEXT" -n dotbook create secret generic dotbook-users --from-file=users="$users"
rm -f "$users"
helm upgrade --install studio ./deploy/dotbook --kube-context "$LAB_CONTEXT" -n dotbook \
  --set-string image.repository="$STUDIO_REPOSITORY" --set-string image.digest="$STUDIO_DIGEST" \
  --set-string host="$STUDIO_HOST" --wait --wait-for-jobs --timeout 10m
```

3. The [BasicAuth middleware](https://doc.traefik.io/traefik/master/reference/routing-configuration/http/middlewares/basicauth/) protects the entire hostname and removes the authorization header upstream. The service is ClusterIP only. NetworkPolicy denies egress and admits only TCP 8000 from pods in `traefikNamespace` (default `kube-system`) with label `app.kubernetes.io/name` matching `traefikLabel` (default `traefik`). Override both as needed. Avoid host-networked ingress controllers that bypass pod policy. Do not cache API responses or log upload bodies. Restrict pod exec, port forwarding, secret access and node administration.
4. Check the actual certificate and anonymous and authenticated behavior before adding personal data. Use a client that trusts the lab CA. Expect 401 without credentials for both paths and authenticated health JSON. Check the same behavior on a real synthetic photo, export and static asset. Verify an unrelated pod cannot reach either the service or the pod directly. A rendered policy alone provides no assurance of enforcement.

```sh
curl -sS -o /dev/null -w '%{http_code}\n' "https://$STUDIO_HOST/"
curl -sS -o /dev/null -w '%{http_code}\n' "https://$STUDIO_HOST/api/health"
curl -fsS -u studio "https://$STUDIO_HOST/api/health"
umask 077
mkdir -p "$HOME/dotbook-backups"
snapshot="$HOME/dotbook-backups/lab-$(date +%s).sqlite3"
kubectl --context "$LAB_CONTEXT" -n dotbook exec deploy/studio -c studio -- python -m dotbook.backup save > "$snapshot" && test -s "$snapshot"
```

### Storage and rollback

For scheduled online copies, configure the [snapshot CronJob](../deploy/dotbook/README.md#backups). Use a different volume from the database, with space for the configured retention plus the next complete snapshot. An off-cluster encrypted copy is still necessary. Test restoring into a fresh claim.

The chart defaults to one replica with Recreate, UID/GID 10001, read-only root, writable temporary storage and one retained 20 GiB ReadWriteOnce PVC. Set `storage.class`, `storage.size`, `imagePullSecrets`, `authSecret`, `tlsSecret` and resource requests and limits as needed in a private values file. By default a Helm uninstall retains the claim. Deleting the namespace or PVC can still destroy its data. Check the storage provider's reclaim policy.

Before upgrades, stream a snapshot as above and record the revision and image digest. Restore only into a **new, empty** writable claim. In a temporary isolated pod running the same image as UID 10001, mount the claim at `/data`, provide writable `/tmp` and override the server command with `sleep 1800`. Give the pod no service or ingress. With the pod named `restore`, use the command below. Check the exit code and remove the recovery pod before mounting the claim in Studio.

```sh
kubectl --context "$LAB_CONTEXT" -n dotbook exec -i restore -- python -m dotbook.backup restore < "$snapshot"
```

Install the prior image pointing at that claim with `--set-string storage.existingClaim=CLAIM_NAME` on a separate private hostname. Keep writers off the recovery volume until the integrity checks finish. Verify protected routes, page order, edits, previews, archive contents and PDF equality. Switch traffic only after verification. The portable recovery path is **Import book file** in a clean instance. It assigns a new book ID and reconstructs the working images.

## Release checks

Run `./deploy/check-chart.sh` with uv and Helm installed. The script uses only the locked Helm test dependencies in an isolated environment. Set `KUBECONFORM=1` to check the Kubernetes, Gateway and Traefik schemas. The script tests the packaged archive. It does not need cluster access.

The Linux CI job also builds `dotbook:test` and runs `./deploy/test-upgrade.sh` against a disposable kind cluster. It uses a temporary kubeconfig, the original 0.1.0 chart from Git history and the same current application image on both sides. It requires Docker, Helm 3.22.2, kind 0.33.0, kubectl 1.38.0, Git, curl and sha256sum. It checks delayed PVC binding, a sample project's PDF, a manual snapshot job, rollback and PVC retention. Only the Traefik resource definitions are installed there. HTTPS and NetworkPolicy enforcement need an ingress controller and enforcing CNI as described above.

## Acceptance evidence

The [isolated Kubernetes run](https://github.com/petzkod5/dotbook/commit/8f4dc211628c8b333a9ca65fc612d33c421c693a) used one disposable k3s v1.31.8+k3s1 node, Traefik 2.11.24, Helm 3.17.3, a private CA, a loopback HTTPS forward and a 1 GiB test claim. No personal or production cluster was used.

- Anonymous requests to the app, JavaScript, health, projects, photos, thumbnails, previews, exports and import returned 401. Authenticated HTTPS requests returned 200. A wrong password was denied. A pod in the wrong namespace and a pod with the wrong label could reach each other but neither could reach Studio. Studio could reach neither control.
- Eight 3000 × 2000 synthetic JPEGs in a 37,014,892-byte multipart request uploaded in 2.61 s. A 25 MiB plus one byte image and a 50,005,000-pixel image both returned 422 without changing the revision. The interior returned in 1.15 s. The lab did not simulate a slow client or a full 500 MiB transfer.
- Replacement of the serving pod preserved the PVC and exports. Streaming a 58,159,104-byte snapshot took 0.72 s. Restore in a separate isolated pod took 1.09 s. The SQLite copy and two independent portable imports retained the order, edits and 12-marker table. All 8,471 numbers matched the preview indices. Both PDFs and the archive were byte-identical. A dropped test port-forward was restarted and the existing import verified without a duplicate submission. The lab, keys, claim and synthetic data were removed.

### Capacity planning

[Separate container profile](https://github.com/petzkod5/dotbook/commit/72b221d2e5549489b69a6127368ddc230a7ecdbe) on a shared Linux host, two CPUs, 4 GiB limit, no swap. Each run used a fresh container and distinct seeded 3000 × 2000 JPEGs with individual edits and four answers per key sheet. These single-run API timings exclude the ingress and precede the new font, combined PDF and optional subject tool.

| Photos | Originals | Batch upload | Edited preview | Interior | Pages | Peak cgroup | Peak RSS |
| ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 50 | 138.36 MiB | 25.72 s | 0.52 s | 27.44 s | 63 | 813.79 MiB | 505.15 MiB |
| 100 | 276.75 MiB | 53.82 s | 1.09 s | 53.82 s | 125 | 1,470.39 MiB | 718.00 MiB |

Set gateway read, write and upstream timeouts with headroom for transfer and CPU time. Start at 180 seconds on a fast private LAN and remeasure with actual links. A 500 MiB project needs allowance for ZIP and multipart overhead, temporary disk and multiple in-memory copies. Use smaller upload batches if a proxy has a low body limit. Serialize large imports and exports on a small host. The 4 GiB container limit is a starting point. Remeasure before using maximum-size projects.

For a single private editor these runs support keeping synchronous exports and SQLite. Add bounded background processing with progress and cancellation if routine jobs approach the proxy timeout, block editing, or concurrent requests approach the memory limit. Move to PostgreSQL with private blob storage before adding multiple writable replicas, or if simultaneous saves show sustained lock contention. A database change alone will not speed up per-cell conversion.
