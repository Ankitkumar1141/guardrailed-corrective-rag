FROM node:24-bookworm AS ui
WORKDIR /ui
COPY frontend/package.json frontend/package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY frontend/vite.config.js frontend/index.html frontend/main.jsx frontend/style.css ./
RUN npm run build

FROM python:3.12-slim
ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    LLM_PROVIDER=local
WORKDIR /app
COPY pyproject.toml README.md LICENSE ./
COPY src/ ./src/
# Keep the source layout so FastAPI can locate /app/frontend/dist.
RUN python -m pip install --no-cache-dir -e ".[groq,gemini]"
COPY --from=ui /ui/dist/ ./frontend/dist/

USER 10001:10001
EXPOSE 8000
HEALTHCHECK --interval=30s --timeout=5s --start-period=15s --retries=3 \
    CMD ["python", "-c", "from urllib.request import urlopen; urlopen('http://127.0.0.1:8000/health', timeout=3).close()"]
CMD ["python", "-m", "uvicorn", "multi_agent_rag.api:app", "--host", "0.0.0.0", "--port", "8000"]
