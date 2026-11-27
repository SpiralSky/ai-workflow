#!/usr/bin/env python3.12
"""Verify L fixtures on disposable copies, without Docker or model credentials."""

import argparse
import os
from pathlib import Path
import re
import shutil
import subprocess
import sys
import tempfile
import time


ROOT = Path(__file__).resolve().parents[1]
PROBLEMS = ROOT / "experiments/problems"
IDS = (
    "L1-rename-sku", "L2-split-pricing", "L3-import-cycle",
    "L4-currency-param", "L5-refund-double-count",
)
SUMMARY = re.compile(r"^Ran (\d+) tests? in .+$", re.MULTILINE)


def run(command, cwd, env):
    """Capture failures for diagnosis and bound each local command's runtime."""
    return subprocess.run(command, cwd=cwd, env=env, text=True,
                          stdout=subprocess.PIPE, stderr=subprocess.STDOUT, timeout=120)


def require(condition, message, output=""):
    """Stop on a failed invariant, preserving the command output."""
    if not condition:
        raise RuntimeError(f"{message}\n{output}".rstrip())


def fix_words(problem):
    """Read the same inline fixWords front matter used by Docker self-checks."""
    notes = (problem / "reference/notes.md").read_text()
    front = re.match(r"^---\n([\s\S]*?)\n---", notes)
    match = re.search(r"fixWords:\s*\[([^\]]*)\]", front[1]) if front else None
    words = [word.strip().strip("\"'") for word in match[1].split(",")] if match else []
    require(bool(words) and all(words), f"{problem.name}: missing/empty fixWords")
    return words


def reject_leaks(prompt, words):
    """Reject declared solution hints at word boundaries, ignoring case."""
    for word in words:
        if re.search(r"\b" + re.escape(word) + r"\b", prompt, re.IGNORECASE):
            raise ValueError(f'fixWord "{word}" found in task.md')


def verify_leaks(problem):
    """Check the real prompt and prove each declared hint is rejected if leaked."""
    words = fix_words(problem)
    prompt = (problem / "task.md").read_text()
    reject_leaks(prompt, words)
    for word in words:
        try:
            reject_leaks(prompt + "\n" + word.upper() + "\n", words)
        except ValueError:
            continue
        raise RuntimeError(f"{problem.name}: injected fixWord {word!r} was accepted")
    return len(words)


def copy_tree(source, destination):
    """Keep bytecode and repository metadata out of disposable fixture copies."""
    shutil.copytree(source, destination, ignore=shutil.ignore_patterns("__pycache__", ".git", "*.pyc"))


def main():
    """Verify the clean base once, then fail-before/pass-after for selected fixtures."""
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("ids", nargs="*", help="full problem IDs, separated by spaces or commas; default: all L1–L5")
    args = parser.parse_args()
    selected = list(dict.fromkeys(part for value in args.ids for part in value.split(","))) or list(IDS)
    unknown = [value for value in selected if value not in IDS]
    if unknown:
        parser.error("unknown problem ID(s): " + ", ".join(unknown))
    require(sys.version_info[:2] == (3, 12), "Python 3.12 required; run with python3.12")
    started = time.monotonic()
    with tempfile.TemporaryDirectory(prefix="aiw-fixtures-") as temp:
        temp = Path(temp)
        bin_dir = temp / "bin"
        bin_dir.mkdir()
        # check.sh uses both names. Pin both to this verified interpreter.
        for name in ("python3", "python3.12"):
            (bin_dir / name).symlink_to(sys.executable)
        env = {key: value for key, value in os.environ.items()
               if key not in ("PYTHONPATH", "PYTHONHOME", "WORKSPACE")}
        env.update(PATH=str(bin_dir) + os.pathsep + os.defpath + os.pathsep + env.get("PATH", ""),
                   PYTHONDONTWRITEBYTECODE="1", PYTHONNOUSERSITE="1")
        base = temp / "base"
        copy_tree(PROBLEMS / "_codebases/fulfil", base)
        result = run(["python3", "-m", "unittest", "discover", "-s", "tests"], base, env)
        counts = [int(count) for count in SUMMARY.findall(result.stdout)]
        require(result.returncode == 0 and counts == [65],
                "fulfil clean base: expected exactly 65 passing tests", result.stdout)
        print("PASS fulfil clean base: 65 tests", flush=True)
        leak_count = 0
        for problem_id in selected:
            problem = PROBLEMS / problem_id
            leaks = verify_leaks(problem)
            workspace = temp / problem_id
            copy_tree(problem / "workspace", workspace)
            copy_tree(problem / "checks", workspace / "checks")
            check_env = dict(env, WORKSPACE=str(workspace))
            before = run(["sh", "checks/check.sh"], workspace, check_env)
            require(before.returncode != 0 and SUMMARY.search(before.stdout) is not None
                    and re.search(r"^FAILED \((?:failures|errors)=\d", before.stdout, re.MULTILINE),
                    f"{problem_id}: expected an unsolved unittest failure", before.stdout)
            patch = run(["git", "apply", "-p1", str(problem / "reference/solution.patch")],
                        workspace, env)
            require(patch.returncode == 0, f"{problem_id}: reference patch did not apply", patch.stdout)
            after = run(["sh", "checks/check.sh"], workspace, check_env)
            counts = [int(count) for count in SUMMARY.findall(after.stdout)]
            require(after.returncode == 0 and len(counts) == 3 and all(count > 0 for count in counts),
                    f"{problem_id}: expected task, hidden regression and visible suites to pass", after.stdout)
            leak_count += leaks
            print(f"PASS {problem_id}: unsolved rejected; reference suites {counts}; "
                  f"{leaks} injected fixWords rejected", flush=True)
        print(f"PASS {len(selected)} fixtures: {len(selected)} unsolved rejections, "
              f"{len(selected)} reference passes, {leak_count} leak rejections; "
              f"{time.monotonic() - started:.1f}s (local only; Docker admission separate)")


if __name__ == "__main__":
    try:
        main()
    except (OSError, RuntimeError, ValueError, subprocess.TimeoutExpired) as error:
        print(f"FAIL: {error}", file=sys.stderr)
        sys.exit(1)
