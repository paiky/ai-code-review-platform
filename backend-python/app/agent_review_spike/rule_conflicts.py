"""Optional primary-review decisions attached to a successful grouped submission."""

from typing import Annotated, Any, Literal

from pydantic import BaseModel, ConfigDict, Field, TypeAdapter, ValidationError

from app.agent_review_spike.schema import ReviewSchemaError, finding_identity, validate_review_card


class RuleConflict(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True, str_strip_whitespace=True)

    filePath: str = Field(min_length=1, max_length=512)
    subject: str = Field(min_length=1, max_length=80)
    profileRequirement: str = Field(min_length=1, max_length=160)
    checklistRequirement: str = Field(min_length=1, max_length=160)
    reason: str = Field(min_length=1, max_length=200)
    decision: Literal["REPORT", "SKIP"]
    findingIndex: int | None = Field(default=None, ge=0, lt=50)


class GroupRuleConflict(RuleConflict):
    groupId: int = Field(ge=1)
    passNo: int = Field(ge=1, le=3)
    ruleKey: str = Field(min_length=1, max_length=64)


MAX_RUN_CONFLICTS = 24
_PASS_RECORDS = TypeAdapter(Annotated[list[RuleConflict], Field(max_length=4)])
_RUN_RECORDS = TypeAdapter(Annotated[list[GroupRuleConflict], Field(max_length=MAX_RUN_CONFLICTS)])


def conflict_schema() -> dict[str, Any]:
    return {
        "type": "array", "maxItems": 4, "items": RuleConflict.model_json_schema(),
        "description": "仅当本文件同一事项的 Profile 与清单要求冲突并改变报告或略过的判断时填写。"
                       "互补或无冲突时省略。REPORT 有对应本遍 Finding 时填写从 0 开始的 findingIndex。",
    }


def _check_link(record: RuleConflict, findings: list[dict]) -> None:
    idx = record.findingIndex
    if idx is not None and (record.decision != "REPORT" or idx >= len(findings)
                            or findings[idx]["filePath"] != record.filePath):
        raise ReviewSchemaError("ruleConflicts.findingIndex must reference a REPORT finding in the same file")


def submission_conflicts(value: Any, rule_keys: dict, originals: list, findings: list[dict], three_tier: bool) -> list:
    try:
        records = _PASS_RECORDS.validate_python(value)
    except ValidationError as exc:
        raise ReviewSchemaError("Invalid ruleConflicts fields or length") from exc
    output = []
    for record in records:
        if record.filePath not in rule_keys:
            raise ReviewSchemaError("ruleConflicts.filePath requires an injected checklist for this group")
        if record.findingIndex is not None and len(originals) != len(findings):
            if record.findingIndex >= len(originals):
                raise ReviewSchemaError("Invalid ruleConflicts.findingIndex")
            raw = {k: v for k, v in originals[record.findingIndex].items() if k not in {"anchorQuote", "candidateId"}}
            single = validate_review_card({"summary": "link", "overallLevel": "LOW", "findings": [raw]},
                                          [record.filePath], three_tier=three_tier)["findings"][0]
            record.findingIndex = next(i for i, f in enumerate(findings) if finding_identity(f) == finding_identity(single))
        _check_link(record, findings)
        output.append({**record.model_dump(exclude_none=True), "ruleKey": rule_keys[record.filePath]})
    return output


def validated_conflicts(value: Any, case: dict, coverage: list, findings: list, run_id: int) -> list[dict]:
    try:
        records = _RUN_RECORDS.validate_python(value)
    except ValidationError as exc:
        raise ValueError("Invalid grouped ruleConflicts fields or length") from exc
    groups = {g["groupId"]: set(g["paths"]) for g in coverage if g["status"] == "SUCCESS"}
    rules = case.get("ruleConflictRules") or {}
    merged = {}
    counts = {}
    for record in records:
        pass_key = (record.groupId, record.passNo)
        counts[pass_key] = counts.get(pass_key, 0) + 1
        if counts[pass_key] > 4:
            raise ValueError("ruleConflicts exceeds the limit for one pass")
        if (record.filePath not in groups.get(record.groupId, ()) or rules.get(record.filePath) != record.ruleKey
                or record.passNo > case["groupedReview"]["maxPasses"]):
            raise ValueError("ruleConflicts source does not match the dispatched group, checklist or pass")
        _check_link(record, findings)
        data = record.model_dump(exclude={"passNo"}, exclude_none=True)
        key = tuple(data.items())
        if key not in merged:
            merged[key] = {**data, "source": "PRIMARY_REVIEW_MODEL", "runId": run_id,
                           "profileCode": case["profileInput"]["code"], "passNos": []}
        if record.passNo not in merged[key]["passNos"]:
            merged[key]["passNos"].append(record.passNo)
    return list(merged.values())
