"""FastAPI service exposing the LangGraph Multi-Agent RAG pipeline."""

from __future__ import annotations

import os
from pathlib import Path
from typing import Any

from fastapi import FastAPI, HTTPException
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field

from multi_agent_rag.graph import MultiAgentRAGPipeline
from multi_agent_rag.llm import create_llm, provider_calls
from multi_agent_rag.retriever import HybridLocalRetriever
from multi_agent_rag.state import DocumentGrade, RetrievedDocument, RouteType


class IngestDocumentItem(BaseModel):
    """Single document payload for `POST /ingest`."""

    doc_id: str = Field(..., min_length=1, description="Unique document identifier")
    content: str = Field(..., min_length=1, description="Document text content")
    metadata: dict[str, Any] = Field(default_factory=dict)


class IngestRequest(BaseModel):
    """Batch document ingestion payload."""

    documents: list[IngestDocumentItem] = Field(..., min_length=1)


class IngestResponse(BaseModel):
    """Ingestion confirmation summary."""

    ingested_count: int
    total_documents: int


class ChatRequest(BaseModel):
    """Conversational RAG request payload."""

    query: str = Field(..., min_length=1, description="User query")
    session_id: str = Field(default="default", min_length=1)
    max_rewrites: int | None = Field(default=None, ge=0, le=5)


class ChatResponse(BaseModel):
    """Structured response returned by `POST /chat`."""

    session_id: str
    answer: str
    route: RouteType
    intent: str
    guardrail_flags: list[str] = Field(default_factory=list)
    retrieved_documents: list[RetrievedDocument] = Field(default_factory=list)
    relevance_grades: list[DocumentGrade] = Field(default_factory=list)
    running_summary: str = ""
    rewrite_count: int = 0
    models: list[str] = Field(default_factory=list)
    fallback_used: bool = False
    trace: list[str] = Field(default_factory=list)


class HealthResponse(BaseModel):
    """Service liveness and state summary."""

    status: str
    indexed_documents: int
    llm_backend: str
    model: str
    fallback_model: str | None


def create_app(pipeline: MultiAgentRAGPipeline | None = None) -> FastAPI:
    """Create a configured FastAPI application wrapping a `MultiAgentRAGPipeline`."""
    active_pipeline = pipeline or MultiAgentRAGPipeline(
        llm=create_llm(os.getenv("LLM_PROVIDER", "local")),
        top_k=int(os.getenv("RAG_TOP_K", "4")),
        max_rewrites=int(os.getenv("RAG_MAX_REWRITES", "1")),
    )

    application = FastAPI(
        title="LangGraph Multi-Agent RAG API",
        version="0.1.0",
        description=(
            "Stateful multi-agent Retrieval-Augmented Generation service with "
            "hybrid retrieval, multi-layer safety guardrails, and running summarization."
        ),
    )
    application.state.pipeline = active_pipeline

    llm = active_pipeline.llm
    model = getattr(llm, "model", "local")
    backup = getattr(getattr(llm, "fallback", None), "model", None)

    def library() -> HybridLocalRetriever:
        retriever = active_pipeline.retriever
        if not isinstance(retriever, HybridLocalRetriever):
            raise HTTPException(501, "Document management requires the local index.")
        return retriever

    @application.get("/documents")
    def documents() -> list[str]:
        return library().document_ids()

    @application.delete("/documents")
    def delete_document(doc_id: str) -> dict[str, bool]:
        if not library().remove_document(doc_id):
            raise HTTPException(404, "Document not found.")
        return {"deleted": True}

    @application.delete("/sessions/{session_id}")
    def forget(session_id: str) -> dict[str, bool]:
        active_pipeline.reset_session(session_id)
        return {"deleted": True}

    @application.get("/health", response_model=HealthResponse, tags=["system"])
    def health() -> HealthResponse:
        return HealthResponse(
            status="ok",
            model=model,
            fallback_model=backup,
            indexed_documents=active_pipeline.retriever.document_count,
            llm_backend=type(active_pipeline.llm).__name__,
        )

    @application.post("/ingest", response_model=IngestResponse, tags=["knowledge"])
    def ingest(payload: IngestRequest) -> IngestResponse:
        docs = [
            RetrievedDocument(
                doc_id=item.doc_id,
                content=item.content,
                metadata=item.metadata,
            )
            for item in payload.documents
        ]
        ingested = active_pipeline.ingest_documents(docs)
        return IngestResponse(
            ingested_count=ingested,
            total_documents=active_pipeline.retriever.document_count,
        )

    @application.post("/chat", response_model=ChatResponse, tags=["rag"])
    def chat(payload: ChatRequest) -> ChatResponse:
        if not payload.query.strip():
            raise HTTPException(status_code=422, detail="Query must not be blank.")

        calls: list[str] = []
        token = provider_calls.set(calls)
        try:
            result = active_pipeline.run(
                payload.query,
                session_id=payload.session_id,
                max_rewrites=payload.max_rewrites,
            )
        except Exception as exc:
            if not calls:
                raise
            raise HTTPException(503, "Generation failed. Please retry.") from exc
        finally:
            provider_calls.reset(token)
        if not calls and model == "local" and result.get("route") != "blocked":
            calls.append("local")
        return ChatResponse(
            session_id=payload.session_id,
            models=list(dict.fromkeys(calls)),
            fallback_used=backup is not None and backup in calls,
            answer=result.get("final_answer", ""),
            route=result.get("route", "rag"),
            intent=result.get("intent", ""),
            guardrail_flags=list(result.get("guardrail_flags", [])),
            retrieved_documents=list(result.get("retrieved_documents", [])),
            relevance_grades=list(result.get("relevance_grades", [])),
            running_summary=result.get("running_summary", ""),
            rewrite_count=result.get("rewrite_count", 0),
            trace=list(result.get("trace", [])),
        )

    dist = Path(__file__).resolve().parents[2] / "frontend" / "dist"
    if (dist / "index.html").is_file():
        application.mount("/", StaticFiles(directory=dist, html=True), name="ui")
    return application


app = create_app()
