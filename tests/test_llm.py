"""Provider contracts tested without network access or credentials."""

import os
import sys
from unittest.mock import MagicMock, patch

from multi_agent_rag.llm import GeminiLLM, GroqLLM, create_llm


def test_groq_chat() -> None:
    sdk = MagicMock()
    env = {"LLM_PROVIDER": "groq", "GROQ_API_KEY": "test"}
    with patch.dict(os.environ, env, clear=True), patch.dict(sys.modules, groq=sdk):
        llm = create_llm()
        assert isinstance(llm, GroqLLM)
        sdk.Groq.assert_called_once_with(api_key="test")
        chat = sdk.Groq.return_value.chat.completions.create
        chat.return_value.choices[0].message.content = " answer "
        assert llm.generate("question", system_prompt="rules") == "answer"
        chat.assert_called_once_with(
            model="openai/gpt-oss-120b",
            messages=[
                {"role": "system", "content": "rules"},
                {"role": "user", "content": "question"},
            ],
        )


def test_gemini_default() -> None:
    google = MagicMock()
    modules = {"google": google, "google.genai": google.genai}
    with patch.dict(os.environ, {}, clear=True), patch.dict(sys.modules, modules):
        llm = create_llm("gemini", api_key="test")
        assert isinstance(llm, GeminiLLM)
        generate = google.genai.Client.return_value.models.generate_content
        generate.return_value.text = " answer "
        assert llm.generate("question") == "answer"
        generate.assert_called_once_with(model="gemini-3.8-flash", contents="question", config=None)


class ConnectionFailure(Exception):
    pass


class StatusFailure(Exception):
    def __init__(self, status: int):
        self.status_code = status


def test_groq_failover_and_recovery() -> None:
    import pytest

    sdk = MagicMock(APIConnectionError=ConnectionFailure, APIStatusError=StatusFailure)
    env = {"LLM_PROVIDER": "groq", "GROQ_API_KEY": "test", "LLM_FALLBACK_PROVIDER": "gemini"}
    with (
        patch.dict(os.environ, env, clear=True),
        patch.dict(sys.modules, groq=sdk),
        patch("multi_agent_rag.llm.GeminiLLM") as gemini,
    ):
        llm = create_llm()
        chat = sdk.Groq.return_value.chat.completions.create
        backup = gemini.return_value.generate
        backup.return_value = "backup"
        for error in (
            ConnectionFailure(),
            StatusFailure(408),
            StatusFailure(429),
            StatusFailure(503),
        ):
            chat.side_effect = error
            assert llm.generate("question", system_prompt="rules") == "backup"
            backup.assert_called_once_with("question", system_prompt="rules")
            backup.reset_mock()

        for status in (400, 401, 403):
            chat.side_effect = StatusFailure(status)
            with pytest.raises(StatusFailure):
                llm.generate("question")
        chat.side_effect = None
        chat.return_value.choices[0].message.content = "primary"
        assert llm.generate("question") == "primary"
        backup.assert_not_called()

        chat.side_effect = StatusFailure(503)
        backup.side_effect = RuntimeError("backup unavailable")
        with pytest.raises(RuntimeError, match="backup unavailable"):
            llm.generate("question")
        backup.assert_called_once()


def test_pipeline_uses_gemini_on_groq_outage() -> None:
    from multi_agent_rag import MultiAgentRAGPipeline, RetrievedDocument

    sdk = MagicMock(APIConnectionError=ConnectionFailure, APIStatusError=StatusFailure)
    google = MagicMock()
    modules = {"groq": sdk, "google": google, "google.genai": google.genai}
    env = {
        "LLM_PROVIDER": "groq",
        "GROQ_API_KEY": "test",
        "LLM_FALLBACK_PROVIDER": "gemini",
        "GEMINI_API_KEY": "test",
    }
    with patch.dict(os.environ, env, clear=True), patch.dict(sys.modules, modules):
        pipeline = MultiAgentRAGPipeline()
        pipeline.ingest_documents(
            [
                RetrievedDocument(
                    doc_id="demo", content="The demo library opens at 9 AM on weekdays."
                )
            ]
        )
        sdk.Groq.return_value.chat.completions.create.side_effect = StatusFailure(503)
        generate = google.genai.Client.return_value.models.generate_content
        generate.return_value.text = "9 AM [demo]"
        result = pipeline.run("When does the demo library open on weekdays?")
        assert result["final_answer"] == "9 AM [demo]"
        assert "guardrail_output" in result["trace"]
        assert generate.call_args.kwargs["model"] == "gemini-3.8-flash"
        assert "[demo] The demo library opens" in generate.call_args.kwargs["contents"]

        from fastapi.testclient import TestClient

        from multi_agent_rag.api import create_app

        client = TestClient(create_app(pipeline))
        payload = {"query": "When does the demo library open on weekdays?"}
        response = client.post("/chat", json=payload).json()
        assert response["fallback_used"] is True
        assert response["models"] == ["openai/gpt-oss-120b", "gemini-3.8-flash"]
        sdk.Groq.return_value.chat.completions.create.side_effect = None
        sdk.Groq.return_value.chat.completions.create.return_value.choices[
            0
        ].message.content = "9 AM"
        response = client.post("/chat", json=payload).json()
        assert response["fallback_used"] is False
        assert response["models"] == ["openai/gpt-oss-120b"]
