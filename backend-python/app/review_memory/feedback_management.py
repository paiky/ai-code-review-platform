"""Read-only global AI feedback summaries; writes retain their project boundary."""

from typing import get_args

from sqlalchemy import and_, func, or_, select
from sqlalchemy.orm import Session

from app.project_integration.schemas import TargetType
from app.review_feedback.models import ReviewItemFeedback as Feedback
from app.review_feedback.repository import resolve_marking_source
from app.review_memory.management import _reader
from app.review_memory.assessment import Learning, public_state, ready
from app.review_memory.feedback import feedback_query, handling_state
from app.review_memory.schemas import (
    MemoryFeedbackManagementItem,
    MemoryFeedbackManagementPage,
    MemoryFeedbackManagementQuery,
)
from app.review_record.models import ReviewTask


def list_feedbacks(db: Session, query: MemoryFeedbackManagementQuery) -> MemoryFeedbackManagementPage:
    query = MemoryFeedbackManagementQuery.model_validate(query.model_dump())
    conditions = [
        Feedback.source_type == "AI_FINDING",
        Feedback.feedback_type.in_(("FALSE_POSITIVE", "LEVEL_TOO_HIGH", "DUPLICATE", "USEFUL")),
    ]
    if query.project_id is not None:
        conditions.append(Feedback.project_id == query.project_id)
    if query.target_type is not None:
        conditions.append(ReviewTask.target_type == query.target_type)
    if query.status is not None:
        conditions.append(Feedback.status == query.status)
    if query.handling_state:
        conditions.append(handling_state() == query.handling_state)
    if query.keyword:
        conditions.append(or_(
            Feedback.risk_title.contains(query.keyword, autoescape=True),
            Feedback.reason_text.contains(query.keyword, autoescape=True),
        ))
    task_match = and_(ReviewTask.id == Feedback.task_id, ReviewTask.project_id == Feedback.project_id)
    with _reader(db) as reader:
        query_rows = feedback_query(
            Feedback.id, Feedback.project_id, Feedback.task_id, Feedback.risk_title,
            Feedback.risk_type, Feedback.reason_type, Feedback.feedback_type, Feedback.marking_source,
            Feedback.operator_name, Feedback.operator_username,
            func.substr(Feedback.reason_text, 1, 1000).label("reason_text"),
            Feedback.status, Feedback.created_at, ReviewTask.target_type,
        ).outerjoin(ReviewTask, task_match).where(*conditions)
        total = reader.scalar(query_rows.with_only_columns(func.count())) or 0
        rows = reader.execute(
            query_rows
            .order_by(Feedback.id.desc())
            .offset((query.page_no - 1) * query.page_size).limit(query.page_size)
        ).mappings().all()
        ids = [row["id"] for row in rows]
        assessments = {r.feedback_id: public_state(r) for r in reader.scalars(
            select(Learning).where(Learning.feedback_id.in_(ids))
        )} if ids and ready(reader) else {}
        items = []
        for row in rows:
            values = dict(row)
            operator = values.pop("operator_name")
            username = values.pop("operator_username")
            values["marking_source"] = resolve_marking_source(values["marking_source"], operator, username)
            if values["target_type"] not in get_args(TargetType):
                values["target_type"] = None
            items.append(MemoryFeedbackManagementItem(**values, assessment=assessments.get(row["id"])))
        return MemoryFeedbackManagementPage(
            items=items, total=total, page_no=query.page_no, page_size=query.page_size,
        )
