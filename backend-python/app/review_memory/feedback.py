"""Project-scoped human confirmation; callers own the transaction."""

import hashlib
import json
from datetime import datetime

from sqlalchemy import case, func, inspect, select
from sqlalchemy.orm import Session, undefer

from app.core.errors import AppError
from app.core.json_utils import read_json, read_json_array, utc_now
from app.review_feedback.models import FeedbackLearning, ReviewItemFeedback
from app.review_feedback.repository import resolve_marking_source
from app.review_feedback.service import _ai_targets
from app.review_memory.models import ReviewMemorySource, ReviewMemoryWriteback
from app.review_memory.schemas import (
    FeedbackRecording,
    format_case_content,
    MemoryCaseConfirmation,
    MemoryEntryDraft,
    MemoryFeedbackDetail,
    MemoryFeedbackPage,
    MemoryFeedbackQuery,
    MemoryFeedbackSummary,
    MemoryKind,
    MemoryWritebackSummary,
)
from app.review_memory.service import (
    assert_version,
    require_project,
    validate_entry_for_publication,
)
from app.review_record.models import ReviewTask


IN_FLIGHT = ("PENDING", "RUNNING", "RETRY_WAIT")


def canonical(value) -> str:
    return json.dumps(value, ensure_ascii=False, sort_keys=True, separators=(",", ":"), default=str)


def feedback_digest(record: ReviewItemFeedback) -> str:
    fields = (
        "id",
        "project_id",
        "task_id",
        "source_type",
        "item_fingerprint",
        "review_key",
        "finding_index",
        "risk_type",
        "risk_title",
        "original_risk_level",
        "feedback_type",
        "reason_type",
        "reason_text",
        "missing_context_types_json",
        "item_snapshot_json",
        "status",
        "admin_comment",
        "suggest_as_project_rule",
        "updated_at",
    )
    # Preserve existing source and job digests until the first handling decision.
    if record.handling_version:
        fields += ("record_only", "handling_version")
    return hashlib.sha256(
        canonical({key: getattr(record, key) for key in fields}).encode()
    ).hexdigest()


def valid_case_feedback(
    source: ReviewMemorySource, project_id: int, feedback: ReviewItemFeedback | None
) -> bool:
    return (
        feedback is not None
        and feedback.project_id == source.project_id
        and project_id == source.project_id
        and source.visibility == "PROJECT"
        and feedback.source_type == "AI_FINDING"
        and feedback.feedback_type == "FALSE_POSITIVE"
        and not feedback.record_only
        and feedback.status == "VALID"
        and source.feedback_digest == feedback_digest(feedback)
    )


def lock_feedback(db: Session, project_id: int, feedback_id: int) -> ReviewItemFeedback:
    record = db.scalar(
        select(ReviewItemFeedback)
        .where(
            ReviewItemFeedback.id == feedback_id,
            ReviewItemFeedback.project_id == project_id,
            ReviewItemFeedback.source_type == "AI_FINDING",
        )
        .with_for_update()
        .execution_options(populate_existing=True)
    )
    if record is None:
        raise AppError("RESOURCE_NOT_FOUND", "AI feedback not found in project", 404)
    return record


def source_for_feedback(db: Session, feedback_id: int, *, lock: bool = False):
    query = select(ReviewMemorySource).where(ReviewMemorySource.source_feedback_id == feedback_id)
    if lock:
        query = query.with_for_update().execution_options(populate_existing=True)
    return db.scalar(query)


def feedback_learning(db, feedback_id):
    if inspect(db.connection()).has_table(FeedbackLearning.__tablename__):
        return db.get(FeedbackLearning, feedback_id)
    return None


def finding_available(db: Session, feedback: ReviewItemFeedback, *, learning=None) -> bool:
    if learning is None:
        learning = feedback_learning(db, feedback.id)
    task = db.get(ReviewTask, feedback.task_id)
    if task is None or task.project_id != feedback.project_id:
        return False
    target = _ai_targets(db, task).get(feedback.item_fingerprint)
    return bool(
        target
        and (not learning or not learning.execution_id or (
            target.get("executionId") == learning.execution_id and target.get("headSha") == learning.head_sha
            and (not task.after_sha or task.after_sha == learning.head_sha)
            and (not learning.base_sha or (target.get("baseSha") == learning.base_sha
                                           and (not task.before_sha or task.before_sha == learning.base_sha)))
        ))
        and target.get("reviewKey") == feedback.review_key
        and target.get("findingIndex") == feedback.finding_index
        and canonical(target.get("snapshot"))
        == canonical(read_json(feedback.item_snapshot_json, {}))
    )


def case_entry(request: MemoryCaseConfirmation) -> MemoryEntryDraft:
    entry = MemoryEntryDraft(
        heading=request.title,
        content=format_case_content(request.applicability, request.misjudgment_cause, request.correct_approach,
                                    request.required_evidence, request.exceptions),
        target_type=request.target_type,
        issue_type=request.issue_type,
        path_globs=request.path_globs,
        keywords=request.keywords,
    )
    validate_entry_for_publication(MemoryKind.PITFALL, entry)
    return entry


def writeback_summary(job: ReviewMemoryWriteback) -> MemoryWritebackSummary:
    return MemoryWritebackSummary(
        id=job.id,
        feedback_id=job.feedback_id,
        source_id=job.source_id,
        state=job.state,
        attempts=job.attempts,
        last_error_code=job.last_error_code,
    )


def handling_state():
    feedback, source, job = ReviewItemFeedback, ReviewMemorySource, ReviewMemoryWriteback
    return case(
        (feedback.status == "IGNORED", "WITHDRAWN"),
        (feedback.status == "CONVERTED", "CONVERTED"),
        (feedback.feedback_type != "FALSE_POSITIVE", "RECORDED"),
        (job.state.in_(IN_FLIGHT), "WRITING"),
        (source.state == "PUBLISHED", "PUBLISHED"),
        (source.state == "DISABLED", "DISABLED"),
        (source.state == "DELETED", "DELETED"),
        (feedback.record_only.is_(True), "RECORD_ONLY"),
        (feedback.status == "INSUFFICIENT", "INSUFFICIENT"),
        else_="PENDING",
    )


def feedback_query(*columns):
    feedback, source, job = ReviewItemFeedback, ReviewMemorySource, ReviewMemoryWriteback
    latest = (select(func.max(job.id)).where(job.feedback_id == feedback.id)
              .correlate(feedback).scalar_subquery())
    return (select(*columns, handling_state().label("handling_state"),
                   source.id.label("memory_source_id"), source.version.label("source_version"),
                   source.state.label("source_state"), job.id.label("writeback_id"), job.state.label("writeback_state"))
            .select_from(feedback).outerjoin(source, source.source_feedback_id == feedback.id)
            .outerjoin(job, (job.feedback_id == feedback.id) & (job.id == latest)))


def _summary(db: Session, record: ReviewItemFeedback, learning: FeedbackLearning | None) -> MemoryFeedbackSummary:
    from app.review_memory.assessment import public_state
    states = db.execute(feedback_query().where(ReviewItemFeedback.id == record.id)).mappings().one()
    return MemoryFeedbackSummary(
        **states,
        marking_source=resolve_marking_source(record.marking_source, record.operator_name, record.operator_username),
        assessment=public_state(learning),
        id=record.id,
        project_id=record.project_id,
        task_id=record.task_id,
        review_key=record.review_key,
        item_fingerprint=record.item_fingerprint,
        risk_title=record.risk_title,
        risk_type=record.risk_type,
        feedback_type=record.feedback_type,
        reason_type=record.reason_type,
        reason_text=record.reason_text,
        status=record.status,
        feedback_digest=feedback_digest(record),
    )


def list_feedbacks(db: Session, project_id: int, query: MemoryFeedbackQuery) -> MemoryFeedbackPage:
    require_project(db, project_id)
    conditions = [
        ReviewItemFeedback.project_id == project_id,
        ReviewItemFeedback.source_type == "AI_FINDING",
    ]
    if query.feedback_type:
        conditions.append(ReviewItemFeedback.feedback_type == query.feedback_type)
    if query.status:
        conditions.append(ReviewItemFeedback.status == query.status)
    total = db.scalar(select(func.count()).select_from(ReviewItemFeedback).where(*conditions)) or 0
    records = db.scalars(
        select(ReviewItemFeedback)
        .where(*conditions)
        .order_by(ReviewItemFeedback.id.desc())
        .offset((query.page_no - 1) * query.page_size)
        .limit(query.page_size)
    )
    return MemoryFeedbackPage(
        items=[_summary(db, row, feedback_learning(db, row.id)) for row in records],
        total=total,
        page_no=query.page_no,
        page_size=query.page_size,
    )


def get_feedback_detail(db: Session, project_id: int, feedback_id: int) -> MemoryFeedbackDetail:
    record = db.scalar(
        select(ReviewItemFeedback).where(
            ReviewItemFeedback.id == feedback_id,
            ReviewItemFeedback.project_id == project_id,
            ReviewItemFeedback.source_type == "AI_FINDING",
        )
    )
    if record is None:
        raise AppError("RESOURCE_NOT_FOUND", "AI feedback not found in project", 404)
    learning = feedback_learning(db, record.id)
    return MemoryFeedbackDetail(
        head_sha=learning.head_sha if learning else None,
        execution_id=learning.execution_id if learning else None,
        **_summary(db, record, learning).model_dump(),
        item_snapshot=read_json(record.item_snapshot_json, {}),
        missing_context_types=read_json_array(record.missing_context_types_json),
        task_url=f"/tasks/{record.task_id}",
        finding_available=finding_available(db, record, learning=learning),
    )


def set_record_only(db: Session, project_id: int, feedback_id: int, request: FeedbackRecording):
    feedback = lock_feedback(db, project_id, feedback_id)
    if feedback_digest(feedback) != request.expected_feedback_digest:
        raise AppError("MEMORY_FEEDBACK_CHANGED", "反馈已变化，请刷新后重试", 409)
    if (feedback.feedback_type != "FALSE_POSITIVE" or feedback.status not in ("PENDING", "VALID")
            or source_for_feedback(db, feedback_id, lock=True) is not None
            or db.scalar(select(ReviewMemoryWriteback.id).where(
                ReviewMemoryWriteback.feedback_id == feedback_id, ReviewMemoryWriteback.state.in_(IN_FLIGHT)
            ).limit(1).with_for_update()) is not None
            or not finding_available(db, feedback)):
        raise AppError("MEMORY_FEEDBACK_NOT_CONFIRMABLE", "当前反馈不能仅记录或重新处理，请核对原任务和案例状态", 409)
    if feedback.record_only != request.record_only:
        feedback.record_only = request.record_only
        feedback.handling_version += 1
        learning = db.get(FeedbackLearning, feedback_id, with_for_update=True)
        if learning and learning.state in ("QUEUED", "RUNNING", "SCHEDULED"):
            from app.review_memory.assessment import record_event

            learning.state = "IDLE"
            learning.available_at = None
            meta = read_json(learning.assessment_json, {})
            record_event(learning, {"events": meta.get("events", [])}, "CANCELLED")
        db.flush()
        # MySQL updates updated_at automatically. Return the digest of the stored value.
        db.refresh(feedback)
    return get_feedback_detail(db, project_id, feedback_id)


def finish_job(job: ReviewMemoryWriteback, state: str, code: str | None, now: datetime) -> None:
    job.state = state
    job.last_error_code = code
    job.updated_at = now
    job.finished_at = now
    job.lease_owner = None
    job.lease_until = None


def invalidate_feedback_memory(db: Session, feedback_id: int) -> None:
    """Called with the feedback row locked, in the original feedback write transaction."""
    # Legacy feedback remains usable before the additive memory migrations are installed.
    inspector = inspect(db.connection())
    if not all(
        inspector.has_table(name) for name in ("review_memory_sources", "review_memory_writebacks")
    ):
        return
    source = source_for_feedback(db, feedback_id, lock=True)
    now = utc_now()
    if source is not None and source.state != "DELETED":
        source.state = "DISABLED"
        source.version += 1
        source.updated_at = now
    jobs = db.scalars(
        select(ReviewMemoryWriteback)
        .where(
            ReviewMemoryWriteback.feedback_id == feedback_id,
            ReviewMemoryWriteback.state.in_(IN_FLIGHT),
        )
        .order_by(ReviewMemoryWriteback.id)
        .with_for_update()
        .execution_options(populate_existing=True)
    )
    for job in jobs:
        finish_job(job, "CANCELLED_STALE_SOURCE", "MEMORY_FEEDBACK_CHANGED", now)
    db.flush()


def confirm_feedback(
    db: Session, project_id: int, feedback_id: int, request: MemoryCaseConfirmation
) -> MemoryWritebackSummary:
    request = MemoryCaseConfirmation.model_validate(request.model_dump())
    if request.target_type is not None:
        raise AppError("MEMORY_TARGET_RETIRED", "反馈案例请使用项目与路径范围", 409)
    case_entry(request)
    feedback = lock_feedback(db, project_id, feedback_id)
    if feedback.record_only:
        raise AppError("MEMORY_FEEDBACK_NOT_CONFIRMABLE", "仅记录的误报需要先重新处理", 409)
    source = source_for_feedback(db, feedback_id, lock=True)
    payload = request.model_dump(mode="json", exclude={"expected_feedback_digest", "retry_writeback_id"})
    serialized = canonical(payload)
    retry = f":retry:{request.retry_writeback_id}" if request.retry_writeback_id else ""
    key = hashlib.sha256(
        f"{feedback_id}:{request.expected_feedback_digest}:{serialized}{retry}".encode()
    ).hexdigest()
    jobs = list(
        db.scalars(
            select(ReviewMemoryWriteback)
            .where(ReviewMemoryWriteback.feedback_id == feedback_id)
            .options(undefer(ReviewMemoryWriteback.confirmation_json))
            .order_by(ReviewMemoryWriteback.id.desc())
            .with_for_update()
            .execution_options(populate_existing=True)
        )
    )
    current_digest = feedback_digest(feedback)
    for job in jobs:
        if job.idempotency_key == key:
            if job.state in ("FAILED", "CANCELLED_STALE_SOURCE"):
                return writeback_summary(job)
            source_valid = (
                source is None
                if job.state != "SUCCEEDED"
                else bool(
                    source
                    and source.state == "PUBLISHED"
                    and source.deleted_at is None
                    and source.version == (job.expected_source_version or 0) + 1
                )
            )
            if job.state in IN_FLIGHT and source:
                source_valid = (
                    source.version == job.expected_source_version and source.state != "DELETED"
                )
            if job.feedback_digest != current_digest or not source_valid:
                raise AppError("MEMORY_VERSION_CONFLICT", "Confirmation is no longer current", 409)
            return writeback_summary(job)
    if request.retry_writeback_id and (
        not jobs or jobs[0].id != request.retry_writeback_id or jobs[0].state != "FAILED"
    ):
        raise AppError("MEMORY_VERSION_CONFLICT", "回写状态已变化，请刷新后再试", 409)
    if request.expected_feedback_digest != current_digest:
        raise AppError("MEMORY_FEEDBACK_CHANGED", "Feedback changed; reload before confirming", 409)
    if feedback.feedback_type != "FALSE_POSITIVE" or feedback.status not in ("PENDING", "VALID"):
        raise AppError(
            "MEMORY_FEEDBACK_NOT_CONFIRMABLE",
            "Only pending/valid false positives can be confirmed",
            409,
        )
    if not finding_available(db, feedback):
        raise AppError(
            "MEMORY_FINDING_UNAVAILABLE", "Saved AI finding no longer matches feedback", 409
        )
    business_payload = {k: v for k, v in payload.items() if k != "expected_source_version"}
    for job in jobs:
        old = json.loads(job.confirmation_json)
        same_business_payload = {
            k: v for k, v in old.items() if k != "expected_source_version"
        } == business_payload
        if (
            job.feedback_digest == current_digest
            and same_business_payload
            and job.expected_source_version == request.expected_source_version
            and not request.retry_writeback_id
            and job.state in ("FAILED", "CANCELLED_STALE_SOURCE")
        ):
            return writeback_summary(job)
        source_valid = (
            source is None
            and job.expected_source_version is None
            and job.state in IN_FLIGHT
            or source is not None
            and source.deleted_at is None
            and source.version == (job.expected_source_version or 0) + (job.state == "SUCCEEDED")
            and (source.state == "PUBLISHED" or job.state in IN_FLIGHT)
        )
        if (
            job.feedback_digest == current_digest
            and same_business_payload
            and (job.state in IN_FLIGHT or job.state == "SUCCEEDED")
            and source_valid
        ):
            return writeback_summary(job)
    if source:
        if source.deleted_at or source.state == "DELETED":
            raise AppError("MEMORY_STATE_CONFLICT", "Deleted cases cannot be restored", 409)
        assert_version(source.version, request.expected_source_version)
    elif request.expected_source_version is not None:
        raise AppError("MEMORY_VERSION_CONFLICT", "Case does not exist", 409)
    if feedback.status == "PENDING":
        feedback.status = "VALID"
        feedback.updated_at = datetime.now()
        db.flush()
        # DATETIME precision differs from memory timestamps; hash the value actually persisted.
        db.refresh(feedback)
    now = utc_now()
    for job in jobs:
        if job.state in IN_FLIGHT:
            finish_job(job, "CANCELLED_STALE_SOURCE", "MEMORY_CONFIRMATION_SUPERSEDED", now)
    job = ReviewMemoryWriteback(
        feedback_id=feedback_id,
        idempotency_key=key,
        feedback_digest=feedback_digest(feedback),
        confirmation_json=serialized,
        expected_source_version=request.expected_source_version,
        state="PENDING",
        attempts=0,
        next_attempt_at=now,
        confirmed_by=request.operator_name,
        created_at=now,
        updated_at=now,
    )
    db.add(job)
    db.flush()
    return writeback_summary(job)
