#!/usr/bin/env python3
"""Unit tests for fail-closed exact-SHA release gate verification."""
from __future__ import annotations

import importlib.util
import unittest
from pathlib import Path

SCRIPT_ROOT = Path(__file__).resolve().parent
REPO_ROOT = SCRIPT_ROOT.parent.parent
spec = importlib.util.spec_from_file_location("check_exact_sha_gate", SCRIPT_ROOT / "check-exact-sha-gate.py")
assert spec and spec.loader
mod = importlib.util.module_from_spec(spec)
spec.loader.exec_module(mod)

SHA = "a" * 40
REQUIRED = ["TypeScript package"]


def mk_run(**overrides):
    base = {
        "id": 101,
        "run_number": 10,
        "run_attempt": 1,
        "head_sha": SHA,
        "event": "push",
        "head_branch": "main",
        "status": "completed",
        "conclusion": "success",
        "created_at": "2026-12-30T00:00:00Z",
    }
    base.update(overrides)
    return base


class ExactShaGateTests(unittest.TestCase):
    def test_verifies_trusted_push_main_latest_run(self) -> None:
        seen_attempt = []
        res = mod.evaluate_exact_sha_gate(
            [mk_run(id=101, run_attempt=2)],
            SHA,
            REQUIRED,
            lambda _rid, att=None: (seen_attempt.append(att), [{"name": "TypeScript package", "status": "completed", "conclusion": "success", "run_id": 101, "run_attempt": 2}])[1],
        )
        self.assertTrue(res["verified"])
        self.assertEqual(res["status"], "verified")
        self.assertEqual(res["run_id"], "101")
        self.assertEqual(res["attempt"], "2")
        self.assertEqual(seen_attempt, [2])

    def test_older_green_never_masks_newer_failed_or_in_flight(self) -> None:
        failed = mod.evaluate_exact_sha_gate(
            [
                mk_run(id=101, run_number=10, status="completed", conclusion="success"),
                mk_run(id=102, run_number=11, status="completed", conclusion="failure"),
            ],
            SHA,
            REQUIRED,
            lambda _rid, _att=None: [{"name": "TypeScript package", "status": "completed", "conclusion": "success"}],
        )
        self.assertFalse(failed["verified"])
        self.assertEqual(failed["status"], "failed")
        self.assertEqual(failed["run_id"], "102")

        inflight = mod.evaluate_exact_sha_gate(
            [
                mk_run(id=101, run_number=10, status="completed", conclusion="success"),
                mk_run(id=103, run_number=12, status="in_progress", conclusion=None),
            ],
            SHA,
            REQUIRED,
            lambda _rid, _att=None: [{"name": "TypeScript package", "status": "completed", "conclusion": "success"}],
        )
        self.assertFalse(inflight["verified"])
        self.assertEqual(inflight["status"], "in_flight")
        self.assertEqual(inflight["run_id"], "103")

    def test_rejects_pr_event_foreign_branch_missing_job_and_api_error(self) -> None:
        self.assertEqual(
            mod.evaluate_exact_sha_gate(
                [mk_run(event="pull_request", head_branch="feat/x")],
                SHA,
                REQUIRED,
                lambda _rid, _att=None: [{"name": "TypeScript package", "status": "completed", "conclusion": "success"}],
            )["status"],
            "absent",
        )
        self.assertEqual(
            mod.evaluate_exact_sha_gate(
                [mk_run(event="push", head_branch="dev")],
                SHA,
                REQUIRED,
                lambda _rid, _att=None: [{"name": "TypeScript package", "status": "completed", "conclusion": "success"}],
            )["status"],
            "absent",
        )
        self.assertEqual(
            mod.evaluate_exact_sha_gate(
                [mk_run(id=102)],
                SHA,
                REQUIRED,
                lambda _rid, _att=None: [],
            )["status"],
            "failed",
        )

        def boom(_rid, _att=None):
            raise RuntimeError("502")

        self.assertEqual(
            mod.evaluate_exact_sha_gate([mk_run(id=103)], SHA, REQUIRED, boom)["status"],
            "api_error",
        )

    def test_wait_handles_visibility_grace_and_fails_fast(self) -> None:
        polls = [0]
        clock = [0.0]

        def list_runs():
            polls[0] += 1
            if polls[0] == 1:
                return []
            if polls[0] == 2:
                return [mk_run(id=201, status="in_progress", conclusion=None)]
            return [mk_run(id=201, status="completed", conclusion="success")]

        res = mod.evaluate_exact_sha_gate_with_wait(
            list_runs,
            SHA,
            REQUIRED,
            lambda _rid, _att=None: [{"name": "TypeScript package", "status": "completed", "conclusion": "success", "run_id": 201, "run_attempt": 1}],
            wait_seconds=60.0,
            poll_interval_seconds=10.0,
            sleep_fn=lambda s: clock.__setitem__(0, clock[0] + s),
            now_fn=lambda: clock[0],
        )
        self.assertTrue(res["verified"])
        self.assertEqual(res["reason"], "exact-sha-verified-after-wait")

        # Newer run fails -> stops immediately without waiting remaining budget
        fpolls = [0]
        fclock = [0.0]

        def list_fail():
            fpolls[0] += 1
            if fpolls[0] == 1:
                return [
                    mk_run(id=200, run_number=1, status="completed", conclusion="success"),
                    mk_run(id=202, run_number=2, status="in_progress", conclusion=None),
                ]
            return [
                mk_run(id=200, run_number=1, status="completed", conclusion="success"),
                mk_run(id=202, run_number=2, status="completed", conclusion="failure"),
            ]

        res_fail = mod.evaluate_exact_sha_gate_with_wait(
            list_fail,
            SHA,
            REQUIRED,
            lambda _rid, _att=None: [{"name": "TypeScript package", "status": "completed", "conclusion": "success"}],
            wait_seconds=600.0,
            poll_interval_seconds=15.0,
            sleep_fn=lambda s: fclock.__setitem__(0, fclock[0] + s),
            now_fn=lambda: fclock[0],
        )
        self.assertFalse(res_fail["verified"])
        self.assertEqual(res_fail["status"], "failed")
        self.assertEqual(fpolls[0], 2)

        # Blocking rules + workflow contract assertions
        self.assertTrue(mod.should_block_release({"status": "failed"}, fail_on_failed_gate=True))
        self.assertTrue(mod.should_block_release({"status": "api_error"}, fail_on_api_error=True))
        self.assertTrue(mod.should_block_release({"status": "timeout"}, fail_on_timeout=True))
        self.assertTrue(mod.should_block_release({"status": "invalid"}))
        self.assertTrue(mod.should_block_release({"status": "absent"}, fail_on_absent=True))
        self.assertFalse(
            mod.should_block_release(
                {"status": "absent"},
                fail_on_failed_gate=True,
                fail_on_api_error=True,
                fail_on_timeout=True,
            )
        )

        tag_yml = (REPO_ROOT / ".github/workflows/tag-release-from-merge.yml").read_text(encoding="utf-8")
        pub_yml = (REPO_ROOT / ".github/workflows/publish.yml").read_text(encoding="utf-8")
        self.assertIn("--event push --branch main", tag_yml)
        self.assertIn("--fail-on-failed-gate", tag_yml)
        self.assertIn("--fail-on-api-error", tag_yml)
        self.assertIn("--fail-on-timeout", tag_yml)
        self.assertIn("--fail-on-absent", tag_yml)
        self.assertIn("steps.exact_gate.outputs.exact_sha_gate_passed == 'true'", tag_yml)
        self.assertNotIn("  tag-release:\n    runs-on: ubuntu-latest\n    env:\n      GH_TOKEN:", tag_yml)
        self.assertIn("--event push --branch main", pub_yml)
        self.assertIn("--fail-on-failed-gate", pub_yml)
        self.assertIn("--fail-on-api-error", pub_yml)
        self.assertIn("--fail-on-timeout", pub_yml)
        self.assertIn("--fail-on-absent", pub_yml)
        self.assertIn("git merge-base --is-ancestor", pub_yml)
        self.assertIn("typescript-verified-pack-", pub_yml)
        self.assertIn("TIDAS_SDK_EXPORT_PACK_DIR", pub_yml)
        self.assertIn('pnpm publish "$VERIFIED_PACK_TARBALL"', pub_yml)

    def test_missing_run_attempt_fails_closed_and_cli_blocks_all_unverified_states(self) -> None:
        from unittest import mock

        bad_run = mk_run(id=301)
        bad_run.pop("run_attempt")
        res = mod.evaluate_exact_sha_gate(
            [bad_run],
            SHA,
            REQUIRED,
            lambda _rid, _att=None: [{"name": "TypeScript package", "status": "completed", "conclusion": "success", "run_attempt": 2}],
        )
        self.assertFalse(res["verified"])
        self.assertEqual(res["status"], "invalid")
        self.assertEqual(res["attempt"], "")

        # Job from mismatched attempt, missing attempt, boolean attempt, or missing/invalid/contradictory run_id must never qualify
        for bad_job in (
            {"name": "TypeScript package", "status": "completed", "conclusion": "success", "run_id": 302, "run_attempt": 1},
            {"name": "TypeScript package", "status": "completed", "conclusion": "success", "run_id": 302},
            {"name": "TypeScript package", "status": "completed", "conclusion": "success", "run_id": 302, "run_attempt": True},
            {"name": "TypeScript package", "status": "completed", "conclusion": "success", "run_attempt": 2},
            {"name": "TypeScript package", "status": "completed", "conclusion": "success", "run_attempt": 2, "run_id": True},
            {"name": "TypeScript package", "status": "completed", "conclusion": "success", "run_attempt": 2, "run_id": 0},
            {"name": "TypeScript package", "status": "completed", "conclusion": "success", "run_attempt": 2, "run_id": "302"},
            {"name": "TypeScript package", "status": "completed", "conclusion": "success", "run_attempt": 2, "run_id": 999},
        ):
            res_bad = mod.evaluate_exact_sha_gate(
                [mk_run(id=302, run_attempt=2)],
                SHA,
                REQUIRED,
                lambda _rid, _att=None, _bj=bad_job: [_bj],
            )
            self.assertFalse(res_bad["verified"], f"bad_job should fail: {bad_job}")
            self.assertEqual(res_bad["status"], "failed", f"bad_job status: {bad_job}")

        # Exercise main() with exact tag-release-from-merge.yml flags across all 6 statuses
        base_argv = [
            "--repo", "tiangong-lca/tidas-sdks",
            "--workflow", "ci.yml",
            "--sha", SHA,
            "--event", "push",
            "--branch", "main",
            "--require-job", "TypeScript package",
            "--fail-on-failed-gate",
            "--fail-on-api-error",
            "--fail-on-timeout",
            "--fail-on-absent",
        ]
        for status, expected_rc in (
            ("verified", 0),
            ("failed", 1),
            ("invalid", 1),
            ("absent", 1),
            ("api_error", 1),
            ("timeout", 1),
        ):
            with mock.patch.object(
                mod,
                "evaluate_exact_sha_gate_with_wait",
                return_value={
                    "verified": status == "verified",
                    "status": status,
                    "run_id": "123",
                    "attempt": "1" if status == "verified" else "",
                    "reason": f"sim-{status}",
                },
            ):
                rc = mod.main(base_argv)
                self.assertEqual(rc, expected_rc, f"status={status}")


if __name__ == "__main__":
    unittest.main()
