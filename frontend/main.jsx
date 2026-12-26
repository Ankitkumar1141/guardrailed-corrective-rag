import React, { useState, useEffect, useRef } from "react";
import { createRoot } from "react-dom/client";
import Markdown from "react-markdown";
import {
  Layers,
  Plus,
  Files,
  MessageSquare,
  Trash2,
  Moon,
  Sun,
  PanelLeft,
  Activity,
  ChevronDown,
  Paperclip,
  ArrowUp,
  ArrowUpRight,
  ShieldCheck,
  FileText,
  Search,
  GitCompare,
  Upload,
  X,
  Check,
  AlertTriangle,
  Cpu,
  LoaderCircle,
  BookOpen,
  Copy,
  History,
  Database,
} from "lucide-react";
import "@fontsource-variable/inter";
import "./style.css";

const label = (m) =>
  ({
    "openai/gpt-oss-120b": "GPT-OSS 120B",
    "gemini-3.8-flash": "Gemini 3.8 Flash",
    local: "Local synthesis",
  })[m] || m;
const nice = (s) =>
  s.replaceAll("_", " ").replace(/^./, (c) => c.toUpperCase());
async function api(url, method = "GET", body) {
  const r = await fetch("/" + url, {
    method,
    headers: body ? { "Content-Type": "application/json" } : {},
    body: JSON.stringify(body),
  });
  const data = await r.json();
  if (!r.ok)
    throw Error(
      typeof data.detail === "string"
        ? data.detail
        : "Request failed. Check your input and try again.",
    );
  return data;
}
function Terrain() {
  const paths = Array.from({ length: 40 }, (_, i) => {
    const t = i / 39;
    return Array.from({ length: 161 }, (_, j) => {
      const x = j / 160,
        peak = (c, w) => Math.exp(-((x - c) ** 2) / w);
      const y =
        116 +
        22 * t -
        (94 - 50 * t) * peak(0.4 + 0.21 * t, 0.009 + 0.02 * t) -
        (56 - 12 * t) * peak(0.68 + 0.11 * t, 0.008) -
        38 * peak(0.21 + 0.08 * t, 0.008) +
        10 * Math.sin(x * 19 + t * 4);
      return (j ? "L" : "M") + (x * 520).toFixed(1) + " " + y.toFixed(1);
    }).join(" ");
  });
  return (
    <svg className="terrain" viewBox="0 0 520 156" aria-hidden="true">
      <defs>
        <linearGradient id="ink">
          <stop stopColor="currentColor" stopOpacity="0" />
          <stop offset=".28" stopColor="currentColor" />
          <stop offset=".72" stopColor="currentColor" />
          <stop offset="1" stopColor="currentColor" stopOpacity="0" />
        </linearGradient>
      </defs>
      {paths.map((d, i) => (
        <path
          key={i}
          d={d}
          fill="none"
          stroke="url(#ink)"
          strokeWidth=".95"
          opacity={0.96 - i * 0.016}
        />
      ))}
    </svg>
  );
}
const ideas = [
  [FileText, "Summarize", "Summarize the main points in "],
  [Search, "Find details", "What does my knowledge base say about "],
  [GitCompare, "Compare", "Compare the similarities and differences between "],
];
function Details({ turn, tab, setTab }) {
  return (
    <>
      <div className="flex gap-2 mb-5">
        {["Sources", "Workflow"].map((x) => (
          <button
            className={"pill " + (tab === x ? "chosen" : "")}
            key={x}
            onClick={() => setTab(x)}
          >
            {x}
          </button>
        ))}
      </div>
      {tab === "Sources" ? (
        turn.retrieved_documents.length ? (
          turn.retrieved_documents.map((d) => {
            const grade = turn.relevance_grades.find(
              (g) => g.doc_id === d.doc_id,
            );
            return (
              <details key={d.doc_id} className="box">
                <summary>
                  {d.doc_id}{" "}
                  <b>{Math.round(100 * (grade?.score ?? 0))}% relevance</b>
                </summary>
                <small>
                  {grade?.relevant ? "Used as context" : "Filtered out"} ·{" "}
                  {grade?.reason}
                </small>
                <p className="whitespace-pre-wrap mt-3">{d.content}</p>
              </details>
            );
          })
        ) : (
          <p>No documents retrieved for this turn.</p>
        )
      ) : (
        <>
          <p className="mb-4">
            {nice(turn.route)} · {turn.rewrite_count} rewrites
          </p>
          {turn.trace.map((s, i) => (
            <div key={i} className="step">
              <Check size={16} />
              {nice(s)}
            </div>
          ))}
          <div className="box">
            {turn.models.map(label).join(" → ") || "No model called"}
            {turn.fallback_used && " · Fallback used"}
          </div>
          {turn.running_summary && (
            <details className="box">
              <summary>Running summary</summary>
              {turn.running_summary}
            </details>
          )}
        </>
      )}
    </>
  );
}
function App() {
  const [history, setHistory] = useState(() =>
    JSON.parse(sessionStorage.getItem("strata") || "[]"),
  );
  const [id, setId] = useState(history[0]?.id);
  const [dark, setDark] = useState(localStorage.mode === "dark"),
    [menu, setMenu] = useState(innerWidth > 800);
  const [panel, setPanel] = useState(""),
    [health, setHealth] = useState(null),
    [docs, setDocs] = useState([]);
  const [draft, setDraft] = useState(""),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(""),
    [notice, setNotice] = useState("");
  const [selected, select] = useState(null),
    [tab, setTab] = useState("Workflow"),
    [name, setName] = useState(""),
    [content, setContent] = useState("");
  const input = useRef(),
    file = useRef(),
    end = useRef(),
    modal = useRef();
  const current = history.find((h) => h.id === id),
    turns = current?.turns || [],
    last = turns.at(-1);
  const refresh = () =>
    api("health")
      .then(setHealth)
      .catch(() => setHealth(null));
  useEffect(() => {
    refresh();
    const t = setInterval(refresh, 30000);
    return () => clearInterval(t);
  }, []);
  useEffect(() => {
    try {
      sessionStorage.setItem("strata", JSON.stringify(history));
    } catch {
      setError(
        "Browser storage full. New turns are only available until reload.",
      );
    }
  }, [history]);
  useEffect(() => {
    end.current?.scrollIntoView({ block: "end" });
  }, [history, busy, id]);
  useEffect(() => {
    if (panel) modal.current.showModal();
    else modal.current.close();
  }, [panel]);
  function open(p) {
    setNotice("");
    setPanel(p);
    if (innerWidth <= 800) setMenu(false);
  }
  function navigate(next) {
    setId(next);
    setError("");
    setDraft("");
    if (innerWidth <= 800) setMenu(false);
  }
  async function library() {
    open("Knowledge base");
    try {
      setDocs(await api("documents"));
    } catch (e) {
      setNotice(e.message);
    }
  }
  async function save(items) {
    try {
      if (items.some((x) => !x.content.trim() || !x.doc_id.trim()))
        throw Error("Enter a title and nonempty text.");
      if (items.some((x) => x.content.length > 30000))
        throw Error(
          "Please split documents into sections of 30,000 characters or fewer.",
        );
      const existing = await api("documents");
      if (
        items.some((x) => existing.includes(x.doc_id)) &&
        !confirm("Replace existing documents with matching names?")
      )
        return;
      await api("ingest", "POST", { documents: items });
      setContent("");
      setName("");
      await library();
      refresh();
      setNotice("Indexed successfully.");
    } catch (e) {
      setNotice(e.message);
    }
  }
  async function upload(e) {
    const files = [...e.target.files];
    e.target.value = "";
    if (!files.length) return;
    try {
      if (
        files.some((f) => !/[.](txt|md|csv)$/i.test(f.name) || f.size > 120000)
      )
        throw Error("Choose small TXT, MD or CSV files.");
      await library();
      await save(
        await Promise.all(
          files.map(async (f) => ({ doc_id: f.name, content: await f.text() })),
        ),
      );
    } catch (e) {
      open("Knowledge base");
      setNotice(e.message);
    }
  }
  async function send() {
    if (busy || !draft.trim()) return;
    const query = draft.trim(),
      key = id || crypto.randomUUID();
    setBusy(true);
    setError("");
    try {
      const reply = await api("chat", "POST", { query, session_id: key });
      const entry = {
        id: key,
        title: current?.title || query,
        turns: [...turns, { ...reply, query }],
      };
      setHistory((h) => [entry, ...h.filter((c) => c.id !== key)]);
      setId(key);
      setDraft("");
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }
  function inspect(t, x) {
    select(t);
    setTab(x);
    open("Response details");
  }
  return (
    <div className={"shell flex h-dvh " + (dark ? "dark" : "")}>
      {menu && (
        <>
          <div className="shade" onClick={() => setMenu(false)} />
          <aside className="flex flex-col">
            <div className="brand flex items-center gap-3">
              <Layers size={30} />
              Strata
            </div>
            <button
              className="new"
              disabled={busy}
              onClick={() => navigate(undefined)}
            >
              <Plus />
              New chat
            </button>
            <button className="kb" onClick={library}>
              <Files />
              Knowledge base
              <span className="ml-auto">
                {health?.indexed_documents ?? "–"}
              </span>
            </button>
            <div className="section">Recent chats</div>
            <div className="flex-1 overflow-y-auto">
              {!history.length && (
                <div className="empty">
                  <History size={17} />
                  No conversations yet
                </div>
              )}
              {history.map((h) => (
                <div
                  className={"row " + (h.id === id ? "active" : "")}
                  key={h.id}
                >
                  <button
                    className="min-w-0 flex-1"
                    disabled={busy}
                    onClick={() => navigate(h.id)}
                  >
                    <MessageSquare />
                    <span className="truncate">{h.title}</span>
                  </button>
                  <button
                    aria-label="Delete chat"
                    disabled={busy}
                    onClick={async () => {
                      if (confirm("Delete this chat?"))
                        try {
                          await api("sessions/" + h.id, "DELETE");
                          setHistory(history.filter((c) => c.id !== h.id));
                          if (id === h.id) navigate();
                        } catch (e) {
                          setError(e.message);
                        }
                    }}
                  >
                    <Trash2 size={15} />
                  </button>
                </div>
              ))}
            </div>
            <button
              className="mode"
              onClick={() => {
                localStorage.mode = dark ? "light" : "dark";
                setDark(!dark);
              }}
            >
              {dark ? <Sun /> : <Moon />}
              {dark ? "Light" : "Dark"} mode
            </button>
            <div className="status">
              <i className={health ? "online" : ""} />
              {health ? "System online" : "Connecting to server"}
            </div>
          </aside>
        </>
      )}
      <main className="flex flex-col flex-1 min-w-0">
        <header>
          <button aria-label="Toggle sidebar" onClick={() => setMenu(!menu)}>
            <PanelLeft />
          </button>
          <span className="divider" />
          <strong className="truncate hidden sm:block">
            {current?.title || "New chat"}
          </strong>
          <button
            className="ml-auto model"
            onClick={() => open("Model routing")}
          >
            <i className={health ? "online" : ""} />
            {label(health?.model) || "Offline"}
            <ChevronDown size={15} />
          </button>
          <button
            className="workflow"
            aria-label="Workflow"
            onClick={() =>
              last ? inspect(last, "Workflow") : open("Workflow")
            }
          >
            <Activity />
            <span className="hidden sm:inline">Workflow</span>
          </button>
        </header>
        <div
          className={
            "body flex-1 flex flex-col overflow-y-auto " +
            (!last && !busy ? "welcome" : "")
          }
        >
          {!last && !busy ? (
            <div className="intro text-center">
              <Terrain />
              <h1>Ask your knowledge base</h1>
              <p>
                Get grounded answers from your documents, with sources you can
                verify.
              </p>
            </div>
          ) : (
            <div className="thread wrap">
              {turns.map((t, i) => (
                <article key={i}>
                  <div className="question">{t.query}</div>
                  <div className="answer">
                    <div className="flex gap-2 items-center mb-3 font-semibold">
                      <Layers />
                      Strata
                    </div>
                    {t.guardrail_flags.length > 0 && (
                      <div className="alert">
                        <AlertTriangle />
                        {t.guardrail_flags.map(nice).join(", ")}
                      </div>
                    )}
                    <Markdown skipHtml components={{ img: () => null }}>
                      {t.answer}
                    </Markdown>
                    <div className="actions">
                      <button onClick={() => inspect(t, "Sources")}>
                        <BookOpen />
                        {t.retrieved_documents.length} sources
                      </button>
                      <button onClick={() => inspect(t, "Workflow")}>
                        <Activity />
                        Workflow
                      </button>
                      <button
                        aria-label="Copy answer"
                        onClick={async (e) => {
                          const b = e.currentTarget;
                          await navigator.clipboard.writeText(t.answer);
                          b.title = "Copied";
                          b.querySelector("span").textContent = "Copied";
                        }}
                      >
                        <Copy />
                        <span />
                      </button>
                      <small>
                        {t.fallback_used
                          ? "Fallback · " + label(t.models.at(-1))
                          : label(t.models[0]) || "Guardrails"}
                      </small>
                    </div>
                  </div>
                </article>
              ))}
              {busy && (
                <>
                  <div className="question">{draft}</div>
                  <div className="flex gap-3">
                    <LoaderCircle className="animate-spin" />
                    Working on your answer…
                  </div>
                </>
              )}
              <div ref={end} />
            </div>
          )}
          {!busy && (
            <div className={"wrap compose " + (last ? "sticky bottom-0" : "")}>
              {error && (
                <div role="alert" className="alert">
                  {error}
                </div>
              )}
              <div className="composer">
                <textarea
                  aria-label="Message"
                  ref={input}
                  value={draft}
                  placeholder="Ask a question about your documents…"
                  onChange={(e) => setDraft(e.target.value)}
                  onKeyDown={(e) => {
                    if (
                      e.key === "Enter" &&
                      !e.shiftKey &&
                      !e.nativeEvent.isComposing
                    ) {
                      e.preventDefault();
                      send();
                    }
                  }}
                />
                <div className="flex items-center gap-3">
                  <button
                    aria-label="Attach documents"
                    onClick={() => file.current.click()}
                  >
                    <Paperclip />
                  </button>
                  <span className="divider" />
                  <button onClick={library}>
                    <Database />
                    Knowledge base
                  </button>
                  <button
                    className="send ml-auto"
                    aria-label="Send"
                    disabled={!draft.trim()}
                    onClick={send}
                  >
                    <ArrowUp />
                  </button>
                </div>
              </div>
              {!last && (
                <div className="ideas grid grid-cols-3 gap-3">
                  {ideas.map(([Icon, title, text]) => (
                    <button
                      key={title}
                      onClick={() => {
                        setDraft(text);
                        input.current.focus();
                      }}
                    >
                      <Icon />
                      {title}
                      <ArrowUpRight className="ml-auto" size={15} />
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
        <footer>
          <ShieldCheck size={15} />
          Guardrails active<span>·</span>Verify important answers with sources.
        </footer>
      </main>
      <input
        type="file"
        multiple
        hidden
        accept=".txt,.md,.csv"
        ref={file}
        onChange={upload}
      />
      <dialog ref={modal} onCancel={() => setPanel("")}>
        <div className="flex justify-between items-center mb-5">
          <h2>{panel}</h2>
          <button aria-label="Close" onClick={() => open("")}>
            <X />
          </button>
        </div>
        {panel === "Knowledge base" && (
          <>
            <button className="upload" onClick={() => file.current.click()}>
              <Upload />
              Upload files · TXT, MD, CSV
            </button>
            <details className="box">
              <summary>Paste text</summary>
              <input
                placeholder="Document name"
                value={name}
                onChange={(e) => setName(e.target.value)}
              />
              <textarea
                placeholder="Document text"
                value={content}
                onChange={(e) => setContent(e.target.value)}
              />
              <button
                className="pill chosen"
                onClick={() => save([{ doc_id: name.trim(), content }])}
              >
                Add document
              </button>
            </details>
            {notice && <p role="status">{notice}</p>}
            <h3>Indexed documents ({docs.length})</h3>
            {docs.map((d) => (
              <div key={d} className="box flex items-center gap-3">
                <FileText />
                {d}
                <button
                  className="ml-auto"
                  aria-label="Remove document"
                  onClick={async () => {
                    if (confirm("Remove this document from the index?"))
                      try {
                        await api(
                          "documents?doc_id=" + encodeURIComponent(d),
                          "DELETE",
                        );
                        await library();
                        refresh();
                      } catch (e) {
                        setNotice(e.message);
                      }
                  }}
                >
                  <Trash2 />
                </button>
              </div>
            ))}
            <small>
              The index is shared and resets on server restart. Retrieved text
              may be sent to the configured models. Chat history stays in this
              tab.
            </small>
          </>
        )}
        {panel === "Model routing" && (
          <>
            <div className="box">
              <Cpu />
              Primary · {label(health?.model)} ({health?.llm_backend})
            </div>
            <div className="box">
              Automatic fallback · {label(health?.fallback_model) || "Off"}
            </div>
            <p>
              Each call starts with the primary model. When enabled, fallback
              handles rate limits, timeouts and service outages.
            </p>
          </>
        )}
        {panel === "Workflow" && (
          <>
            <p className="mb-5">
              Send a message to see its actual execution path.
            </p>
            {[
              "Input guardrail",
              "Intent routing",
              "Retrieval & grading for document queries",
              "Query rewrite if needed",
              "Response",
              "Output guardrail",
              "Conversation memory",
            ].map((x) => (
              <div className="step" key={x}>
                <Activity />
                {x}
              </div>
            ))}
          </>
        )}
        {panel === "Response details" && (
          <Details turn={selected} tab={tab} setTab={setTab} />
        )}
      </dialog>
    </div>
  );
}
createRoot(document.getElementById("root")).render(<App />);
