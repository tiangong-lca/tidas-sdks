#!/usr/bin/env python3
from __future__ import annotations

import importlib.util
import unittest
from pathlib import Path

spec = importlib.util.spec_from_file_location(
    "check_exact_sha_gate",
    Path(__file__).resolve().parent / "check-exact-sha-gate.py",
)
assert spec and spec.loader
mod = importlib.util.module_from_spec(spec)
spec.loader.exec_module(mod)


class ExactShaGateTests(unittest.TestCase):
    SHA = "a" * 40
    JOBS = ["TypeScript SDK", "Python SDK"]

    def test_accepts_exact_sha_with_all_required_jobs_passed(self) -> None:
        res = mod.evaluate_exact_sha_gate(
            runs=[{"id": 42, "head_sha": self.SHA, "status": "completed", "conclusion": "success"}],
            expected_sha=self.SHA,
            required_jobs=self.JOBS,
            fetch_jobs=lambda _rid: [{"name": n, "status": "completed", "conclusion": "success"} for n in self.JOBS],
        )
        self.assertTrue(res["verified"])
        self.assertEqual(res["run_id"], "42")

    def test_fails_closed_on_sha_or_job_mismatch(self) -> None:
        self.assertFalse(
            mod.evaluate_exact_sha_gate(
                runs=[{"id": 42, "head_sha": "b" * 40, "status": "completed", "conclusion": "success"}],
                expected_sha=self.SHA,
                required_jobs=self.JOBS,
                fetch_jobs=lambda _rid: [{"name": n, "status": "completed", "conclusion": "success"} for n in self.JOBS],
            )["verified"]
        )
        self.assertFalse(
            mod.evaluate_exact_sha_gate(
                runs=[{"id": 42, "head_sha": self.SHA, "status": "completed", "conclusion": "success"}],
                expected_sha=self.SHA,
                required_jobs=self.JOBS,
                fetch_jobs=lambda _rid: [{"name": self.JOBS[0], "status": "completed", "conclusion": "success"}],
            )["verified"]
        )
        self.assertFalse(
            mod.evaluate_exact_sha_gate(
                runs=[],
                expected_sha="bad",
                required_jobs=self.JOBS,
                fetch_jobs=lambda _rid: [],
            )["verified"]
        )

    def test_waits_for_in_progress_run_and_fails_closed_on_failure_or_timeout(self) -> None:
        polls = {"n": 0}
        clock = {"t": 0.0}

        def list_pass():
            polls["n"] += 1
            if polls["n"] < 3:
                return [{"id": 99, "head_sha": self.SHA, "status": "in_progress", "conclusion": None}]
            return [{"id": 99, "head_sha": self.SHA, "status": "completed", "conclusion": "success"}]

        res = mod.evaluate_exact_sha_gate_with_wait(
            list_runs=list_pass,
            expected_sha=self.SHA,
            required_jobs=self.JOBS,
            fetch_jobs=lambda _rid: [{"name": n, "status": "completed", "conclusion": "success"} for n in self.JOBS],
            wait_seconds=60.0,
            poll_interval_seconds=10.0,
            sleep_fn=lambda s: clock.__setitem__("t", clock["t"] + s),
            now_fn=lambda: clock["t"],
        )
        self.assertTrue(res["verified"])
        self.assertEqual(res["run_id"], "99")
        self.assertEqual(res["reason"], "exact-sha-verified-after-wait")

        fail_polls = {"n": 0}
        fail_clock = {"t": 0.0}
        res_fail = mod.evaluate_exact_sha_gate_with_wait(
            list_runs=lambda: (
                fail_polls.__setitem__("n", fail_polls["n"] + 1)
                or (
                    [{"id": 100, "head_sha": self.SHA, "status": "in_progress", "conclusion": None}]
                    if fail_polls["n"] == 1
                    else [{"id": 100, "head_sha": self.SHA, "status": "completed", "conclusion": "failure"}]
                )
            ),
            expected_sha=self.SHA,
            required_jobs=self.JOBS,
            fetch_jobs=lambda _rid: [],
            wait_seconds=300.0,
            poll_interval_seconds=15.0,
            sleep_fn=lambda s: fail_clock.__setitem__("t", fail_clock["t"] + s),
            now_fn=lambda: fail_clock["t"],
        )
        self.assertFalse(res_fail["verified"])
        self.assertEqual(fail_polls["n"], 2)

        t_clock = {"t": 0.0}
        res_to = mod.evaluate_exact_sha_gate_with_wait(
            list_runs=lambda: [{"id": 101, "head_sha": self.SHA, "status": "queued", "conclusion": None}],
            expected_sha=self.SHA,
            required_jobs=self.JOBS,
            fetch_jobs=lambda _rid: [],
            wait_seconds=30.0,
            poll_interval_seconds=15.0,
            sleep_fn=lambda s: t_clock.__setitem__("t", t_clock["t"] + s),
            now_fn=lambda: t_clock["t"],
        )
        self.assertFalse(res_to["verified"])
        self.assertEqual(res_to["reason"], "wait-timeout")


if __name__ == "__main__":
    unittest.main()
