# Guardrailed Corrective RAG

**Author: Ankit Kumar** · [MIT License](LICENSE)

Ask questions about your documents and check the sources behind each answer. The app shows which documents matched, how relevant they were, and which steps the pipeline took. If no document passes the relevance check, the pipeline rewrites the question and searches again.

## Quick start

Use Python 3.11 or 3.12. From the repository root, create a virtual environment.

```bash
python -m venv .venv
```

Activate it with `.venv\Scripts\Activate.ps1` in PowerShell or `source .venv/bin/activate` on macOS and Linux. Then install the project and run the demo.

```bash
python -m pip install -e ".[dev]"
python examples/quickstart.py
```

The demo uses sample documents and a deterministic local backend. It runs without API keys and shows the answers, execution steps, and guardrail flags for five questions.

## Run the web app

Install Node.js 22.13+ with npm. Build the React and Tailwind CSS interface before starting FastAPI so the server can find the compiled files.

```bash
npm --prefix frontend ci
npm --prefix frontend run build
python -m uvicorn multi_agent_rag.api:app --port 8000
```

Open [Strata](http://127.0.0.1:8000) or explore the [interactive API docs](http://127.0.0.1:8000/docs).

1. Open **Knowledge base** and upload a TXT, Markdown, or CSV file. You can also paste text. Try adding “The library opens at 9 AM on weekdays.”
2. Ask “When does the library open on weekdays?”
3. Open **Sources** to inspect the retrieved text and relevance scores. Open **Workflow** to see the steps behind the answer.

The default document index is shared across sessions. Restarting the server clears the index and conversation memory. The browser keeps chat history in the current tab. The API has no built-in authentication, so keep it local when working with private documents.

## How it works

- **Route the question.** LangGraph checks the input and routes it to a direct reply, document search, or refusal.
- **Find evidence.** The local retriever combines BM25 keyword matches and vector similarity using reciprocal rank fusion.
- **Check relevance.** The pipeline grades the results. If none qualify, it can rewrite the query and retry once by default.
- **Answer and remember.** The model receives the relevant passages. Output checks flag unsafe content and redact supported secret patterns. Older turns are summarized as the conversation grows.

## Optional cloud models

To use Groq as the primary provider and Gemini as the fallback, install both adapters.

```bash
python -m pip install -e ".[groq,gemini]"
```

Create a local `.env` file in the repository root and replace the two key placeholders. Keep this file out of version control.

```dotenv
LLM_PROVIDER=groq
GROQ_MODEL=openai/gpt-oss-120b
GROQ_API_KEY=your_groq_key
LLM_FALLBACK_PROVIDER=gemini
GEMINI_MODEL=gemini-3.8-flash
GEMINI_API_KEY=your_gemini_key
```

Restart the server with the environment file.

```bash
python -m uvicorn multi_agent_rag.api:app --env-file .env --port 8000
```

Each call starts with Groq. A rate limit, timeout, connection failure, or server error triggers a retry through Gemini. Both providers may receive prompts, retrieved passages, and conversation context. The chat response reports which models were called and whether fallback occurred.

## Run the checks

```bash
python -m ruff check src tests
python -m pytest -q
```

For the browser test, build the frontend first. The included Playwright configuration uses the Windows virtual environment and Microsoft Edge. It starts its own local server on port 8131.

```bash
npm --prefix frontend test
```
