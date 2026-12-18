"""Assertions over the packaged manifests. Run with deploy/check-chart.sh."""

import http.client
import os
import ssl
import subprocess
import tarfile
from pathlib import Path
from typing import Any

import pytest
import yaml

CHART = Path(os.environ["DOTBOOK_CHART"])
IMAGE = {"repository": "registry.test:5000/team/studio", "tag": "v2"}
BASE = {"image": IMAGE, "host": "studio.test"}

type Resources = dict[tuple[str, str], dict[str, Any]]


def render(
    values: dict[str, Any] | None = None, *, name: str = "studio", error: bool = False
) -> Resources:
    result = subprocess.run(
        ["helm", "template", name, str(CHART), "-n", "proof", "-f", "-"],
        input=yaml.safe_dump({**BASE, **(values or {})}),
        text=True,
        capture_output=True,
        check=False,
    )
    if error:
        assert result.returncode != 0, f"Accepted invalid values: {values}"
        assert "Error:" in result.stderr
        return {}
    assert result.returncode == 0, result.stderr
    documents = [doc for doc in yaml.safe_load_all(result.stdout) if doc]
    resources = {(doc["kind"], doc["metadata"]["name"]): doc for doc in documents}
    assert len(resources) == len(documents)
    assert all(doc["metadata"]["namespace"] == "proof" for doc in documents)
    return resources


def pod(resources: Resources, name: str = "studio") -> dict[str, Any]:
    return resources["Deployment", name]["spec"]["template"]["spec"]


def test_distribution_has_no_unexpected_files() -> None:
    with tarfile.open(CHART) as chart:
        names = set(chart.getnames())
    assert {
        "dotbook/Chart.yaml",
        "dotbook/values.yaml",
        "dotbook/values.schema.json",
        "dotbook/README.md",
    } <= names
    for name in names:
        path = Path(name)
        if name in (
            "dotbook/.helmignore",
            "dotbook/README.md",
            "dotbook/Chart.yaml",
            "dotbook/values.schema.json",
            "dotbook/values.yaml",
        ):
            continue
        assert path.parts[:2] == ("dotbook", "templates")
        assert path.suffix in {".yaml", ".tpl", ".txt"}


def test_private_defaults_and_stable_upgrade_identity() -> None:
    r = render()
    labels = {"app.kubernetes.io/instance": "studio"}
    deploy = r["Deployment", "studio"]["spec"]
    assert deploy["selector"]["matchLabels"] == labels
    assert deploy["strategy"] == {"type": "Recreate"}
    assert deploy["replicas"] == 1
    assert pod(r)["volumes"][0]["persistentVolumeClaim"]["claimName"] == "studio-books"
    assert (
        r["PersistentVolumeClaim", "studio-books"]["metadata"]["annotations"][
            "helm.sh/resource-policy"
        ]
        == "keep"
    )
    assert r["Service", "studio"]["spec"]["type"] == "ClusterIP"
    assert r["ServiceAccount", "studio"]["automountServiceAccountToken"] is False
    instance = pod(r)
    assert instance["automountServiceAccountToken"] is False
    assert instance["securityContext"]["runAsNonRoot"] is True
    c = instance["containers"][0]
    assert c["securityContext"]["capabilities"]["drop"] == ["ALL"]
    assert c["securityContext"]["readOnlyRootFilesystem"] is True
    assert c["securityContext"]["allowPrivilegeEscalation"] is False
    assert (
        c["startupProbe"]["httpGet"]["path"]
        == c["readinessProbe"]["httpGet"]["path"]
        == "/api/health"
    )
    assert c["livenessProbe"]["tcpSocket"] == {"port": "http"}
    assert r["Middleware", "studio-auth"]["spec"]["basicAuth"] == {
        "secret": "dotbook-users",
        "removeHeader": True,
    }
    route = r["IngressRoute", "studio"]["spec"]
    assert route["tls"]["secretName"] == "dotbook-tls"
    assert route["routes"][0]["middlewares"] == [{"name": "studio-auth"}]
    policy = r["NetworkPolicy", "studio-private"]["spec"]
    assert policy["egress"] == []
    assert policy["ingress"][0]["from"] == [
        {
            "namespaceSelector": {
                "matchLabels": {"kubernetes.io/metadata.name": "kube-system"}
            },
            "podSelector": {"matchLabels": {"app.kubernetes.io/name": "traefik"}},
        }
    ]
    assert r["Pod", "studio-check"]["metadata"]["annotations"]["helm.sh/hook"] == "test"


def test_legacy_values() -> None:
    old = yaml.safe_load((Path(__file__).parents[1] / "examples/legacy.yaml").read_text())
    r = render(old)
    assert pod(r)["containers"][0]["image"] == old["image"]
    assert pod(r)["imagePullSecrets"] == [{"name": "registry-credentials"}]
    auth = r["Middleware", "studio-auth"]["spec"]["basicAuth"]
    assert auth["secret"] == "existing-users"  # noqa: S105 Kubernetes Secret name
    assert (
        r["PersistentVolumeClaim", "studio-books"]["spec"]["storageClassName"] == "local-path"
    )
    assert r["IngressRoute", "studio"]["spec"]["tls"]["secretName"] == "existing-certificate"


def test_operator_overrides() -> None:
    digest = "sha256:" + "e" * 64
    r = render(
        {
            "image": {**IMAGE, "digest": digest, "pullPolicy": "Always"},
            "imagePullSecrets": [{"name": "regcred"}],
            "podLabels": {"app.kubernetes.io/instance": "wrong", "team": "print"},
            "commonAnnotations": {"report": "5"},
            "service": {"port": 9090, "annotations": {"report": "6"}},
            "ingress": {
                "traefik": {"authMiddleware": "forward-auth", "middlewares": ["limits"]}
            },
            "serviceAccount": {"create": False, "name": "operator"},
            "storage": {"existingClaim": "preserved", "subPath": "studio"},
            "livenessProbe": {"enabled": False},
            "readinessProbe": {"timeoutSeconds": 12},
            "nodeSelector": {"pool": "private"},
            "extraEnv": [{"name": "TZ", "value": "Etc/UTC"}],
            "extraVolumes": [{"name": "custom", "emptyDir": {}}],
            "extraVolumeMounts": [{"name": "custom", "mountPath": "/custom"}],
            "tests": {"caConfigMap": "trust"},
            "disruptionBudget": {"enabled": True},
            "fullnameOverride": "library",
        }
    )
    p = pod(r, "library")
    assert p["serviceAccountName"] == "operator"
    assert p["nodeSelector"]["pool"] == "private"
    assert not {k for k, n in r} & {"ServiceAccount", "PersistentVolumeClaim", "Middleware"}
    assert p["imagePullSecrets"] == [{"name": "regcred"}]
    c = p["containers"][0]
    assert c["image"] == IMAGE["repository"] + "@" + digest
    assert c["imagePullPolicy"] == "Always"
    assert "livenessProbe" not in c
    assert c["readinessProbe"]["timeoutSeconds"] == 12
    assert c["env"][1]["name"] == "TZ"
    assert c["volumeMounts"][-1]["mountPath"] == "/custom"
    assert c["volumeMounts"][0]["subPath"] == "studio"
    assert p["volumes"][0]["persistentVolumeClaim"]["claimName"] == "preserved"
    svc = r["Service", "library"]
    assert svc["metadata"]["annotations"]["report"] == "6"
    assert (
        svc["spec"]["selector"].items()
        <= r["Deployment", "library"]["spec"]["template"]["metadata"]["labels"].items()
    )
    route = r["IngressRoute", "library"]["spec"]["routes"][0]
    assert route["services"] == [{"name": "library", "port": 9090}]
    assert route["middlewares"] == [{"name": "forward-auth"}, {"name": "limits"}]
    assert r["PodDisruptionBudget", "library"]["spec"]["minAvailable"] == 1
    assert r["Pod", "library-check"]["spec"]["volumes"][0]["configMap"]["name"] == "trust"


def test_backups_retain_and_isolate() -> None:
    name = "a" * 53
    r = render(
        {"backup": {"enabled": True, "keep": 3}, "storage": {"class": "-", "subPath": "books"}},
        name=name,
    )
    job = next(doc for (k, n), doc in r.items() if k == "CronJob")
    assert len(job["metadata"]["name"]) <= 52
    assert job["spec"]["concurrencyPolicy"] == "Forbid"
    template = job["spec"]["jobTemplate"]["spec"]["template"]
    spec = template["spec"]
    assert not (
        r["Service", name]["spec"]["selector"].items() <= template["metadata"]["labels"].items()
    )
    assert (
        spec["affinity"]["podAffinity"]["requiredDuringSchedulingIgnoredDuringExecution"][0][
            "topologyKey"
        ]
        == "kubernetes.io/hostname"
    )
    assert spec["containers"][0]["args"] == ["rotate", f"/backup/proof/{name}", "--keep", "3"]
    assert spec["containers"][0]["volumeMounts"][0]["readOnly"] is True
    assert spec["containers"][0]["volumeMounts"][0]["subPath"] == "books"
    assert spec["volumes"][0]["persistentVolumeClaim"] == {
        "claimName": name + "-books",
        "readOnly": True,
    }
    assert spec["volumes"][1]["persistentVolumeClaim"]["claimName"] == name + "-backups"
    assert r["PersistentVolumeClaim", name + "-books"]["spec"]["storageClassName"] == ""
    assert (
        r["PersistentVolumeClaim", name + "-backups"]["metadata"]["annotations"][
            "helm.sh/resource-policy"
        ]
        == "keep"
    )
    policy = r["NetworkPolicy", name + "-snapshots"]["spec"]
    assert policy["ingress"] == policy["egress"] == []


def test_internal_ephemeral() -> None:
    r = render({"ingress": {"enabled": False}, "storage": {"enabled": False}, "host": ""})
    assert {k for k, n in r} == {"Deployment", "ServiceAccount", "Service", "NetworkPolicy"}
    assert "emptyDir" in pod(r)["volumes"][0]
    assert r["NetworkPolicy", "studio-private"]["spec"]["ingress"] == []


@pytest.mark.parametrize(
    ("example", "kind"), [("ingress", "Ingress"), ("gateway", "HTTPRoute")]
)
def test_upstream_controller(example: str, kind: str) -> None:
    config = yaml.safe_load(
        (Path(__file__).parents[1] / f"examples/{example}.yaml").read_text()
    )
    r = render(config)
    assert (
        r["NetworkPolicy", "studio-private"]["spec"]["ingress"][0]["from"]
        == config["networkPolicy"]["ingressFrom"]
    )
    assert ("Middleware", "studio-auth") not in r
    spec = r[kind, "studio"]["spec"]
    if kind == "HTTPRoute":
        assert spec["parentRefs"] == config["ingress"]["gateway"]["parentRefs"]
        assert spec["rules"][0]["backendRefs"] == [{"name": "studio", "port": 8000}]
    else:
        assert spec["tls"][0]["hosts"] == [config["host"]]
        assert (
            spec["rules"][0]["http"]["paths"][0]["backend"]["service"]["port"]["number"] == 8080
        )


@pytest.mark.parametrize(
    "values",
    [
        {"image": ""},
        {"image": {"repository": "repo"}},
        {"image": {"repository": "repo", "digest": "sha256:abc"}},
        {"host": "https://studio.test"},
        {"host": "bad..test"},
        {"host": ""},
        {"host": "-studio.test"},
        {"tlsSecret": ""},
        {"authSecret": ""},
        {"replicaCount": 2},
        {"service": {"type": "LoadBalancer"}},
        {"service": {"port": 65536}},
        {"storage": {"subPath": "../other"}},
        {"storage": {"size": "-1Gi"}},
        {"storage": {"enabled": False, "existingClaim": "data"}},
        {"storage": {"enabled": None}},
        {"backup": {"enabled": True}, "storage": {"enabled": False}},
        {"backup": {"enabled": True}, "storage": {"accessMode": "ReadWriteOncePod"}},
        {"backup": {"enabled": True, "storage": {"existingClaim": "studio-books"}}},
        {"backup": {"keep": 0}},
        {"backup": {"schedule": "bad"}},
        {"securityContext": {"privileged": True}},
        {"extraEnv": [{"name": "DOTBOOK_DATA", "value": "/tmp"}]},  # noqa: S108 Rejected value
        {"extraVolumeMounts": [{"name": "other", "mountPath": "/data"}]},
        {"networkPolicy": {"ingressFrom": [{}]}},
        {"tests": {"expectedStatus": 200}},
        {"ingress": {"provider": "typo"}},
        {"ingress": {"provider": "kubernetes", "className": "nginx"}},
        {
            "ingress": {
                "provider": "gateway",
                "externalAuth": True,
                "gateway": {"parentRefs": [{"name": "private", "sectionName": "https"}]},
            }
        },
        {
            "ingress": {"provider": "gateway", "externalAuth": True},
            "networkPolicy": {"enabled": False},
        },
        {"minReadySeconds": 600},
    ],
)
def test_invalid(values: dict[str, Any]) -> None:
    render(values, error=True)


def test_existing_backup_claim_and_policy_overrides() -> None:
    r = render(
        {
            "storage": {"existingClaim": "library"},
            "backup": {
                "enabled": True,
                "storage": {"accessMode": "ReadWriteMany", "existingClaim": "vault"},
            },
            "networkPolicy": {"enabled": False},
            "tests": {"enabled": False},
        }
    )
    assert not {kind for kind, _ in r} & {"PersistentVolumeClaim", "NetworkPolicy", "Pod"}
    volumes = r["CronJob", "studio-backup"]["spec"]["jobTemplate"]["spec"]["template"]["spec"][
        "volumes"
    ]
    assert [v["persistentVolumeClaim"]["claimName"] for v in volumes[:2]] == [
        "library",
        "vault",
    ]
    render({"storage": {"accessMode": "ReadWriteMany"}}, error=True)


def test_hook_rejects_anonymous_success(monkeypatch: pytest.MonkeyPatch) -> None:
    hook = render()["Pod", "studio-check"]["spec"]["containers"][0]
    for var in hook["env"]:
        monkeypatch.setenv(var["name"], var["value"])
    paths: list[str] = []

    class Connection:
        status = 401

        def __init__(self, host: str, timeout: float, context: ssl.SSLContext) -> None:
            assert host == "studio.test"
            assert timeout == 10
            assert context.check_hostname

        def request(self, method: str, path: str) -> None:
            assert method == "GET"
            paths.append(path)

        def getresponse(self) -> Connection:
            return self

        def close(self) -> None:
            pass

    monkeypatch.setattr(http.client, "HTTPSConnection", Connection)
    script = compile(hook["args"][0], "helm-test", "exec")
    # Run the rendered hook script itself against the fake connection.
    exec(script, {})  # noqa: S102
    assert paths == ["/", "/api/health", "/api/examples"]
    Connection.status = 200
    with pytest.raises(SystemExit, match="Unexpected anonymous response"):
        exec(script, {})  # noqa: S102


def test_rollback_owns_both_kubernetes_account_fields() -> None:
    for config in (
        {},
        {"serviceAccount": {"create": False}},
        {"serviceAccount": {"name": "dedicated"}},
    ):
        spec = pod(render(config))
        assert spec["serviceAccount"] == spec["serviceAccountName"]


def test_backup_binds_before_first_schedule_without_database_access() -> None:
    original = {"backup": {"enabled": True, "suspend": True}}
    r = render(original)
    job = next(v for (k, _), v in r.items() if k == "Job")
    spec = job["spec"]["template"]["spec"]
    cron = r["CronJob", "studio-backup"]["spec"]["jobTemplate"]["spec"]["template"]["spec"]
    assert spec["affinity"] == cron["affinity"]
    assert spec["volumes"] == [cron["volumes"][1]]
    assert len(spec["containers"][0]["volumeMounts"]) == 1
    assert "helm.sh/hook" not in job["metadata"].get("annotations", {})
    assert not any(v["name"] == "snapshots" for v in pod(r)["volumes"])
    # A changed immutable Job template must have a different resource name.
    newer = render({**original, "image": {"repository": "repo", "tag": "v3"}})
    assert ("Job", job["metadata"]["name"]) not in newer


def test_public_deployment_omits_basic_auth() -> None:
    r = render(
        {
            "host": "dotbook.app",
            "ingress": {"public": True},
            "storage": {"enabled": False},
            "tests": {"expectedStatus": 200},
        }
    )
    assert ("Middleware", "studio-auth") not in r
    assert ("PersistentVolumeClaim", "studio-books") not in r
    route = r["IngressRoute", "studio"]["spec"]
    assert route["routes"][0]["match"] == "Host(`dotbook.app`)"
    assert "middlewares" not in route["routes"][0]
