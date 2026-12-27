import { defineConfig } from "@playwright/test";
const live = process.env.LIVE_RAG === "1";
export default defineConfig({
  timeout: live ? 180000 : 30000,
  expect: { timeout: live ? 120000 : 5000 },
  use: {
    baseURL: "http://127.0.0.1:8131",
    channel: process.env.BROWSER_CHANNEL || "msedge",
  },
  webServer: {
    command:
      '"..\\.venv\\Scripts\\python.exe" -m uvicorn multi_agent_rag.api:app --app-dir ../src --port 8131' +
      (live ? " --env-file ../.env" : ""),
    env: live ? {} : { LLM_PROVIDER: "local" },
    url: "http://127.0.0.1:8131/health",
  },
});
