# Deployment and recovery

## Single-host installation

Run `docker compose up --build -d` in the repository root. Docker builds React in a Node stage and copies the static output into the Python image. One non-root process serves the app and API. The image runs as UID/GID 10001 with a read-only container filesystem, writable temporary storage and a persistent volume mounted at `/data`.

| Setting | Default | Purpose |
| --- | --- | --- |
| DOTBOOK_PORT | 8000 | Host port published on 127.0.0.1 by Compose |
| DOTBOOK_DATA | ./data for native Python, /data in the image | Directory holding studio.sqlite3. Changing it in a container requires a matching writable mount. |
| DOTBOOK_BENCH | unset | Enables the synthetic 50-page performance test |
| DOTBOOK_PROOFS | unset | Optional output path for browser-test screenshots |

Use `.env.example` as a reference. Compose reads the port from the shell or local `.env`. For native Python, set the environment directly. Check `GET /api/health` for HTTP 200 and a successful database read. Use `docker compose logs studio` for startup problems. Photos and PDFs are never sent to an external conversion service. The browser sends photos to the instance you open, so a remote installation stores them on that host.

## Storage and backups

Use the project's folder menu to export portable projects before upgrades. A `.dotbook` file is an unencrypted ZIP with a versioned JSON manifest and original files. Import creates a new book and rebuilds working images. Retain an exported PDF and a fixed palette to reproduce previously printed assignments after an engine upgrade.

For a full offline backup, stop writes first. The commands below assume the default Compose configuration and a private backup directory outside the repository.

```sh
umask 077
mkdir -p "$HOME/dotbook-backups"
docker compose stop studio
docker compose cp studio:/data/studio.sqlite3 "$HOME/dotbook-backups/studio-$(date +%Y%m%d-%H%M%S).sqlite3"
docker compose start studio
```

Protect the backup like the original photos. To test recovery, create a separate Compose project with a fresh volume and port. Copy the backup into the mounted data directory as UID 10001 before starting the service. Verify health, open a known book and compare a test export. Keep the original volume until recovery is verified. For a routine upgrade back up first, rebuild, run health and export checks, then retain the previous image and database together for rollback.

## Traefik and Kubernetes

Use a dedicated HTTPS hostname at the root path, a private ClusterIP service on port 8000 and authentication on every route, including `/api`. Reject direct unauthenticated access to the pod. Do not cache API responses. Disable request-body capture and external analytics. Keep storage, secrets and ingress configuration outside the image. Runtime ingress, storage and identity are operator responsibilities.

Use one replica, a Recreate strategy and a persistent volume on a filesystem with reliable SQLite locking. Set runAsUser and fsGroup to 10001. Mount a writable temporary directory at `/tmp`. Probe `/api/health` internally for readiness. Account for multipart overhead and temporary storage when setting gateway limits. A full project can contain 500 MiB of originals. Large ZIP transfers and concurrent exports can require several times that much memory. Set an upstream timeout long enough for the benchmark on your hardware. Test with synthetic inputs before storing private projects.

Studio has no per-user isolation or built-in TLS. The browser and API must share an origin. Cluster manifests and a public deployment are intentionally outside this single-host installation.
