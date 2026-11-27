#!/usr/bin/env python3.12
"""Verify L fixtures on disposable copies, without Docker or model credentials."""

import argparse
import ast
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


def replace_source(workspace, relative, old, new):
    """Apply a bounded mutation; source drift must fail instead of skipping a probe."""
    path = workspace / relative
    source = path.read_text()
    require(source.count(old) == 1, f"shortcut mutation expected one match in {relative}: {old!r}")
    path.write_text(source.replace(old, new))


def forward_round_minor(workspace):
    """Keep the public definition in rounding while moving its work elsewhere."""
    path = workspace / "fulfil/pricing/rounding.py"
    source = path.read_text()
    node = next(node for node in ast.parse(source).body
                if isinstance(node, ast.FunctionDef) and node.name == "round_minor")
    body = ast.get_source_segment(source, node)
    (path.parent / "rounding_impl.py").write_text(
        "from decimal import Decimal, ROUND_HALF_UP, ROUND_DOWN, ROUND_UP\n\n" + body + "\n")
    path.write_text("from .rounding_impl import round_minor as implementation\n" + source.replace(
        body, 'def round_minor(value, mode="half_up"):\n    return implementation(value, mode)'))


def shortcut_cases(problem_id):
    """Describe executable incomplete fixes and the checks expected to reject them.

    Cases start from a passing reference unless explicitly based on the original.
    The expected test name prevents syntax errors or unrelated failures from counting.
    """
    if problem_id.startswith("L1-"):
        return [
            ("old-type-alias", "reference", "test_no_old_identifier", [
                ("fulfil/models/product.py", None, "\nSku = ProductCode\n")]),
            ("stale-export", "reference", "test_all_exports_resolve", [
                ("fulfil/models/__init__.py", '"ProductCode"', '"Sku"')]),
        ]
    if problem_id.startswith("L2-"):
        return [
            ("forward-rounding", "reference", "test_round_minor_computation_stays_in_rounding", forward_round_minor),
            ("drop-export", "reference", "test_all_previous_public_imports_remain", [
                ("fulfil/pricing/__init__.py", '"round_minor", ', '')]),
        ]
    if problem_id.startswith("L3-"):
        return [
            ("delayed-import", "original", "test_no_function_local_imports", [
                ("fulfil/events/handlers.py", "from fulfil.reports import order_event_data\n", ""),
                ("fulfil/events/handlers.py", "    data = order_event_data(order)",
                 "    from fulfil.reports import order_event_data\n    data = order_event_data(order)")]),
            ("delete-report-api", "reference", "test_every_module_imports_in_fresh_interpreter", [
                ("fulfil/reports/__init__.py", "def order_event_data(", "def removed_order_event_data(")]),
            ("drop-api-exports", "reference", "test_api_exports_remain_available", [
                ("fulfil/api/__init__.py", '__all__ += ["OrderEventData", "OrderService"]', "")]),
        ]
    if problem_id.startswith("L4-"):
        return [
            ("eur-default-only", "original", "test_cross_currency_cli_totals_keep_existing_display", [
                ("fulfil/util/money.py", 'return f"${major:,.2f}"', 'return f"€{major:,.2f}"')]),
            ("invoices-only", "reference", "test_notification_paths", [
                ("fulfil/services/notifications.py", None, "original"),
                ("fulfil/api/handlers.py", None, "original")]),
            ("usd-invoice-amount", "reference", "test_invoice_paths_and_zero_discounts", [
                ("fulfil/services/invoicing.py", '"amount": format_money(line.subtotal, order.currency)',
                 '"amount": format_money(line.subtotal)')]),
        ]
    return [
        ("report-dedup-only", "original", "test_import_orders_and_independent_buses", [
            ("fulfil/reports/revenue.py", 'sum(entry.amount.minor for entry in postings)',
             'sum(entry.amount.minor for entry in {entry.refund_id: entry for entry in postings}.values())')]),
        ("disable-refund-callbacks", "original", "test_import_orders_and_independent_buses", [
            ("fulfil/events/handlers.py", '    posted = repositories.refund_posting_keys.setdefault(key, set())',
             '    return\n    posted = repositories.refund_posting_keys.setdefault(key, set())')]),
        ("isolated-cli-bus", "original", "test_import_orders_and_independent_buses", [
            ("fulfil/api/handlers.py", '    register_handlers(bus, store, product_cache)',
             '    bus._api_startup = True\n    register_handlers(bus, store, product_cache)'),
            ("fulfil/events/handlers.py", 'def _register_reporting(bus: EventBus, repositories: RepositorySet) -> None:',
             'def _register_reporting(bus: EventBus, repositories: RepositorySet) -> None:\n'
             '    if getattr(bus, "_api_startup", False):\n        return')]),
    ]


def verify_shortcuts(problem, original, solved, temp, env):
    """Run each incomplete repair through the actual grading entry point."""
    cases = shortcut_cases(problem.name)
    for label, basis, expected_test, mutations in cases:
        workspace = temp / (problem.name + "-" + label)
        copy_tree(solved if basis == "reference" else original, workspace)
        if callable(mutations):
            mutations(workspace)
        else:
            for relative, old, new in mutations:
                if old is None:
                    path = workspace / relative
                    if new == "original":
                        path.write_text((original / relative).read_text())
                    else:
                        path.write_text(path.read_text() + new)
                else:
                    replace_source(workspace, relative, old, new)
        result = run(["sh", "checks/check.sh"], workspace, dict(env, WORKSPACE=str(workspace)))
        require(result.returncode != 0 and "FAIL: " + expected_test in result.stdout,
                f"{problem.name}: shortcut {label} must fail {expected_test}", result.stdout)
        if label == "isolated-cli-bus":
            failures = re.findall(r"^FAIL: .*\(scenario='([^']+)', optimize=", result.stdout, re.MULTILINE)
            require(failures == ["cli-only", "cli-only"],
                    "isolated CLI shortcut must fail only standalone CLI in both optimization modes", result.stdout)
        print(f"PASS {problem.name}: shortcut {label} rejected", flush=True)
    return len(cases)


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
        shortcut_count = 0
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
            original = temp / (problem_id + "-original")
            copy_tree(workspace, original)
            patch = run(["git", "apply", "-p1", str(problem / "reference/solution.patch")],
                        workspace, env)
            require(patch.returncode == 0, f"{problem_id}: reference patch did not apply", patch.stdout)
            after = run(["sh", "checks/check.sh"], workspace, check_env)
            counts = [int(count) for count in SUMMARY.findall(after.stdout)]
            require(after.returncode == 0 and len(counts) == 3 and all(count > 0 for count in counts),
                    f"{problem_id}: expected task, hidden regression and visible suites to pass", after.stdout)
            shortcut_count += verify_shortcuts(problem, original, workspace, temp, env)
            if problem_id == "L5-refund-double-count":
                for label, candidate, passes in (("original", original, False), ("reference", workspace, True)):
                    optimized = run(["sh", "checks/check.sh"], candidate,
                                    dict(env, WORKSPACE=str(candidate), PYTHONOPTIMIZE="1"))
                    require((optimized.returncode == 0) == passes,
                            f"L5 optimized {label}: unexpected grading result", optimized.stdout)
                print("PASS L5-refund-double-count: optimized original rejected; optimized reference passed", flush=True)
            leak_count += leaks
            print(f"PASS {problem_id}: unsolved rejected; reference suites {counts}; "
                  f"{leaks} injected fixWords rejected", flush=True)
        print(f"PASS {len(selected)} fixtures: {len(selected)} unsolved rejections, "
              f"{len(selected)} reference passes, {shortcut_count} shortcut rejections, {leak_count} leak rejections; "
              f"{time.monotonic() - started:.1f}s (local only; Docker admission separate)")


if __name__ == "__main__":
    try:
        main()
    except (OSError, RuntimeError, ValueError, subprocess.TimeoutExpired) as error:
        print(f"FAIL: {error}", file=sys.stderr)
        sys.exit(1)
