"""Unit and integration tests for Langfuse tracing in LangGraph refund workflow execution."""

import sys
import types
from unittest.mock import AsyncMock, MagicMock, patch
import pytest

from app.core.config import Settings
from app.graph.runner import resume_refund_workflow, run_refund_workflow


@pytest.fixture(autouse=True)
def mock_langfuse_module():
    """Ensure langfuse.callback module exists in sys.modules with a mockable CallbackHandler."""
    original_module = sys.modules.get("langfuse.callback")
    mock_mod = types.ModuleType("langfuse.callback")
    mock_handler_cls = MagicMock(name="MockCallbackHandler")
    mock_mod.CallbackHandler = mock_handler_cls
    sys.modules["langfuse.callback"] = mock_mod

    yield mock_handler_cls

    if original_module is not None:
        sys.modules["langfuse.callback"] = original_module
    else:
        sys.modules.pop("langfuse.callback", None)


def test_langfuse_config_defaults_and_env_parsing(monkeypatch: pytest.MonkeyPatch):
    """Verify default values and custom environment parsing for Langfuse configuration."""
    # 1. Defaults isolation
    monkeypatch.delenv("LANGFUSE_PUBLIC_KEY", raising=False)
    monkeypatch.delenv("LANGFUSE_SECRET_KEY", raising=False)
    monkeypatch.delenv("LANGFUSE_HOST", raising=False)
    monkeypatch.delenv("LANGFUSE_ENABLED", raising=False)

    default_settings = Settings(_env_file=None)
    assert default_settings.langfuse_public_key is None
    assert default_settings.langfuse_secret_key is None
    assert default_settings.langfuse_host == "http://localhost:3000"
    assert default_settings.langfuse_enabled is False
    assert default_settings.is_langfuse_configured is False

    # 2. Custom environment variables
    monkeypatch.setenv("LANGFUSE_PUBLIC_KEY", "pk-lf-custom-123")
    monkeypatch.setenv("LANGFUSE_SECRET_KEY", "sk-lf-custom-456")
    monkeypatch.setenv("LANGFUSE_HOST", "http://langfuse.internal:3000")
    monkeypatch.setenv("LANGFUSE_ENABLED", "true")

    custom_settings = Settings(_env_file=None)
    assert custom_settings.langfuse_public_key == "pk-lf-custom-123"
    assert custom_settings.langfuse_secret_key == "sk-lf-custom-456"
    assert custom_settings.langfuse_host == "http://langfuse.internal:3000"
    assert custom_settings.langfuse_enabled is True
    assert custom_settings.is_langfuse_configured is True

    # 3. Keys configured without explicit langfuse_enabled=True
    keys_only = Settings(
        langfuse_public_key="pk-test",
        langfuse_secret_key="sk-test",
        _env_file=None,
    )
    assert keys_only.is_langfuse_configured is True

    # 4. Empty strings or whitespace keys do not configure Langfuse
    empty_keys = Settings(
        langfuse_public_key="   ",
        langfuse_secret_key="",
        langfuse_enabled=False,
        _env_file=None,
    )
    assert empty_keys.is_langfuse_configured is False


@pytest.mark.asyncio
async def test_run_refund_workflow_attaches_langfuse_callback(
    mock_langfuse_module: MagicMock, monkeypatch: pytest.MonkeyPatch
):
    """AC: When Langfuse is configured, CallbackHandler is instantiated with metadata and attached to callbacks."""
    configured_settings = Settings(
        langfuse_public_key="pk-lf-test",
        langfuse_secret_key="sk-lf-test",
        langfuse_host="http://localhost:3000",
        langfuse_enabled=True,
        app_env="test",
        _env_file=None,
    )
    monkeypatch.setattr("app.graph.runner.get_settings", lambda: configured_settings)

    mock_graph = AsyncMock()
    mock_graph.ainvoke.return_value = {
        "status": "completed",
        "decision": "auto_approve",
        "refund_id": "REF-101",
    }

    with patch("app.graph.runner.build_refund_graph", return_value=mock_graph):
        res = await run_refund_workflow(
            refund_id="REF-101",
            order_id="ORD-1008",
            customer_request_text="Changed my mind, unopened product.",
            customer_id="CUST-42",
        )

    assert res["status"] == "completed"

    # Verify CallbackHandler instantiation
    mock_langfuse_module.assert_called_once_with(
        public_key="pk-lf-test",
        secret_key="sk-lf-test",
        host="http://localhost:3000",
        session_id="REF-101",
        user_id="CUST-42",
        tags=["refund-request-processor", "multi-agent"],
        metadata={"refund_id": "REF-101", "order_id": "ORD-1008"},
    )

    # Verify callback handler attached to invocation config
    _, kwargs = mock_graph.ainvoke.call_args
    config = kwargs["config"]
    assert "callbacks" in config
    assert mock_langfuse_module.return_value in config["callbacks"]
    assert config["tags"] == ["refund-workflow"]
    assert config["metadata"] == {"refund_id": "REF-101", "order_id": "ORD-1008"}


@pytest.mark.asyncio
async def test_run_refund_workflow_default_customer_id(
    mock_langfuse_module: MagicMock, monkeypatch: pytest.MonkeyPatch
):
    """AC: When customer_id is omitted or None, user_id defaults to customer-{refund_id}."""
    configured_settings = Settings(
        langfuse_public_key="pk-lf-test",
        langfuse_secret_key="sk-lf-test",
        _env_file=None,
    )
    monkeypatch.setattr("app.graph.runner.get_settings", lambda: configured_settings)

    mock_graph = AsyncMock()
    mock_graph.ainvoke.return_value = {"status": "completed"}

    with patch("app.graph.runner.build_refund_graph", return_value=mock_graph):
        await run_refund_workflow(
            refund_id="REF-202",
            order_id="ORD-1001",
            customer_request_text="Item broke during shipping.",
            customer_id=None,
        )

    mock_langfuse_module.assert_called_once()
    call_kwargs = mock_langfuse_module.call_args.kwargs
    assert call_kwargs["user_id"] == "customer-REF-202"
    assert call_kwargs["session_id"] == "REF-202"


@pytest.mark.asyncio
async def test_run_refund_workflow_unconfigured_bypasses_langfuse(
    mock_langfuse_module: MagicMock, monkeypatch: pytest.MonkeyPatch
):
    """AC: When Langfuse credentials are not configured, CallbackHandler is not instantiated."""
    unconfigured_settings = Settings(
        langfuse_public_key=None,
        langfuse_secret_key=None,
        langfuse_enabled=False,
        app_env="test",
        _env_file=None,
    )
    monkeypatch.setattr("app.graph.runner.get_settings", lambda: unconfigured_settings)

    mock_graph = AsyncMock()
    mock_graph.ainvoke.return_value = {"status": "completed"}

    with patch("app.graph.runner.build_refund_graph", return_value=mock_graph):
        await run_refund_workflow(
            refund_id="REF-303",
            order_id="ORD-1001",
            customer_request_text="Item broke during shipping.",
        )

    mock_langfuse_module.assert_not_called()
    _, kwargs = mock_graph.ainvoke.call_args
    config = kwargs["config"]
    assert "callbacks" not in config


@pytest.mark.asyncio
async def test_run_refund_workflow_preserves_existing_callbacks(
    mock_langfuse_module: MagicMock, monkeypatch: pytest.MonkeyPatch
):
    """AC: Existing callbacks are preserved and not overwritten when attaching Langfuse."""
    configured_settings = Settings(
        langfuse_public_key="pk-lf-test",
        langfuse_secret_key="sk-lf-test",
        _env_file=None,
    )
    monkeypatch.setattr("app.graph.runner.get_settings", lambda: configured_settings)

    existing_callback = MagicMock(name="ExistingCallerCallback")
    mock_graph = AsyncMock()
    mock_graph.ainvoke.return_value = {"status": "completed"}

    with patch("app.graph.runner.build_refund_graph", return_value=mock_graph):
        await run_refund_workflow(
            refund_id="REF-404",
            order_id="ORD-1001",
            customer_request_text="Testing existing callbacks preservation.",
            callbacks=[existing_callback],
        )

    _, kwargs = mock_graph.ainvoke.call_args
    config = kwargs["config"]
    assert len(config["callbacks"]) == 2
    assert config["callbacks"][0] is existing_callback
    assert config["callbacks"][1] is mock_langfuse_module.return_value


@pytest.mark.asyncio
async def test_resume_refund_workflow_attaches_langfuse_callback(
    mock_langfuse_module: MagicMock, monkeypatch: pytest.MonkeyPatch
):
    """AC: resume_refund_workflow attaches Langfuse callback handler with matching session metadata."""
    configured_settings = Settings(
        langfuse_public_key="pk-lf-test",
        langfuse_secret_key="sk-lf-test",
        langfuse_host="http://localhost:3000",
        langfuse_enabled=True,
        app_env="test",
        _env_file=None,
    )
    monkeypatch.setattr("app.graph.runner.get_settings", lambda: configured_settings)

    snapshot_mock = MagicMock()
    snapshot_mock.values = {
        "refund_id": "REF-505",
        "order_id": "ORD-1008",
        "customer_request_text": "Need refund.",
    }

    mock_graph = AsyncMock()
    mock_graph.aget_state.return_value = snapshot_mock
    mock_graph.aupdate_state = AsyncMock()
    mock_graph.ainvoke.return_value = {
        "status": "completed",
        "decision": "auto_approve",
        "refund_id": "REF-505",
    }

    with patch("app.graph.runner.build_refund_graph", return_value=mock_graph):
        res = await resume_refund_workflow(
            refund_id="REF-505",
            response_text="Yes, unopened and undamaged.",
            customer_id="CUST-77",
        )

    assert res["status"] == "completed"

    mock_langfuse_module.assert_called_once_with(
        public_key="pk-lf-test",
        secret_key="sk-lf-test",
        host="http://localhost:3000",
        session_id="REF-505",
        user_id="CUST-77",
        tags=["refund-request-processor", "multi-agent"],
        metadata={"refund_id": "REF-505", "order_id": "ORD-1008"},
    )

    _, kwargs = mock_graph.ainvoke.call_args
    config = kwargs["config"]
    assert "callbacks" in config
    assert mock_langfuse_module.return_value in config["callbacks"]


@pytest.mark.asyncio
async def test_resume_refund_workflow_unconfigured_bypasses_langfuse(
    mock_langfuse_module: MagicMock, monkeypatch: pytest.MonkeyPatch
):
    """AC: resume_refund_workflow bypasses Langfuse when unconfigured."""
    unconfigured_settings = Settings(
        langfuse_public_key=None,
        langfuse_secret_key=None,
        langfuse_enabled=False,
        app_env="test",
        _env_file=None,
    )
    monkeypatch.setattr("app.graph.runner.get_settings", lambda: unconfigured_settings)

    snapshot_mock = MagicMock()
    snapshot_mock.values = {"refund_id": "REF-606", "order_id": "ORD-1008"}

    mock_graph = AsyncMock()
    mock_graph.aget_state.return_value = snapshot_mock
    mock_graph.aupdate_state = AsyncMock()
    mock_graph.ainvoke.return_value = {"status": "completed"}

    with patch("app.graph.runner.build_refund_graph", return_value=mock_graph):
        await resume_refund_workflow(
            refund_id="REF-606",
            response_text="Customer follow-up response.",
        )

    mock_langfuse_module.assert_not_called()
    _, kwargs = mock_graph.ainvoke.call_args
    config = kwargs["config"]
    assert "callbacks" not in config


@pytest.mark.asyncio
async def test_langfuse_initialization_exception_handled_gracefully(
    mock_langfuse_module: MagicMock, monkeypatch: pytest.MonkeyPatch, caplog: pytest.LogCaptureFixture
):
    """AC: Unexpected exceptions during Langfuse initialization do not fail or interrupt workflow execution."""
    configured_settings = Settings(
        langfuse_public_key="pk-lf-test",
        langfuse_secret_key="sk-lf-test",
        _env_file=None,
    )
    monkeypatch.setattr("app.graph.runner.get_settings", lambda: configured_settings)

    # Force CallbackHandler constructor to fail
    mock_langfuse_module.side_effect = RuntimeError("Failed connecting to Langfuse server")

    mock_graph = AsyncMock()
    mock_graph.ainvoke.return_value = {
        "status": "completed",
        "decision": "auto_approve",
    }

    with patch("app.graph.runner.build_refund_graph", return_value=mock_graph):
        res = await run_refund_workflow(
            refund_id="REF-707",
            order_id="ORD-1001",
            customer_request_text="Testing resilience against Langfuse failure.",
        )

    # Workflow must complete cleanly despite CallbackHandler failure
    assert res["status"] == "completed"
    assert "Failed to initialize Langfuse callback handler" in caplog.text


@pytest.mark.asyncio
async def test_end_to_end_offline_execution_with_configured_langfuse(
    mock_langfuse_module: MagicMock, monkeypatch: pytest.MonkeyPatch
):
    """Verify end-to-end execution through real compiled graph with Langfuse configured offline."""
    configured_settings = Settings(
        langfuse_public_key="pk-lf-offline",
        langfuse_secret_key="sk-lf-offline",
        app_env="test",
        _env_file=None,
    )
    monkeypatch.setattr("app.graph.runner.get_settings", lambda: configured_settings)

    # Execute with real compiled graph and mock order ORD-1008 (deterministic policy auto_approve)
    result = await run_refund_workflow(
        refund_id="ref_offline_lf_01",
        order_id="ORD-1008",
        customer_request_text="Changed mind about purchase, item unopened.",
        customer_id="cust_offline_99",
    )

    assert result["status"] == "completed"
    assert result["decision"] == "auto_approve"
    mock_langfuse_module.assert_called_once()
    assert mock_langfuse_module.call_args.kwargs["user_id"] == "cust_offline_99"
    assert mock_langfuse_module.call_args.kwargs["session_id"] == "ref_offline_lf_01"
