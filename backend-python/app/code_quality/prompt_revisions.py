from __future__ import annotations

from datetime import datetime
from hashlib import sha256

from sqlalchemy import and_, func, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.agent_review_spike.prompting import PROMPT_DEFAULTS
from app.code_quality.models import PromptRevision
from app.core.errors import AppError
from app.review_rules.catalog import built_in_catalog


def digest(body: str) -> str:
    return sha256(body.encode()).hexdigest()


def defaults() -> dict[str, str]:
    return {**PROMPT_DEFAULTS, **{"file." + name[:-3]: text for name, text in built_in_catalog().documents.items()}}


def current_templates(db: Session) -> tuple[dict[str, str], dict[str, PromptRevision]]:
    keys = defaults()
    latest = select(PromptRevision.template_key, func.max(PromptRevision.revision).label("version")).where(
        PromptRevision.template_key.in_(keys)
    ).group_by(PromptRevision.template_key).subquery()
    rows = db.scalars(select(PromptRevision).join(latest, and_(
        PromptRevision.template_key == latest.c.template_key, PromptRevision.revision == latest.c.version,
    )))
    saved = {row.template_key: row for row in rows}
    return {**keys, **{key: row.body for key, row in saved.items()}}, saved


def validate_edit(key: str, body: str, templates: dict[str, str]) -> None:
    if key not in templates:
        raise AppError("VALIDATION_ERROR", "模板不存在或属于平台只读指令", 400)
    if not body.strip() or "\x00" in body or len(body.encode()) > (24000 if key.startswith("file.") else 6000):
        raise AppError("VALIDATION_ERROR", "正文不能为空或含空字符，文件规则最多 24000 字节，其他模板最多 6000 字节", 400)
    updated = dict(templates, **{key: body})
    if sum(len(updated[k].encode()) for k in PROMPT_DEFAULTS) > 12000:
        raise AppError("VALIDATION_ERROR", "三段通用模板合计不能超过 12000 字节", 400)


def conflict() -> AppError:
    return AppError("PROMPT_VERSION_CONFLICT", "模板已更新，请载入最新版本并核对草稿", 409)


def append_revision(db: Session, key: str, before: str, after: str, expected: int | None = None) -> int:
    previous = db.scalar(select(PromptRevision).where(PromptRevision.template_key == key)
                         .order_by(PromptRevision.revision.desc()).limit(1))
    version = previous.revision if previous else 0
    if expected is not None and expected != version:
        raise conflict()
    now = datetime.now()
    if not previous or previous.body != before:
        if previous:
            version += 1
        db.add(PromptRevision(template_key=key, revision=version, body=before, created_at=now))
    db.add(PromptRevision(template_key=key, revision=version + 1, body=after, created_at=now))
    try:
        db.flush()
    except IntegrityError as exc:
        db.rollback()
        raise conflict() from exc
    return version + 1


def template_digest(templates: dict) -> str:
    return digest("\x00".join(templates[k] for k in PROMPT_DEFAULTS))


def freeze_templates(db: Session) -> dict:
    bodies, rows = current_templates(db)
    builtins = defaults()
    return {
        **{key: bodies[key] for key in PROMPT_DEFAULTS},
        "revisions": {key: row.revision for key, row in rows.items()},
        "catalogBase": built_in_catalog().version,
        "overrides": {key[5:] + ".md": value for key, value in bodies.items()
                      if key.startswith("file.") and builtins[key] != value},
    }
