"""Compare this repository's copy of the API spec with the one the live API serves.

Usage: spec_drift.py OURS LIVE REPORT

Writes a Markdown report to REPORT when the two documents differ, and sets the step output
``differ`` to ``true`` or ``false`` (in $GITHUB_OUTPUT when it is set). Used by
.github/workflows/spec-drift.yml; see RELEASING.md, "When the API changes".
"""

from __future__ import annotations

import json
import os
import sys
from typing import Any

METHODS = ("get", "put", "post", "delete", "patch", "head", "options", "trace")
MAX_LISTED = 50  # per section, so the issue body stays well under GitHub's size limit


def operations(spec: dict[str, Any]) -> dict[str, Any]:
    """Every operation, keyed by "METHOD /path"."""
    found: dict[str, Any] = {}
    for path, item in (spec.get("paths") or {}).items():
        for method in METHODS:
            if isinstance(item, dict) and method in item:
                found[f"{method.upper()} {path}"] = item[method]
    return found


def compare(ours: dict[str, Any], live: dict[str, Any]) -> list[tuple[str, list[str]]]:
    """The differences, as (heading, lines) sections. Empty when the documents are equal."""
    if ours == live:
        return []
    sections: list[tuple[str, list[str]]] = []

    our_ops, live_ops = operations(ours), operations(live)
    added = sorted(set(live_ops) - set(our_ops))
    removed = sorted(set(our_ops) - set(live_ops))
    changed = sorted(k for k in set(our_ops) & set(live_ops) if our_ops[k] != live_ops[k])
    if added:
        sections.append(("Operations the live API has and this copy does not", added))
    if removed:
        sections.append(("Operations in this copy that the live API no longer has", removed))
    if changed:
        sections.append(("Operations whose definition changed", changed))

    our_schemas = (ours.get("components") or {}).get("schemas") or {}
    live_schemas = (live.get("components") or {}).get("schemas") or {}
    new = sorted(set(live_schemas) - set(our_schemas))
    gone = sorted(set(our_schemas) - set(live_schemas))
    edited = sorted(
        k for k in set(our_schemas) & set(live_schemas) if our_schemas[k] != live_schemas[k]
    )
    if new:
        sections.append(("New schemas", new))
    if gone:
        sections.append(("Schemas removed", gone))
    if edited:
        sections.append(("Schemas changed", edited))

    other = sorted(
        key
        for key in set(ours) | set(live)
        if key not in {"paths", "components"} and ours.get(key) != live.get(key)
    )
    our_rest = {k: v for k, v in (ours.get("components") or {}).items() if k != "schemas"}
    live_rest = {k: v for k, v in (live.get("components") or {}).items() if k != "schemas"}
    other += sorted(
        f"components.{key}"
        for key in set(our_rest) | set(live_rest)
        if our_rest.get(key) != live_rest.get(key)
    )
    if other:
        sections.append(("Other parts that changed", other))
    if not sections:  # equal in every part this script looks at, but not as a whole
        sections.append(("Other parts that changed", ["(see a full diff)"]))
    return sections


def report(
    ours: dict[str, Any], live: dict[str, Any], sections: list[tuple[str, list[str]]]
) -> str:
    def version(spec: dict[str, Any]) -> str:
        return str((spec.get("info") or {}).get("version", "unknown"))

    server = os.environ.get("GITHUB_SERVER_URL", "https://github.com")
    repo = os.environ.get("GITHUB_REPOSITORY", "")
    run = os.environ.get("GITHUB_RUN_ID", "")
    url = os.environ.get("SPEC_URL", "the live API")
    lines = [
        "<!-- spec-drift -->",
        f"`spec/openapi.json` no longer matches the public spec the live API serves ({url}).",
        "",
        f"- API version: this copy `{version(ours)}`, live `{version(live)}`",
    ]
    if repo and run:
        lines.append(f"- Found by [this run]({server}/{repo}/actions/runs/{run})")
    for heading, items in sections:
        lines += ["", f"### {heading}", ""]
        lines += [f"- `{item}`" for item in items[:MAX_LISTED]]
        if len(items) > MAX_LISTED:
            lines.append(f"- … and {len(items) - MAX_LISTED} more")
    lines += [
        "",
        "### What to do",
        "",
        'Follow RELEASING.md, "When the API changes": replace `spec/openapi.json` with the live',
        "document, run the tests (the contract test names any operation the library does not",
        "cover yet), and release. This issue is updated every day while the copies differ, and",
        "closed when they match again.",
        "",
    ]
    return "\n".join(lines)


def set_output(differ: bool) -> None:
    value = "true" if differ else "false"
    path = os.environ.get("GITHUB_OUTPUT")
    if path:
        with open(path, "a", encoding="utf-8") as out:
            out.write(f"differ={value}\n")
    print(f"differ={value}")


def main(argv: list[str]) -> int:
    if len(argv) != 4:
        print(__doc__, file=sys.stderr)
        return 2
    with open(argv[1], encoding="utf-8") as f:
        ours = json.load(f)
    with open(argv[2], encoding="utf-8") as f:
        live = json.load(f)
    if not isinstance(live, dict) or "paths" not in live:
        print("The live document is not an OpenAPI spec.", file=sys.stderr)
        return 1
    sections = compare(ours, live)
    if sections:
        with open(argv[3], "w", encoding="utf-8", newline="\n") as f:
            f.write(report(ours, live, sections))
    set_output(bool(sections))
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv))
