from __future__ import annotations

import json
from typing import Literal

from fastapi import APIRouter, Depends, Response
from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.agent_review import repository as agent
from app.agent_review.models import AgentReviewRun, AgentReviewRuntime, AgentReviewSettings
from app.agent_review.runtime import CUSTOM_RUNTIME, OPENAI_CHAT_RUNNER, OPENAI_RESPONSES_RUNNER
from app.agent_review_spike.fact_check import fact_instructions
from app.agent_review_spike.grouped import apply_profile_conflicts, group_instructions
from app.agent_review_spike.prompting import agent_system_prompt, PROMPT_DEFAULTS
from app.agent_review_spike.workspace import ReviewToolError, validate_review_path
from app.code_quality.models import AgentPromptSnapshot, CodeQualityReviewProfile, CodeQualityReviewSettings, PromptRevision
from app.code_quality.prompt_revisions import (
    append_revision, current_templates, defaults, digest, freeze_templates, validate_edit,
)
from app.code_quality.repository import DEFAULT_PROFILE_DEFINITIONS, effective_profile_instructions
from app.core.database import get_db
from app.core.errors import AppError
from app.core.response import ok
from app.project_integration.models import Project, ProjectReviewBinding
from app.project_review_policy.service import build_project_review_policy_prompt_context
from app.review_rules.catalog import built_in_catalog
from app.review_rules.input import build_file_rule_input
from app.review_severity import DEFAULT_SEVERITY_RULES


def no_cache(response: Response) -> None:
    response.headers["Cache-Control"] = "private, no-store"


router = APIRouter(prefix="/prompt-templates", dependencies=[Depends(no_cache)])


class PreviewRequest(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True)

    projectId: int | None = Field(default=None, gt=0)
    profileCode: str | None = Field(default=None, max_length=64)
    paths: list[str] = Field(min_length=1, max_length=10)
    mode: Literal["AUTO", "STANDARD_AGENT", "CONTEXT", "CONTEXT_ANCHORS"] = "AUTO"
    legacy: bool = False
    draftKey: str | None = Field(default=None, max_length=90)
    draftText: str | None = Field(default=None, max_length=65535)


def runtime_mode(db: Session) -> tuple[str, AgentReviewSettings]:
    settings = db.get(AgentReviewSettings, 1) or AgentReviewSettings()
    runtime = db.get(AgentReviewRuntime, settings.selected_runtime_code) if settings.selected_runtime_code else None
    grouped = (runtime.runner_type in (OPENAI_CHAT_RUNNER, OPENAI_RESPONSES_RUNNER) if runtime
               else settings.runtime_type == CUSTOM_RUNTIME)
    return ("CONTEXT_ANCHORS" if grouped else "STANDARD_AGENT"), settings


@router.get("")
def list_templates(db: Session = Depends(get_db)) -> dict:
    projects = db.execute(select(Project.id, Project.name, ProjectReviewBinding.profile_code)
                          .outerjoin(ProjectReviewBinding, Project.id == ProjectReviewBinding.project_id)
                          .order_by(Project.name)).all()
    catalog = built_in_catalog()
    templates, saved = current_templates(db)
    return ok({
        "projects": [{"id": pid, "name": name, "profileCode": code} for pid, name, code in projects],
        "mode": runtime_mode(db)[0],
        "defaults": {key: item["instructions"] for key, item in DEFAULT_PROFILE_DEFINITIONS.items()},
        "templates": templates, "builtins": defaults(),
        "versions": {k: {"revision": saved[k].revision if k in saved else 0,
                         "updatedAt": saved[k].created_at if k in saved else None, "sha256": digest(v)}
                     for k, v in templates.items()},
        "patterns": [{"pattern": p, "key": name[:-3]} for p, _, name in catalog.patterns],
    })


@router.post("/preview")
def preview(request: PreviewRequest, db: Session = Depends(get_db)) -> dict:
    try:
        paths = list(dict.fromkeys(validate_review_path(p) for p in request.paths if len(p) <= 512))
    except ReviewToolError as exc:
        raise AppError("VALIDATION_ERROR", "请输入可审查的相对路径", 400) from exc
    if not paths or any(len(p) > 512 for p in request.paths):
        raise AppError("VALIDATION_ERROR", "相对路径长度应为 1 到 512 个字符", 400)
    code = request.profileCode
    policy = ""
    policy_truncated = False
    if request.projectId:
        if not db.get(Project, request.projectId):
            raise AppError("RESOURCE_NOT_FOUND", "项目不存在", 404)
        binding = db.get(ProjectReviewBinding, request.projectId)
        code = binding.profile_code if binding else None
        context = build_project_review_policy_prompt_context(db, request.projectId, read_only=True)
        policy = context["promptText"]
        policy_truncated = context["meta"]["truncated"]
    profile = db.scalar(select(CodeQualityReviewProfile).where(CodeQualityReviewProfile.profile_code == code)) if code else None
    if code and not profile and code not in DEFAULT_PROFILE_DEFINITIONS:
        raise AppError("RESOURCE_NOT_FOUND", "Profile 不存在", 404)
    text = effective_profile_instructions(code, (profile.review_instructions or "") if profile else "").strip()
    if request.draftKey == "profile":
        if not code or request.profileCode != code:
            raise AppError("VALIDATION_ERROR", "所选项目未绑定当前草稿的 Profile", 400)
        text = (request.draftText or "").strip()
        if len(text.encode()) > 65535:
            raise AppError("VALIDATION_ERROR", "Profile 正文不能超过 65535 字节", 400)
    mode, settings = runtime_mode(db)
    if request.mode != "AUTO":
        mode = request.mode
    context = mode != "STANDARD_AGENT"
    turn = (agent.effective_grouped_review_settings(settings).maxTurns - 3 if context
            else agent.effective_agent_budgets(settings)[0]["submitByTurn"])
    record = db.get(CodeQualityReviewSettings, 1)
    severity = None if request.legacy else {
        "version": record.severity_policy_version if record else 1,
        "rules": json.loads(record.severity_policy_json) if record and record.severity_policy_json else DEFAULT_SEVERITY_RULES,
    }
    templates = freeze_templates(db)
    if request.draftKey and request.draftKey != "profile":
        key = request.draftKey
        body = (request.draftText or "").strip()
        validate_edit(key, body, {**defaults(), **{k: templates[k] for k in PROMPT_DEFAULTS}})
        if key.startswith("file."):
            name = key[5:] + ".md"
            if body == built_in_catalog().documents[name]:
                templates["overrides"].pop(name, None)
            else:
                templates["overrides"][name] = body
        else:
            templates[key] = body
    rules = build_file_rule_input(paths, "", complete=context, templates=templates)
    if not rules:
        raise AppError("VALIDATION_ERROR", "未找到可审查路径", 400)
    base = "\n\n".join(filter(None, (text, policy)))
    case = {
        "promptTemplates": templates, "severityPolicy": severity,
        "reviewInstructions": (group_instructions(base, rules["text"]) if context
                               else "\n\n".join(filter(None, (base, rules["text"])))),
    }
    if context and text:
        case["groupConflictRules"] = rules["pathRuleKeys"]
        apply_profile_conflicts(case, text)
    system = agent_system_prompt(case, turn, context_review=context, finding_anchors=mode == "CONTEXT_ANCHORS")
    return ok({"mode": mode, "profileCode": code, "profile": text, "projectPolicy": policy,
               "projectPolicyTruncated": policy_truncated, "revisions": templates["revisions"],
               "checklist": rules["text"], "summary": rules["summary"], "severityPolicy": severity,
               "platform": system[len(case["reviewInstructions"]):].lstrip(), "system": system,
               "fact": fact_instructions(case) if context else None, "submitByTurn": turn})


class TemplateUpdate(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True)

    revision: int = Field(ge=0)
    body: str = Field(min_length=1, max_length=24000)


@router.get("/runs/{run_id}")
def run_templates(run_id: int, taskId: int, reviewKey: str, db: Session = Depends(get_db)) -> dict:
    run = db.get(AgentReviewRun, run_id)
    if not run or run.task_id != taskId or run.review_key != reviewKey:
        raise AppError("RESOURCE_NOT_FOUND", "未找到对应审查", 404)
    row = db.get(AgentPromptSnapshot, run_id)
    if not row:
        return ok(None)
    data = json.loads(row.snapshot_json)
    for item in data["groups"]:
        if digest(item.get("system", "")) != item.get("sha256"):
            item.pop("system", None)
            item["verified"] = False
    if digest(data["profile"]) != data["profileDigest"]:
        data.pop("profile")
    if "fact" in data and digest(data["fact"]) != data["factDigest"]:
        data.pop("fact")
    return ok(data)


@router.put("/{key}")
def save_template(key: str, request: TemplateUpdate, db: Session = Depends(get_db)) -> dict:
    # Serialize edits across the three keys sharing a combined byte budget.
    if key in PROMPT_DEFAULTS:
        db.scalar(select(AgentReviewSettings.id).where(AgentReviewSettings.id == 1).with_for_update())
    templates, _ = current_templates(db)
    body = request.body.strip()
    validate_edit(key, body, templates)
    revision = append_revision(db, key, templates[key], body, request.revision)
    db.commit()
    return ok({"key": key, "body": body, "revision": revision, "sha256": digest(body)})


@router.get("/{key}/history")
def history(key: str, db: Session = Depends(get_db)) -> dict:
    if key not in defaults() and key != "severity" and not key.startswith("profile."):
        raise AppError("RESOURCE_NOT_FOUND", "模板不存在", 404)
    rows = db.scalars(select(PromptRevision).where(PromptRevision.template_key == key)
                     .order_by(PromptRevision.revision.desc()))
    return ok([{"revision": r.revision, "body": r.body, "updatedAt": r.created_at if r.revision else None,
                "sha256": digest(r.body)} for r in rows])
