"""Execution runner for the compiled refund workflow graph."""

import logging
from typing import Any
from langgraph.checkpoint.base import BaseCheckpointSaver

from app.core.config import get_settings
from app.graph.checkpoint import get_checkpointer
from app.graph.nodes import _lookup_order_data, set_current_repository
from app.graph.state import RefundWorkflowState
from app.graph.workflow import build_refund_graph

logger = logging.getLogger(__name__)


def _attach_langfuse_callback(
    config: dict[str, Any],
    settings: Any,
    refund_id: str,
    order_id: str,
    customer_id: str | None = None,
) -> None:
    """Attach Langfuse CallbackHandler to config if Langfuse is configured."""
    if not settings.is_langfuse_configured:
        return

    try:
        try:
            import sys
            import types
            import langchain_core.agents
            import langchain_core.callbacks.base
            import langchain_core.documents

            if "langchain.callbacks.base" not in sys.modules:
                import langchain
                if not hasattr(langchain, "callbacks") or not hasattr(langchain.callbacks, "base"):
                    langchain.callbacks = types.ModuleType("langchain.callbacks")
                    langchain.callbacks.base = types.ModuleType("langchain.callbacks.base")
                    langchain.callbacks.base.BaseCallbackHandler = langchain_core.callbacks.base.BaseCallbackHandler
                    sys.modules["langchain.callbacks"] = langchain.callbacks
                    sys.modules["langchain.callbacks.base"] = langchain.callbacks.base

                if not hasattr(langchain, "schema") or not hasattr(langchain.schema, "agent"):
                    langchain.schema = types.ModuleType("langchain.schema")
                    langchain.schema.agent = types.ModuleType("langchain.schema.agent")
                    langchain.schema.agent.AgentAction = langchain_core.agents.AgentAction
                    langchain.schema.agent.AgentFinish = langchain_core.agents.AgentFinish
                    langchain.schema.document = types.ModuleType("langchain.schema.document")
                    langchain.schema.document.Document = langchain_core.documents.Document
                    sys.modules["langchain.schema"] = langchain.schema
                    sys.modules["langchain.schema.agent"] = langchain.schema.agent
                    sys.modules["langchain.schema.document"] = langchain.schema.document

            from langfuse.callback import CallbackHandler
        except Exception as err:
            logger.warning("Could not load CallbackHandler directly: %s", err)
            from langfuse.langchain import CallbackHandler

        handler = CallbackHandler(
            public_key=settings.langfuse_public_key,
            secret_key=settings.langfuse_secret_key,
            host=settings.langfuse_host,
            session_id=refund_id,
            user_id=customer_id or f"customer-{refund_id}",
            tags=["refund-request-processor", "multi-agent"],
            metadata={"refund_id": refund_id, "order_id": order_id},
        )
        existing_callbacks = list(config.get("callbacks") or [])
        existing_callbacks.append(handler)
        config["callbacks"] = existing_callbacks
    except Exception as e:
        logger.warning("Failed to initialize Langfuse callback handler: %s", e)


async def run_refund_workflow(
    refund_id: str,
    order_id: str,
    customer_request_text: str,
    thread_id: str | None = None,
    checkpointer: BaseCheckpointSaver | None = None,
    repository: Any = None,
    use_dynamodb: bool | None = None,
    callbacks: list[Any] | None = None,
    evidence: list[dict[str, Any] | Any] | None = None,
    customer_id: str | None = None,
) -> dict[str, Any]:
    """Execute the multi-agent refund evaluation workflow asynchronously.

    Args:
        refund_id: Unique refund request identifier.
        order_id: Associated order identifier.
        customer_request_text: Customer explanation text.
        thread_id: Optional thread ID for checkpointer tracking. Defaults to refund_id.
        checkpointer: Optional BaseCheckpointSaver. If provided, used directly.
        repository: Optional repository instance for database operations.
        use_dynamodb: Optional bool indicating whether to enable DynamoDB checkpointing.
            Defaults to True in non-test environments if checkpointer is None.
        callbacks: Optional list of callback handlers for tracing.
        evidence: Optional list of attached evidence metadata items or dicts.
        customer_id: Optional customer identifier for telemetry and session tracking.

    Returns:
        Final state dictionary containing decision, reasoning, and status.
    """
    settings = get_settings()
    if checkpointer is not None:
        effective_checkpointer = checkpointer
    else:
        if use_dynamodb is None:
            use_dynamodb = settings.app_env != "test"
        effective_checkpointer = get_checkpointer(
            use_dynamodb=use_dynamodb, settings=settings
        )

    graph = build_refund_graph(checkpointer=effective_checkpointer)

    initial_evidence: list[dict[str, Any]] = []
    if evidence:
        for item in evidence:
            if hasattr(item, "model_dump"):
                initial_evidence.append(item.model_dump())
            elif isinstance(item, dict):
                initial_evidence.append(item)
            else:
                initial_evidence.append(dict(item))

    initial_state: dict[str, Any] = {
        "refund_id": refund_id,
        "order_id": order_id,
        "customer_request_text": customer_request_text,
        "status": "pending",
        "evidence": initial_evidence,
    }
    if repository is not None:
        set_current_repository(repository)

    config: dict[str, Any] = {
        "configurable": {"thread_id": thread_id or refund_id},
        "metadata": {"refund_id": refund_id, "order_id": order_id},
        "tags": ["refund-workflow"],
    }
    if callbacks is not None:
        config["callbacks"] = list(callbacks)

    _attach_langfuse_callback(
        config=config,
        settings=settings,
        refund_id=refund_id,
        order_id=order_id,
        customer_id=customer_id,
    )

    final_state = await graph.ainvoke(initial_state, config=config)

    try:
        from app.services.broadcaster import broadcaster

        await broadcaster.publish(
            "refund_update",
            {
                "refund_id": refund_id,
                "order_id": final_state.get("order_id") or order_id,
                "status": final_state.get("status", "completed"),
                "decision": final_state.get("decision", "escalate"),
                "reasoning": final_state.get("reasoning", ""),
                "confidence_score": float(final_state.get("confidence_score", 0.0)),
            },
        )
    except Exception:
        pass

    return final_state


async def resume_refund_workflow(
    refund_id: str,
    response_text: str | None = None,
    thread_id: str | None = None,
    checkpointer: BaseCheckpointSaver | None = None,
    repository: Any = None,
    use_dynamodb: bool | None = None,
    callbacks: list[Any] | None = None,
    customer_id: str | None = None,
    *,
    evidence: list[dict[str, Any] | Any] | None = None,
    order_id: str | None = None,
    clarification_response: str | None = None,
    **kwargs: Any,
) -> dict[str, Any]:
    """Resume the multi-agent refund evaluation workflow upon customer clarification.

    Args:
        refund_id: Unique refund request identifier.
        response_text: Customer clarification response text.
        thread_id: Optional thread ID for checkpointer tracking. Defaults to refund_id.
        checkpointer: Optional BaseCheckpointSaver. If provided, used directly.
        repository: Optional repository instance for database operations.
        use_dynamodb: Optional bool indicating whether to enable DynamoDB checkpointing.
            Defaults to True in non-test environments if checkpointer is None.
        callbacks: Optional list of callback handlers for tracing.
        customer_id: Optional customer identifier for telemetry and session tracking.
        evidence: Optional list of additional evidence items to attach.
        order_id: Optional order ID override.
        clarification_response: Optional alias for response_text.

    Returns:
        Final state dictionary containing decision, reasoning, and status.
    """
    effective_customer_id = customer_id or kwargs.get("customer_id")
    if repository is not None:
        set_current_repository(repository)

    effective_response_text = (
        response_text
        if response_text is not None
        else (clarification_response or "")
    )

    settings = get_settings()
    if checkpointer is not None:
        effective_checkpointer = checkpointer
    else:
        if use_dynamodb is None:
            use_dynamodb = settings.app_env != "test"
        effective_checkpointer = get_checkpointer(
            use_dynamodb=use_dynamodb, settings=settings
        )

    graph = build_refund_graph(checkpointer=effective_checkpointer)
    target_thread_id = thread_id or refund_id
    config: dict[str, Any] = {"configurable": {"thread_id": target_thread_id}}

    snapshot = await graph.aget_state(config)
    existing_state = dict(snapshot.values) if snapshot and snapshot.values else {}

    if not existing_state and repository is not None:
        record = repository.get_refund_request(refund_id)
        if record is not None:
            order_data = _lookup_order_data(record.order_id)
            existing_state = {
                "refund_id": record.refund_id,
                "order_id": record.order_id,
                "customer_request_text": record.customer_request_text,
                "order": order_data,
                "missing_order_data": order_data is None,
                "clarification_count": record.clarification_count or 1,
                "evidence": [
                    e.model_dump() if hasattr(e, "model_dump") else e
                    for e in (record.evidence or [])
                ],
            }

    if not existing_state:
        existing_state = {
            "refund_id": refund_id,
            "customer_request_text": "",
            "clarification_count": 1,
        }

    merged_evidence = list(existing_state.get("evidence") or [])
    if repository is not None:
        rec = repository.get_refund_request(refund_id)
        if rec and rec.evidence:
            for ev in rec.evidence:
                dumped = ev.model_dump() if hasattr(ev, "model_dump") else ev
                if dumped not in merged_evidence:
                    merged_evidence.append(dumped)
    if evidence:
        for ev in evidence:
            dumped = ev.model_dump() if hasattr(ev, "model_dump") else ev
            if dumped not in merged_evidence:
                merged_evidence.append(dumped)

    effective_order_id = order_id or existing_state.get("order_id", "")
    config["metadata"] = {"refund_id": refund_id, "order_id": effective_order_id}
    config["tags"] = ["refund-workflow"]
    if callbacks is not None:
        config["callbacks"] = list(callbacks)

    _attach_langfuse_callback(
        config=config,
        settings=settings,
        refund_id=refund_id,
        order_id=effective_order_id,
        customer_id=effective_customer_id,
    )

    original_text = existing_state.get("customer_request_text", "")
    combined_text = (
        f"{original_text}\n[Clarification]: {effective_response_text}"
        if original_text
        else f"[Clarification]: {effective_response_text}"
    )

    state_update: dict[str, Any] = {
        **existing_state,
        "customer_request_text": combined_text,
        "clarification_response": effective_response_text,
        "status": "pending",
        "needs_clarification": False,
        "evidence": merged_evidence,
    }
    if effective_order_id:
        state_update["order_id"] = effective_order_id
        if not state_update.get("order"):
            state_update["order"] = _lookup_order_data(effective_order_id)

    await graph.aupdate_state(config, state_update, as_node="intake")
    final_state = await graph.ainvoke(None, config=config)

    if repository is not None and final_state.get("status") in ("completed", "escalated"):
        try:
            try:
                repository.update_decision(
                    refund_id=refund_id,
                    decision=final_state.get("decision", "escalate"),
                    reasoning=final_state.get("reasoning", ""),
                    matched_policy_rule=final_state.get("matched_policy_rule"),
                    confidence_score=final_state.get("confidence_score", 0.0),
                    status=final_state.get("status", "completed"),
                    tool_calls=final_state.get("tool_calls"),
                )
            except TypeError:
                repository.update_decision(
                    refund_id=refund_id,
                    decision=final_state.get("decision", "escalate"),
                    reasoning=final_state.get("reasoning", ""),
                    matched_policy_rule=final_state.get("matched_policy_rule"),
                    confidence_score=final_state.get("confidence_score", 0.0),
                    status=final_state.get("status", "completed"),
                )
        except Exception:
            pass

        try:
            from app.services.broadcaster import broadcaster

            await broadcaster.publish(
                "refund_update",
                {
                    "refund_id": refund_id,
                    "order_id": final_state.get("order_id"),
                    "status": final_state.get("status", "completed"),
                    "decision": final_state.get("decision", "escalate"),
                    "reasoning": final_state.get("reasoning", ""),
                    "confidence_score": float(final_state.get("confidence_score", 0.0)),
                },
            )
        except Exception:
            pass

    return final_state
