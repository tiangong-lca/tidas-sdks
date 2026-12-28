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


if __name__ == "__main__":
    unittest.main()
