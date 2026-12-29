#!/usr/bin/env python3
"""Fail-closed exact-SHA CI gate verification for release deduplication."""
from __future__ import annotations

import argparse
import json
import os
import re
import subprocess
import time
from typing import Any, Callable

SHA40 = re.compile(r"^[0-9a-f]{40}$")
ACTIVE_STATUSES = frozenset({"queued", "in_progress", "pending", "waiting", "requested"})


def evaluate_exact_sha_gate(
    runs: list[dict[str, Any]],
    expected_sha: str,
    required_jobs: list[str],
    fetch_jobs: Callable[[int], list[dict[str, Any]]],
) -> dict[str, Any]:
    if not SHA40.match(expected_sha or ""):
        return {"verified": False, "run_id": "", "reason": "invalid-sha"}
    if not required_jobs:
        return {"verified": False, "run_id": "", "reason": "missing-required-jobs"}
    for run in runs:
        if (
            run.get("head_sha") != expected_sha
            or run.get("status") != "completed"
            or run.get("conclusion") != "success"
            or run.get("id") is None
        ):
            continue
        try:
            jobs = fetch_jobs(int(run["id"]))
        except Exception:
            continue
        by_name = {j.get("name"): j for j in jobs if isinstance(j, dict)}
        if all(
            by_name.get(name, {}).get("status") == "completed"
            and by_name.get(name, {}).get("conclusion") == "success"
            for name in required_jobs
        ):
            return {"verified": True, "run_id": str(run["id"]), "reason": "exact-sha-verified"}
    return {"verified": False, "run_id": "", "reason": "no-matching-passed-run"}


def evaluate_exact_sha_gate_with_wait(
    list_runs: Callable[[], list[dict[str, Any]]],
    expected_sha: str,
    required_jobs: list[str],
    fetch_jobs: Callable[[int], list[dict[str, Any]]],
    *,
    wait_seconds: float = 0.0,
    poll_interval_seconds: float = 15.0,
    sleep_fn: Callable[[float], None] = time.sleep,
    now_fn: Callable[[], float] = time.monotonic,
) -> dict[str, Any]:
    if not SHA40.match(expected_sha or ""):
        return {"verified": False, "run_id": "", "reason": "invalid-sha"}
    if not required_jobs:
        return {"verified": False, "run_id": "", "reason": "missing-required-jobs"}
    max_wait = max(0.0, float(wait_seconds))
    poll_sec = max(1.0, float(poll_interval_seconds))
    start = now_fn()
    waited = False

    while True:
        runs = list_runs()
        res = evaluate_exact_sha_gate(runs, expected_sha, required_jobs, fetch_jobs)
        if res["verified"]:
            if waited:
                return {"verified": True, "run_id": res["run_id"], "reason": "exact-sha-verified-after-wait"}
            return res
        has_in_flight = any(
            isinstance(r, dict)
            and r.get("head_sha") == expected_sha
            and str(r.get("status") or "") in ACTIVE_STATUSES
            for r in runs
        )
        if not has_in_flight:
            return res
        elapsed = now_fn() - start
        if max_wait <= 0.0 or elapsed >= max_wait:
            return {"verified": False, "run_id": "", "reason": "wait-timeout" if max_wait > 0.0 else "in-flight-no-wait"}
        sleep_fn(min(poll_sec, max(0.001, max_wait - elapsed)))
        waited = True


def _gh_api(endpoint: str) -> dict[str, Any]:
    out = subprocess.check_output(["gh", "api", endpoint], text=True)
    return json.loads(out)


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--repo", default=os.environ.get("GITHUB_REPOSITORY", ""))
    parser.add_argument("--workflow", default="ci.yml")
    parser.add_argument("--sha", default=os.environ.get("GITHUB_SHA", ""))
    parser.add_argument("--require-job", action="append", default=[])
    parser.add_argument("--wait-seconds", type=float, default=0.0)
    parser.add_argument("--poll-interval", type=float, default=15.0)
    args = parser.parse_args(argv)
    try:
        if not args.repo or not SHA40.match(args.sha):
            res = {"verified": False, "run_id": "", "reason": "invalid-arguments"}
        else:
            res = evaluate_exact_sha_gate_with_wait(
                list_runs=lambda: _gh_api(
                    f"/repos/{args.repo}/actions/workflows/{args.workflow}/runs?head_sha={args.sha}&per_page=20"
                ).get("workflow_runs") or [],
                expected_sha=args.sha,
                required_jobs=args.require_job,
                fetch_jobs=lambda rid: _gh_api(f"/repos/{args.repo}/actions/runs/{rid}/jobs?per_page=100").get("jobs") or [],
                wait_seconds=args.wait_seconds,
                poll_interval_seconds=args.poll_interval,
            )
    except Exception as exc:
        res = {"verified": False, "run_id": "", "reason": f"api-error:{type(exc).__name__}"}

    gh_out = os.environ.get("GITHUB_OUTPUT")
    if gh_out:
        with open(gh_out, "a", encoding="utf-8") as f:
            f.write(f"exact_sha_gate_passed={'true' if res['verified'] else 'false'}\n")
            f.write(f"exact_sha_gate_run_id={res['run_id']}\n")
            f.write(f"exact_sha_gate_reason={res['reason']}\n")
    print(json.dumps(res))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
