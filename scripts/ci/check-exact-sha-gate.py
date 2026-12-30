#!/usr/bin/env python3
"""Fail-closed exact-SHA CI gate verification for release deduplication."""
from __future__ import annotations

import argparse
import json
import os
import re
import subprocess
import sys
import time
from datetime import datetime
from typing import Any, Callable

SHA40 = re.compile(r"^[0-9a-f]{40}$")
ACTIVE_STATUSES = frozenset({"queued", "in_progress", "pending", "waiting", "requested"})
DEFAULT_API_TIMEOUT_S = 30.0


def _parse_ts(value: Any) -> float:
    if not isinstance(value, str) or not value:
        return 0.0
    try:
        return datetime.fromisoformat(value.replace("Z", "+00:00")).timestamp()
    except ValueError:
        return 0.0


def _sort_runs_newest_first(runs: list[dict[str, Any]]) -> list[dict[str, Any]]:
    return sorted(
        runs,
        key=lambda r: (
            int(r.get("run_number") or 0),
            _parse_ts(r.get("created_at")),
            int(r.get("id") or 0),
        ),
        reverse=True,
    )


def evaluate_exact_sha_gate(
    runs: list[dict[str, Any]],
    expected_sha: str,
    required_jobs: list[str],
    fetch_jobs: Callable[..., list[dict[str, Any]]],
    *,
    expected_event: str = "push",
    expected_branch: str = "main",
) -> dict[str, Any]:
    if not SHA40.match(expected_sha or ""):
        return {"verified": False, "status": "invalid", "run_id": "", "attempt": "", "reason": "invalid-sha"}
    if not required_jobs:
        return {"verified": False, "status": "invalid", "run_id": "", "attempt": "", "reason": "missing-required-jobs"}

    allowed_events = {e.strip() for e in (expected_event or "").split(",") if e.strip()}
    matching: list[dict[str, Any]] = []
    for run in runs:
        if not isinstance(run, dict):
            continue
        if run.get("head_sha") != expected_sha or run.get("id") is None:
            continue
        if allowed_events and str(run.get("event") or "") not in allowed_events:
            continue
        if expected_branch and str(run.get("head_branch") or "") != expected_branch:
            continue
        matching.append(run)

    if not matching:
        return {"verified": False, "status": "absent", "run_id": "", "attempt": "", "reason": "no-matching-run"}

    # Latest-run-wins: an older green run must never mask a newer failed or in-flight trusted run.
    latest = _sort_runs_newest_first(matching)[0]
    run_id = str(latest["id"])
    raw_attempt = latest.get("run_attempt")
    if isinstance(raw_attempt, bool) or not isinstance(raw_attempt, int) or raw_attempt < 1:
        return {
            "verified": False,
            "status": "invalid",
            "run_id": run_id,
            "attempt": "",
            "reason": "missing-or-invalid-run-attempt",
        }
    attempt = str(raw_attempt)
    status = str(latest.get("status") or "")
    conclusion = str(latest.get("conclusion") or "")

    if status in ACTIVE_STATUSES:
        return {
            "verified": False,
            "status": "in_flight",
            "run_id": run_id,
            "attempt": attempt,
            "reason": "latest-run-in-flight",
        }
    if status != "completed" or conclusion != "success":
        return {
            "verified": False,
            "status": "failed",
            "run_id": run_id,
            "attempt": attempt,
            "reason": f"latest-run-failed:{conclusion or status or 'unknown'}",
        }

    try:
        try:
            jobs = fetch_jobs(int(latest["id"]), raw_attempt)
        except TypeError:
            jobs = fetch_jobs(int(latest["id"]))
    except Exception as exc:
        return {
            "verified": False,
            "status": "api_error",
            "run_id": run_id,
            "attempt": attempt,
            "reason": f"jobs-fetch-error:{type(exc).__name__}",
        }

    if not isinstance(jobs, list):
        return {
            "verified": False,
            "status": "api_error",
            "run_id": run_id,
            "attempt": attempt,
            "reason": "jobs-invalid-response",
        }

    by_name: dict[str, dict[str, Any]] = {}
    for j in jobs:
        if not isinstance(j, dict) or not j.get("name"):
            continue
        j_att = j.get("run_attempt")
        if isinstance(j_att, bool) or not isinstance(j_att, int) or j_att != raw_attempt:
            continue
        if "run_id" in j:
            j_rid = j.get("run_id")
            if isinstance(j_rid, bool) or not isinstance(j_rid, int) or str(j_rid) != run_id:
                continue
        by_name[str(j["name"])] = j
    if not all(
        by_name.get(name, {}).get("status") == "completed"
        and by_name.get(name, {}).get("conclusion") == "success"
        for name in required_jobs
    ):
        return {
            "verified": False,
            "status": "failed",
            "run_id": run_id,
            "attempt": attempt,
            "reason": "required-jobs-incomplete",
        }

    return {
        "verified": True,
        "status": "verified",
        "run_id": run_id,
        "attempt": attempt,
        "reason": "exact-sha-verified",
    }


def evaluate_exact_sha_gate_with_wait(
    list_runs: Callable[[], list[dict[str, Any]]],
    expected_sha: str,
    required_jobs: list[str],
    fetch_jobs: Callable[..., list[dict[str, Any]]],
    *,
    expected_event: str = "push",
    expected_branch: str = "main",
    wait_seconds: float = 0.0,
    poll_interval_seconds: float = 15.0,
    visibility_grace_polls: int = 2,
    sleep_fn: Callable[[float], None] = time.sleep,
    now_fn: Callable[[], float] = time.monotonic,
) -> dict[str, Any]:
    if not SHA40.match(expected_sha or ""):
        return {"verified": False, "status": "invalid", "run_id": "", "attempt": "", "reason": "invalid-sha"}
    if not required_jobs:
        return {"verified": False, "status": "invalid", "run_id": "", "attempt": "", "reason": "missing-required-jobs"}

    max_wait = max(0.0, float(wait_seconds))
    poll_sec = max(1.0, float(poll_interval_seconds))
    start = now_fn()
    waited = False
    absent_polls = 0

    while True:
        try:
            runs = list_runs()
        except Exception as exc:
            return {
                "verified": False,
                "status": "api_error",
                "run_id": "",
                "attempt": "",
                "reason": f"runs-fetch-error:{type(exc).__name__}",
            }

        res = evaluate_exact_sha_gate(
            runs,
            expected_sha,
            required_jobs,
            fetch_jobs,
            expected_event=expected_event,
            expected_branch=expected_branch,
        )
        if res["status"] == "verified":
            if waited:
                return {**res, "reason": "exact-sha-verified-after-wait"}
            return res
        if res["status"] in ("failed", "api_error", "invalid"):
            return res

        elapsed = now_fn() - start
        if res["status"] == "absent":
            absent_polls += 1
            if max_wait <= 0.0 or absent_polls > visibility_grace_polls or elapsed >= max_wait:
                return res
            sleep_fn(min(poll_sec, max(0.001, max_wait - elapsed)))
            waited = True
            continue

        # status == "in_flight"
        if max_wait <= 0.0 or elapsed >= max_wait:
            return {
                "verified": False,
                "status": "timeout",
                "run_id": res["run_id"],
                "attempt": res["attempt"],
                "reason": "wait-timeout" if max_wait > 0.0 else "in-flight-no-wait",
            }
        sleep_fn(min(poll_sec, max(0.001, max_wait - elapsed)))
        waited = True


def should_block_release(
    res: dict[str, Any],
    *,
    fail_on_failed_gate: bool = False,
    fail_on_api_error: bool = False,
    fail_on_timeout: bool = False,
    fail_on_absent: bool = False,
) -> bool:
    status = res.get("status")
    return bool(
        status == "invalid"
        or (fail_on_failed_gate and status == "failed")
        or (fail_on_api_error and status == "api_error")
        or (fail_on_timeout and status == "timeout")
        or (fail_on_absent and status == "absent")
    )


def _gh_api_paginated(endpoint: str, field: str, timeout_s: float = DEFAULT_API_TIMEOUT_S) -> list[dict[str, Any]]:
    if timeout_s <= 0.0:
        raise TimeoutError("api-budget-exhausted")
    effective_timeout = max(1.0, min(DEFAULT_API_TIMEOUT_S, timeout_s))
    out = subprocess.check_output(
        ["gh", "api", "--paginate", "--slurp", endpoint],
        text=True,
        timeout=effective_timeout,
    )
    parsed = json.loads(out)
    if isinstance(parsed, list):
        items: list[dict[str, Any]] = []
        for page in parsed:
            if isinstance(page, dict) and isinstance(page.get(field), list):
                items.extend(page[field])
        return items
    if isinstance(parsed, dict) and isinstance(parsed.get(field), list):
        return parsed[field]
    return []


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--repo", default=os.environ.get("GITHUB_REPOSITORY", ""))
    parser.add_argument("--workflow", default="ci.yml")
    parser.add_argument("--sha", default=os.environ.get("GITHUB_SHA", ""))
    parser.add_argument("--event", default="push")
    parser.add_argument("--branch", default="main")
    parser.add_argument("--require-job", action="append", default=[])
    parser.add_argument("--wait-seconds", type=float, default=0.0)
    parser.add_argument("--poll-interval", type=float, default=15.0)
    parser.add_argument("--fail-on-failed-gate", action="store_true")
    parser.add_argument("--fail-on-api-error", action="store_true")
    parser.add_argument("--fail-on-timeout", action="store_true")
    parser.add_argument("--fail-on-absent", action="store_true")
    args = parser.parse_args(argv)

    deadline = time.monotonic() + max(DEFAULT_API_TIMEOUT_S, float(args.wait_seconds))
    rem_timeout = lambda: deadline - time.monotonic()

    try:
        if not args.repo or not SHA40.match(args.sha):
            res = {"verified": False, "status": "invalid", "run_id": "", "attempt": "", "reason": "invalid-arguments"}
        else:
            def _fetch_jobs(rid: int, attempt: Any = None) -> list[dict[str, Any]]:
                if isinstance(attempt, bool) or not isinstance(attempt, int) or attempt < 1:
                    raise ValueError("missing-or-invalid-run-attempt")
                ep = f"/repos/{args.repo}/actions/runs/{rid}/attempts/{attempt}/jobs?per_page=100"
                return _gh_api_paginated(ep, "jobs", rem_timeout())

            res = evaluate_exact_sha_gate_with_wait(
                list_runs=lambda: _gh_api_paginated(
                    f"/repos/{args.repo}/actions/workflows/{args.workflow}/runs?head_sha={args.sha}&per_page=100",
                    "workflow_runs",
                    rem_timeout(),
                ),
                expected_sha=args.sha,
                required_jobs=args.require_job,
                fetch_jobs=_fetch_jobs,
                expected_event=args.event,
                expected_branch=args.branch,
                wait_seconds=args.wait_seconds,
                poll_interval_seconds=args.poll_interval,
            )
    except Exception as exc:
        res = {"verified": False, "status": "api_error", "run_id": "", "attempt": "", "reason": f"api-error:{type(exc).__name__}"}

    gh_out = os.environ.get("GITHUB_OUTPUT")
    if gh_out:
        with open(gh_out, "a", encoding="utf-8") as f:
            f.write(f"exact_sha_gate_passed={'true' if res['verified'] else 'false'}\n")
            f.write(f"exact_sha_gate_status={res['status']}\n")
            f.write(f"exact_sha_gate_run_id={res['run_id']}\n")
            f.write(f"exact_sha_gate_attempt={res.get('attempt', '')}\n")
            f.write(f"exact_sha_gate_reason={res['reason']}\n")
    print(json.dumps(res))

    if should_block_release(
        res,
        fail_on_failed_gate=args.fail_on_failed_gate,
        fail_on_api_error=args.fail_on_api_error,
        fail_on_timeout=args.fail_on_timeout,
        fail_on_absent=args.fail_on_absent,
    ):
        print(
            f"::error::Exact-SHA CI gate blocked release (status={res['status']}, run_id={res['run_id'] or 'none'}, reason={res['reason']}).",
            file=sys.stderr,
        )
        return 1
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
