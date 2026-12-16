"""Offline release checks. Never invoke apply or contact a cluster."""
import shutil
import subprocess
import unittest
from pathlib import Path

try:
    import yaml
except ImportError:
    yaml = None

ROOT = Path(__file__).resolve().parents[1]


def render(path):
    output = subprocess.check_output(["kubectl", "kustomize", path], cwd=ROOT)
    return {item["kind"]: item for item in yaml.safe_load_all(output)}


@unittest.skipUnless(yaml and shutil.which("kubectl"), "needs PyYAML and kubectl")
class KubernetesRelease(unittest.TestCase):
    def test_app_and_external(self):
        ingress = yaml.safe_load((ROOT / "deploy/k8s/ingress.yaml").read_bytes())
        route = ingress["spec"]["rules"][0]["http"]["paths"][0]["backend"]["service"]
        for variant in ("app", "external"):
            with self.subTest(variant=variant):
                items = render("deploy/k8s/" + variant)
                self.assertEqual(set(items), {"ConfigMap", "Deployment", "Service", "PodDisruptionBudget"})
                svc = items["Service"]
                self.assertEqual(route["name"], svc["metadata"]["name"])
                self.assertEqual(route["port"]["name"], svc["spec"]["ports"][0]["name"])
                self.assertEqual(svc["spec"]["type"], "ClusterIP")
                deploy = items["Deployment"]["spec"]
                self.assertEqual(deploy["replicas"], 2)
                self.assertEqual(deploy["template"]["metadata"]["labels"], svc["spec"]["selector"])
                pod = deploy["template"]["spec"]
                app = pod["containers"][0]
                self.assertFalse(pod["automountServiceAccountToken"])
                self.assertTrue(app["securityContext"]["readOnlyRootFilesystem"])
                self.assertEqual(app["ports"][0]["containerPort"], 8765)
                self.assertEqual(app["readinessProbe"]["httpGet"]["path"], "/readyz")
                self.assertEqual(app["livenessProbe"]["httpGet"]["path"], "/healthz")
                ref = app["envFrom"][0]["configMapRef"]["name"]
                self.assertEqual(items["ConfigMap"]["metadata"]["name"], ref)
                volumes = {v["name"]: v for v in pod["volumes"]}
                sources = volumes["credentials"]["projected"]["sources"]
                paths = {s["secret"]["name"]: s["secret"]["items"][0]["path"] for s in sources}
                self.assertEqual(paths, {"flowdesk-db": "db_password", "flowdesk-admin": "admin_password"})
                self.assertEqual({e["value"] for e in app["env"]},
                                 {"/run/secrets/" + p for p in paths.values()})
                cfg = items["ConfigMap"]["data"]
                if variant == "external":
                    self.assertEqual(cfg["PGSSLMODE"], "verify-full")
                    self.assertEqual(volumes["db-ca"]["configMap"]["name"], "flowdesk-db-ca")
                    self.assertEqual(cfg["PGSSLROOTCERT"], "/etc/flowdesk/ca/ca.crt")
                else:
                    self.assertEqual(cfg["PGHOST"], "flowdesk-postgres")
                    self.assertEqual(cfg["PGDATABASE"], "flowdesk")

    def test_database(self):
        items = render("deploy")
        state = items["StatefulSet"]["spec"]
        self.assertEqual(state["replicas"], 1)
        self.assertEqual(state["serviceName"], "flowdesk-postgres")
        self.assertEqual(items["Service"]["spec"]["clusterIP"], "None")
        self.assertEqual({c["metadata"]["name"] for c in state["volumeClaimTemplates"]}, {"data", "backups"})
        policy = items["NetworkPolicy"]["spec"]
        self.assertEqual(policy["podSelector"]["matchLabels"], state["template"]["metadata"]["labels"])
        labels = policy["ingress"][0]["from"][0]["podSelector"]["matchLabels"]
        self.assertEqual(labels, render("deploy/k8s/app")["Service"]["spec"]["selector"])
        self.assertEqual(policy["ingress"][0]["ports"][0]["port"], 5432)
        for name in ("init-db.sh", "backup.sh", "restore.sh"):
            self.assertEqual(items["ConfigMap"]["data"][name],
                             (ROOT / "deploy" / name).read_text(encoding="utf-8"))
