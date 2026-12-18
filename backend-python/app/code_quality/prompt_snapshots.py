"""Keep only review configuration, never the model input, Diff or tool history."""
from __future__ import annotations

import json

from sqlalchemy.orm import Session

from app.agent_review_spike.fact_check import fact_instructions
from app.agent_review_spike.grouped import apply_profile_conflicts, group_instructions
from app.agent_review_spike.prompting import agent_system_prompt
from app.agent_review_spike.rule_conflicts import frozen_profile_text
from app.code_quality.models import AgentPromptSnapshot
from app.code_quality.prompt_revisions import digest
from app.review_rules.catalog import effective_catalog
from app.review_rules.input import _render_groups, checklist_groups


def create_snapshot(db: Session, run_id: int, case: dict, profile: str, catalog_version: str | None) -> None:
    templates = case["promptTemplates"]
    data = {
        "templateId": "AGENT_SYSTEM_V6" if case.get("severityPolicy") else "AGENT_SYSTEM_V5",
        "profile": profile, "profileDigest": digest(profile), "profileCode": (case.get("profileInput") or {}).get("code"),
        "revisions": templates["revisions"], "catalogVersion": catalog_version,
        "severityVersion": (case.get("severityPolicy") or {}).get("version"),
        "groups": [],
    }
    db.add(AgentPromptSnapshot(run_id=run_id, snapshot_json=json.dumps(data, ensure_ascii=False)))


def _group_text(case: dict, paths: list, keys: dict, docs: dict) -> str | None:
    base = case.get("groupBaseInstructions") or ""
    if not keys:
        text = case["reviewInstructions"]
        if not case.get("defaultFileRule"):
            return text
        checklist = docs.get(case["defaultFileRule"]["ruleKey"] + ".md", "")
        text = group_instructions(base, checklist)
    else:
        if set(paths) != set(keys):
            return None
        if any(key + ".md" not in docs for key in keys.values()):
            return None
        checklist, _ = _render_groups(checklist_groups(keys, docs), complete=True)
        text = group_instructions(base, checklist)
    frozen = case.get("ruleConflictRules") or {}
    selected = keys or dict.fromkeys(paths, case["defaultFileRule"]["ruleKey"])
    group = {"reviewInstructions": text,
             "groupConflictRules": {p: key for p, key in selected.items() if frozen.get(p) == key}}
    apply_profile_conflicts(group, frozen_profile_text(case))
    return group["reviewInstructions"]


def record_execution(db: Session, run_id: int, attempt: int, payload: dict, summary: dict) -> None:
    case = payload["case"]
    if not case.get("promptTemplates"):
        return
    row = db.get(AgentPromptSnapshot, run_id)
    if not row:
        return
    data = json.loads(row.snapshot_json)
    data["claimAttempt"] = attempt
    grouped = bool(case.get("groupedReview"))
    try:
        docs = effective_catalog(case["promptTemplates"]).documents if grouped else {}
    except ValueError:
        data["catalogMismatch"] = True
        row.snapshot_json = json.dumps(data, ensure_ascii=False)
        return
    remaining = 3_000_000
    rule_summary = (payload.get("fileRules") or {}).get("summary", {})
    fact = fact_instructions(case)
    groups = summary.get("groupCoverage", []) if grouped else [{
        "groupId": 1, "status": "SUCCESS", "promptAudit": {"sha256": summary.get("systemDigest"), "passes": {"1": "NOT_GROUPED"}},
    }]
    for group in groups:
        if group.get("status") != "SUCCESS":
            continue
        audit = group.get("promptAudit") or {}
        item = {"groupId": group["groupId"], "verified": False}
        data["groups"].append(item)
        if not isinstance(audit, dict) or not isinstance(audit.get("keys", {}), dict):
            continue
        keys = audit.get("keys", {})
        if not all(isinstance(k, str) and isinstance(v, str) for k, v in keys.items()):
            continue
        text = _group_text(case, group["paths"], keys, docs) if grouped else case["reviewInstructions"]
        if text is None:
            continue
        system = agent_system_prompt({**case, "reviewInstructions": text}, payload["budgets"]["submitByTurn"],
                                     context_review=grouped, finding_anchors=grouped)
        if digest(system) != audit.get("sha256"):
            continue
        passes = audit.get("passes")
        if not isinstance(passes, dict):
            continue
        statuses = {}
        for n in range(1, (case.get("groupedReview") or {}).get("maxPasses", 1) + 1):
            status = passes.get(str(n))
            if status == digest(fact):
                statuses[n] = "VERIFIED"
                data["fact"] = fact
                data["factDigest"] = digest(fact)
            elif status in ("NO_NEW_FINDINGS", "MISSING_DIFF", "TIME_BUDGET", "TOKEN_BUDGET", "SKIPPED", "NOT_GROUPED"):
                statuses[n] = status
        rules = sorted(set(keys.values()))
        if not grouped:
            rules = sorted({file["ruleKey"] for file in rule_summary.get("files", []) if file.get("ruleKey")})
        elif not keys and case.get("defaultFileRule"):
            rules = [case["defaultFileRule"]["ruleKey"]]
        item.update(sha256=digest(system), passes=statuses, rules=rules,
                    truncated=bool(rule_summary.get("promptTruncated")),
                    filesTruncated=bool(rule_summary.get("filesTruncated")))
        size = len(json.dumps(system, ensure_ascii=False).encode())
        if size <= remaining:
            item.update(verified=True, system=system)
            remaining -= size
        else:
            data["limited"] = True
    row.snapshot_json = json.dumps(data, ensure_ascii=False)
