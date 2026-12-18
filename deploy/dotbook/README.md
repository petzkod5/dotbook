# DotBook Studio for Kubernetes

This application chart deploys DotBook Studio. User books and photos stay in browser IndexedDB; the server stores only anonymous usage telemetry in `telemetry.sqlite3` (or runs fully ephemeral with `storage.enabled: false`). Use `ingress.public: true` (see `deploy/examples/public.yaml`) for public deployments behind Cloudflare, or leave `ingress.public: false` for authenticated private deployments.

## Before installing

- Use Helm 3 or 4 and Kubernetes 1.27 or later. Use a dedicated namespace, an enforcing NetworkPolicy implementation, a storage class with reliable SQLite locking, and a private, trusted image built from this repository's Dockerfile. There is no default public image. Pin a digest in production.
- Default routing requires the Traefik Kubernetes CRD provider, `traefik.io/v1alpha1` resources, the `websecure` entry point, private DNS, an existing TLS Secret and a [BasicAuth Secret](https://doc.traefik.io/traefik/master/reference/routing-configuration/http/middlewares/basicauth/) with a bcrypt htpasswd file in key `users`. Keep credentials and registry configuration outside Helm values. Values are recorded in release history.
- For a first evaluation without a controller, set `ingress.enabled=false`. The service stays ClusterIP and default policy denies all pod ingress. Use an authorized loopback port-forward. Only grant port-forward, exec, Secret, PVC and pod creation permissions to trusted operators.

## Install

Run commands from the repository root with `KUBE_CONTEXT`, `STUDIO_REPOSITORY` and `STUDIO_DIGEST` set. The digest includes `sha256:`. The example below creates an internal-only release. Use the downloaded chart archive in place of `./deploy/dotbook` if preferred.

```sh
: "${KUBE_CONTEXT:?}" "${STUDIO_REPOSITORY:?}" "${STUDIO_DIGEST:?}"
helm upgrade --install studio ./deploy/dotbook \
  --kube-context "$KUBE_CONTEXT" --namespace dotbook --create-namespace \
  --set-string image.repository="$STUDIO_REPOSITORY" \
  --set-string image.digest="$STUDIO_DIGEST" \
  --set ingress.enabled=false --wait --wait-for-jobs --timeout 10m
kubectl --context "$KUBE_CONTEXT" -n dotbook port-forward service/studio 8000:8000 --address=127.0.0.1
```

Open http://127.0.0.1:8000. For an authenticated installation, start with one of the [example files](https://github.com/petzkod5/dotbook/tree/main/deploy/examples), change the registry, host, claims, controller selectors and credentials references to match your environment, and save a private copy **outside** the chart directory. The example registry and tags are illustrative.

```sh
: "${KUBE_CONTEXT:?}" "${STUDIO_VALUES:?}"
helm lint --strict ./deploy/dotbook -f "$STUDIO_VALUES"
helm upgrade --install studio ./deploy/dotbook \
  --kube-context "$KUBE_CONTEXT" -n dotbook -f "$STUDIO_VALUES" \
  --wait --wait-for-jobs --timeout 10m
helm test studio --kube-context "$KUBE_CONTEXT" -n dotbook --logs
```

Use the [deployment guide](https://github.com/petzkod5/dotbook/blob/main/docs/deployment.md) for secret setup, capacity results and offline restore. Inspect the actual certificate and authenticate with a test book. Check uploads, previews and PDFs before adding private photos. The hook checks anonymous HTTPS responses at `/`, `/api/health` and `/api/examples` without following redirects or printing response bodies. It does not establish that a permitted login succeeds. Confirm the controller is the only pod traffic source that can reach Studio.

## Configure the release

The annotated `values.yaml` lists defaults. Run `helm show values ./deploy/dotbook` and inspect `values.schema.json` for types and validation. Helm merges maps and replaces lists. Kubernetes-native fields below accept the corresponding Kubernetes objects directly. They are trusted operator input, never evaluated as template programs.

| Values | Behavior |
| --- | --- |
| `image.repository`, `image.tag`, `image.digest`, `image.pullPolicy` | Registry path without tag. Supply a tag or digest. A digest takes precedence. Pull policy defaults to IfNotPresent. Quote numeric tags. |
| `imagePullSecrets`, `imagePullSecret` | List of local name references plus the optional legacy string. Used for Studio, tests and snapshots. |
| `fullnameOverride` | Defaults to the release name. Use a DNS label starting with a letter, up to 53 characters. Choose once at install. |
| `commonLabels`, `commonAnnotations` | Metadata on managed resources. Standard identity labels and retained-claim annotations win. Use quoted strings. |
| `podLabels`, `podAnnotations`, `service.annotations`, `serviceAccount.annotations` | Additional workload or resource-specific metadata. Pod annotations can configure injection or rollout checksums. |
| `serviceAccount.create`, `serviceAccount.name` | Separate account by default. Disable creation to use a named existing account or the namespace default. Service account token automount stays off. |
| `service.port`, `service.ipFamilies`, `service.ipFamilyPolicy` | Internal port and optional dual-stack settings. The target is the Studio HTTP socket on 8000. No unauthenticated NodePort or LoadBalancer is generated. |
| `ingress.enabled`, `ingress.provider`, `ingress.annotations`, `host` | Enable one root-host route. Providers are traefik, kubernetes and gateway. Host is a DNS name without port or scheme. No path rewriting. |
| `tlsSecret`, `authSecret` | Certificate for Traefik or Ingress, plus the Traefik basic auth secret. The Gateway listener owns its certificate. |
| `ingress.traefik` | Configure entryPoints, priority, tlsOptions, authMiddleware and middlewares. Use an existing same-namespace auth middleware for SSO. Additional middleware names run after authentication. BasicAuth strips the authorization header. |
| `ingress.className`, `ingress.gateway.parentRefs` | Set an explicit Ingress class or select one or more Gateway HTTPS listeners by name and sectionName. For cross-namespace Gateway attachments, authorize the route namespace on the listener. |
| `ingress.externalAuth` | Required acknowledgement for Ingress and Gateway API. The controller must already enforce authentication and HTTPS across the entire origin. This flag cannot configure your identity provider. |
| `networkPolicy.enabled`, `traefikNamespace`, `traefikLabel` | Default peer requires both kube-system namespace and app.kubernetes.io/name=traefik. Disable the policy only when equivalent enforcement exists externally. |
| `networkPolicy.ingressFrom`, `networkPolicy.egress` | Native peers replace the default. Non-Traefik controllers require explicit peers when policy is enabled. Each peer can reach all app routes directly. No outbound rules by default. Backup policy remains deny-all. |
| `storage.enabled`, `storage.existingClaim`, `storage.subPath` | Retained managed data PVC by default. A named existing claim is never managed by Helm. A relative subdirectory is optional. Disabling persistence uses emptyDir and loses data when a pod is replaced. |
| `storage.size`, `storage.class`, `storage.accessMode` | Defaults to 1Gi (for anonymous `telemetry.sqlite3`), cluster default class and ReadWriteOnce. Use "-" for no class or ReadWriteOncePod for exclusive CSI access without backup jobs. |
| `storage.labels`, `storage.annotations`, `storage.retain` | Applied to managed claims. Setting retain=false allows Helm deletion and can destroy data. Existing claims ignore provisioning settings. |
| `scratch`, `resources` | emptyDir settings for /tmp and native requests/limits. Memory-backed scratch counts towards memory usage. Budget disk for uploads plus copies and PDFs. |
| `startupProbe`, `readinessProbe`, `livenessProbe` | Configure enabled, initialDelaySeconds, timeoutSeconds, periodSeconds and failureThreshold independently. Startup/readiness check SQLite. TCP liveness tolerates transient database contention. |
| `podSecurityContext`, `securityContext` | UID, group, fsGroup, ownership policy, seccomp and container settings. Non-root, read-only root, no privilege escalation and dropped capabilities are required for chart containers. |
| `nodeSelector`, `tolerations`, `priorityClassName`, `runtimeClassName` | Common scheduling settings. Studio also supports native affinity and topologySpreadConstraints. |
| `terminationGracePeriodSeconds`, `revisionHistoryLimit`, `minReadySeconds`, `progressDeadlineSeconds` | Configure shutdown and rollout timing. Allow enough time for an active export and storage reattachment. |
| `disruptionBudget.enabled` | Opt-in minAvailable=1. This can block voluntary node drains. Arrange a maintenance window and disable it before a planned drain. |
| `extraEnv`, `extraEnvFrom`, `extraVolumes`, `extraVolumeMounts`, `initContainers`, `extraContainers` | Studio pod only. Use native lists with secret references. Reserve DOTBOOK_DATA, /data, /tmp, books, scratch and studio. Supply appropriate security contexts for any additional containers. They share the pod's trust boundary. |
| `tests.enabled`, `tests.caConfigMap`, `tests.expectedStatus`, `tests.timeoutSeconds` | With routing on, run the anonymous HTTPS test through internal DNS. Private CA bundles use key ca.crt. Expect 401 by default. Check the SSO redirect destination separately if using a redirect status. The test pod needs DNS and HTTPS egress if a namespace policy denies traffic. |

### Routing profiles

- **traefik.yaml** uses the [Traefik CRDs](https://doc.traefik.io/traefik/reference/routing-configuration/kubernetes/crd/http/ingressroute/). Create or remove references to extra middleware and TLS options before installation.
- **ingress.yaml** uses [networking.k8s.io/v1 Ingress](https://kubernetes.io/docs/concepts/services-networking/ingress/). An Ingress class or certificate alone does not provide authentication. Configure the upstream mechanism first.
- **gateway.yaml** uses [Gateway API v1 HTTPRoute](https://gateway-api.sigs.k8s.io/api-types/httproute/). Install the CRDs, controller, HTTPS listener and authentication policy separately. Check Accepted and ResolvedRefs conditions.
- **internal.yaml** requires no routing CRDs. Change the service account and CSI settings to match the cluster. A direct peer explicitly added under ingressFrom bypasses the controller.

[Network policies](https://kubernetes.io/docs/concepts/services-networking/network-policies/) are additive. Audit other policies, namespace permissions and host-network exceptions. Never expose a second path to the raw service. Size proxy body limits above the 500 MiB book limit plus multipart overhead. Budget at least 180 seconds as a starting point for large exports and measure on your hardware.

## Backups

Enable `backup.enabled` only with the new Studio image containing `python -m dotbook.backup rotate`. A one-time storage check runs even if the schedule is suspended. It binds [delayed-provisioning volumes](https://kubernetes.io/docs/concepts/storage/storage-classes/#volume-binding-mode) on the Studio node and checks write and hard-link support inside a temporary directory. It cannot mount the live database. Use `--wait --wait-for-jobs` and inspect failed Jobs before relying on backup coverage. The check runs again when its immutable pod template changes.

The scheduled pod runs on the Studio node, mounts the database read-only, and writes SQLite online snapshots to a separate claim. The CSI driver must support same-node [ReadWriteOnce sharing](https://kubernetes.io/docs/concepts/storage/persistent-volumes/#access-modes), reliable SQLite locking and hard links on the destination. Use a compatible volume topology. Set storage.accessMode accurately for existing claims. ReadWriteOncePod cannot be shared with this job.

| Values | Behavior |
| --- | --- |
| `backup.schedule`, `backup.timeZone`, `backup.suspend` | Daily at 03:15 Etc/UTC by default. Use a five-field cron expression and a separate [time zone](https://kubernetes.io/docs/concepts/workloads/controllers/cron-jobs/#time-zones). |
| `backup.storage` | Separate 2Gi retained PVC by default. Configure size, class, accessMode, annotations, labels, retain or existingClaim. The snapshot volume also allows ReadWriteMany if it supports reliable hard links and locking. Never use the data claim as the destination. |
| `backup.keep` | Keep seven verified snapshots by default. Reserve room for keep + 1 full databases. The default backup volume will need expansion for a database approaching 5 GiB. A failed save never prunes older snapshots. |
| `backup.startingDeadlineSeconds`, `backup.activeDeadlineSeconds`, `backup.backoffLimit` | Control missed schedules, total duration and retries. Overlapping CronJob runs are forbidden. Avoid concurrent manual jobs. |
| `backup.successfulJobsHistoryLimit`, `backup.failedJobsHistoryLimit` | Finished Kubernetes Job history, independent of snapshot retention. |
| `backup.resources`, `backup.podAnnotations` | Native backup requests/limits and pod annotations. The job does not inherit the app's extra containers, environment or mounts. |

Rehearse the following on a synthetic book. Substitute the actual job name from Helm install notes for long release names.

```sh
job="studio-verify-$(date +%s)"
kubectl --context "$KUBE_CONTEXT" -n dotbook create job "$job" --from=cronjob/studio-backup
kubectl --context "$KUBE_CONTEXT" -n dotbook wait --for=condition=complete "job/$job" --timeout=30m
kubectl --context "$KUBE_CONTEXT" -n dotbook logs "job/$job"
```

The log prints the snapshot filename. The backup PVC holds `<namespace>/<release>/dotbook-<UTC timestamp>.sqlite3`. Check the last successful time, failed or pending jobs, free space and snapshot age. Copy verified backups to encrypted storage in a separate failure domain. Restore into an **empty** data claim with `python -m dotbook.backup restore /path/to/snapshot.sqlite3` in an isolated pod using the same Studio image. Mount the backup claim read-only, mount the selected data subdirectory at /data and supply writable /tmp. Remove the recovery pod before starting Studio. Validate a book and its PDF before switching traffic.

## Upgrade and removal

1. Back up first, retain the prior image and save the release values securely. Deployments keep one replica and use Recreate. Upgrades interrupt service while the writer is replaced. HPA or concurrent writers are unsupported.
2. From 0.1.x, keep the release name, namespace and original claim settings. The legacy scalar image and original host, secret and controller fields still work. Move to the image map when convenient. Pass a complete values file to `helm upgrade --reset-values` so new defaults are loaded. Alternatively use [`--reset-then-reuse-values`](https://helm.sh/docs/helm/helm_upgrade/) on Helm versions supporting that flag. Do not use `--reuse-values` across the 0.1 to 0.2 boundary, as it discards required new defaults. Check the rendered claims before proceeding.
3. Do not change fullnameOverride, subPath, access mode, class or claim ownership in place. Provision a new claim and rehearse restore for storage migrations. For expansion check driver support and back up first.
4. Use `helm history` and `helm rollback` with an explicit context, namespace and revision. Application rollback does not reverse a storage change. Keep pre-upgrade snapshots.
5. A managed claim with retain=true survives Helm uninstall. Namespace deletion and storage reclaim policies can still delete data. On reinstall set storage.existingClaim and backup.storage.existingClaim to retained names. Confirm contents before deleting any volume.

## Packaging

From the repository root, with Helm and uv on PATH, run `./deploy/check-chart.sh`. Set `KUBECONFORM=1` for network-backed Kubernetes and CRD schema checks and `CHART_OUTPUT` to an absolute output directory for the tested archive. CI verifies Helm 3 and 4 and attaches a chart artifact. For an operator-managed OCI release, push the tested archive with `helm push PATH_TO_TGZ oci://REGISTRY/CHARTS`. Publish the corresponding Studio image separately and set its digest in the private deployment values.
