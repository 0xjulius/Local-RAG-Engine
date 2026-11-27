import { useState, useEffect, useRef, useMemo, type FormEvent } from "react";
import { Toaster, toast } from "sonner";
import "@fontsource-variable/inter";
import "@fontsource/instrument-serif";
import "@fontsource-variable/jetbrains-mono";
import { ArrowRight, Lock, PanelLeft, PanelLeftOpen, Sparkles } from "lucide-react";
import type {
  ConversationSummary,
  DocumentItem,
  HealthStatus,
  Message,
  Override,
  SearchLog,
} from "./types/rag";
import { groupLabel } from "./components/ui/Primitives";
import { Sidebar } from "./components/Sidebar";
import { RightSidebar } from "./components/RightSidebar";
import { ChatView } from "./components/ChatView";
import { Composer } from "./components/Composer";
import { AdminLogsView } from "./components/AdminLogsView";
import { AppModals } from "./components/AppModals";

const WELCOME_ID = "welcome";
const WELCOME_MESSAGE: Message = {
  id: WELCOME_ID,
  sender: "assistant",
  text: "",
};
const SUMMARY_PROMPT = "Tee yhteenveto ladatuista dokumenteista";
const OVERRIDE_KEY = "rag.conv-overrides";
const ACTIVE_CONV_KEY = "rag.active-conv-id";
const SELECTED_MODEL_KEY = "rag.selected-model";
const WELCOME_ENTERED_KEY = "rag.welcome-entered";
const ACCESS_CODE = (import.meta.env.VITE_ACCESS_CODE || "").trim();
const CONV_QUERY_PARAM = "c";

const loadOverrides = (): Record<string, Override> => {
  try {
    return JSON.parse(localStorage.getItem(OVERRIDE_KEY) || "{}");
  } catch {
    return {};
  }
};

const loadSavedModel = (): string => {
  try {
    return localStorage.getItem(SELECTED_MODEL_KEY) || "";
  } catch {
    return "";
  }
};

const saveModelToStorage = (model: string) => {
  try {
    if (model) {
      localStorage.setItem(SELECTED_MODEL_KEY, model);
    } else {
      localStorage.removeItem(SELECTED_MODEL_KEY);
    }
  } catch {
    /* storage unavailable */
  }
};

const readPersistedConvId = (): string | null => {
  try {
    const params = new URLSearchParams(window.location.search);
    const fromUrl = params.get(CONV_QUERY_PARAM)?.trim();
    if (fromUrl) return fromUrl;
  } catch {
    /* ignore url errors */
  }
  try {
    const fromStorage = localStorage.getItem(ACTIVE_CONV_KEY)?.trim();
    if (fromStorage) return fromStorage;
  } catch {
    /* storage unavailable */
  }
  return null;
};

const persistConvId = (id: string | null) => {
  try {
    const url = new URL(window.location.href);
    if (id) {
      url.searchParams.set(CONV_QUERY_PARAM, id);
      localStorage.setItem(ACTIVE_CONV_KEY, id);
    } else {
      url.searchParams.delete(CONV_QUERY_PARAM);
      localStorage.removeItem(ACTIVE_CONV_KEY);
    }
    window.history.replaceState({}, "", url.toString());
  } catch {
    /* ignore history/storage errors */
  }
};

const readWelcomeEntered = (): boolean => {
  try {
    return sessionStorage.getItem(WELCOME_ENTERED_KEY) === "1";
  } catch {
    return false;
  }
};

const persistWelcomeEntered = () => {
  try {
    sessionStorage.setItem(WELCOME_ENTERED_KEY, "1");
  } catch {
    /* storage unavailable */
  }
};

const clearWelcomeEntered = () => {
  try {
    sessionStorage.removeItem(WELCOME_ENTERED_KEY);
  } catch {
    /* storage unavailable */
  }
};

interface WelcomeScreenProps {
  accessCode: string;
  onEnter: () => void;
}

function WelcomeScreen({ accessCode, onEnter }: WelcomeScreenProps) {
  const [codeInput, setCodeInput] = useState("");
  const [error, setError] = useState("");
  const requiresCode = accessCode.length > 0;

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (!requiresCode) {
      setError("");
      onEnter();
      return;
    }
    if (codeInput.trim() === accessCode) {
      setError("");
      onEnter();
    } else {
      setError("Virheellinen salasana.");
    }
  };

  return (
    <div
      className="relative flex min-h-screen w-full items-center justify-center overflow-x-hidden bg-[#050507] px-4 py-8 text-zinc-100 antialiased selection:bg-white/20 selection:text-white"
      style={{ fontFamily: "'Inter Variable', Inter, system-ui, sans-serif" }}
    >
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_60%_45%_at_50%_15%,rgba(255,255,255,0.06),transparent_75%)]"
      />

      <div className="relative w-full max-w-md rounded-2xl border border-white/[0.09] bg-[#090b10]/95 p-7 shadow-2xl">
        <div className="mb-6 flex items-center gap-2.5 text-xs font-medium tracking-wide text-zinc-400">
          <span className="grid h-8 w-8 place-items-center rounded-xl border border-white/[0.08] bg-white/[0.04] text-zinc-200">
            <Sparkles className="h-4 w-4" />
          </span>
          <span>Dokumenttiavustin</span>
        </div>

        <h1
          className="text-3xl tracking-tight text-white"
          style={{ fontFamily: "'Instrument Serif', Georgia, serif" }}
        >
          Tervetuloa työtilaan
        </h1>
        <p className="mt-2 text-[13px] leading-relaxed text-zinc-400">
          Lataa PDF-dokumentteja, etsi tietoa ja keskustele aineistosta lähteisiin pohjautuvilla vastauksilla.
        </p>

        <form onSubmit={handleSubmit} className="mt-6 space-y-4">
          {requiresCode && (
            <div>
              <label
                htmlFor="workspace-code"
                className="mb-1.5 flex items-center gap-1.5 text-xs font-medium text-zinc-300"
              >
                <Lock className="h-3.5 w-3.5 text-zinc-400" />
                <span>Salasana</span>
              </label>
              <input
                id="workspace-code"
                type="password"
                autoFocus
                value={codeInput}
                onChange={(e) => {
                  setCodeInput(e.target.value);
                  if (error) setError("");
                }}
                placeholder="Syötä salasana"
                className="w-full rounded-xl border border-white/[0.1] bg-[#050507] px-3.5 py-2.5 text-sm text-zinc-100 placeholder-zinc-500 transition-colors focus:border-white/30 focus:outline-none"
              />
            </div>
          )}

          {error && (
            <p className="rounded-lg border border-red-500/25 bg-red-950/30 px-3 py-2 text-xs text-red-300">
              {error}
            </p>
          )}

          <button
            type="submit"
            className="flex w-full items-center justify-center gap-2 rounded-xl bg-white px-4 py-2.5 text-sm font-medium text-zinc-950 transition-colors hover:bg-zinc-200"
          >
            <span>Aloita</span>
            <ArrowRight className="h-4 w-4" />
          </button>
        </form>
      </div>
    </div>
  );
}

export default function App() {
  const [entered, setEntered] = useState<boolean>(readWelcomeEntered);
  const [view, setView] = useState<"chat" | "admin">("chat");
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [showArchived, setShowArchived] = useState(false);

  const [documents, setDocuments] = useState<DocumentItem[]>([]);
  const [uploadingCount, setUploadingCount] = useState(0);
  const [health, setHealth] = useState<HealthStatus | null>(null);

  const [availableModels, setAvailableModels] = useState<string[]>([]);
  const [selectedModel, setSelectedModel] = useState<string>(loadSavedModel);
  const [isSwitchingModel, setIsSwitchingModel] = useState(false);

  const [messages, setMessages] = useState<Message[]>([WELCOME_MESSAGE]);
  const [activeConvId, setActiveConvId] = useState<string | null>(null);
  const activeConvRef = useRef<string | null>(null);
  const [conversations, setConversations] = useState<ConversationSummary[]>([]);
  const [overrides, setOverrides] =
    useState<Record<string, Override>>(loadOverrides);
  const [inputQuery, setInputQuery] = useState("");
  const [isGenerating, setIsGenerating] = useState(false);

  const [searchLogs, setSearchLogs] = useState<SearchLog[]>([]);
  const [selectedLog, setSelectedLog] = useState<SearchLog | null>(null);
  const [isLogDetailLoading, setIsLogDetailLoading] = useState(false);
  const [isLogsLoading, setIsLogsLoading] = useState(false);

  const [renameTarget, setRenameTarget] = useState<ConversationSummary | null>(
    null,
  );
  const [renameValue, setRenameValue] = useState("");
  const [deleteConvTarget, setDeleteConvTarget] =
    useState<ConversationSummary | null>(null);
  const [deleteDocTarget, setDeleteDocTarget] = useState<DocumentItem | null>(
    null,
  );

  const handleEnterWorkspace = () => {
    persistWelcomeEntered();
    setEntered(true);
  };

  const setCurrentConversation = (id: string | null) => {
    activeConvRef.current = id;
    setActiveConvId(id);
    persistConvId(id);
  };

  const startNewConversation = () => {
    setCurrentConversation(null);
    setMessages([WELCOME_MESSAGE]);
    setDocuments([]);
    setView("chat");
    setSidebarOpen(false);
  };

  const handleLogout = () => {
    clearWelcomeEntered();
    startNewConversation();
    setEntered(false);
  };

  const handleToggleArchiveConversation = (conv: ConversationSummary) => {
    const nextArchived = !conv.archived;
    void patchConversation(conv.id, { archived: nextArchived });
    if (nextArchived && activeConvRef.current === conv.id) {
      startNewConversation();
    }
    toast.success(
      nextArchived ? "Keskustelu arkistoitu" : "Keskustelu palautettu",
    );
  };

  const fetchModels = async () => {
    try {
      const res = await fetch("/api/models");
      if (!res.ok) return;
      const data: { default_model?: string; models?: string[] } =
        await res.json();
      const list = Array.isArray(data.models) ? data.models : [];
      setAvailableModels(list);

      setSelectedModel((prev) => {
        if (prev && list.includes(prev)) return prev;
        const fallback = data.default_model || list[0] || "";
        saveModelToStorage(fallback);
        return fallback;
      });
    } catch (e) {
      console.error("Failed to fetch models:", e);
    }
  };

  const handleSelectModel = async (model: string) => {
    if (!model || isSwitchingModel || isGenerating) return;

    const toastId = toast.loading(`Ladataan mallia ${model}...`);
    setIsSwitchingModel(true);

    try {
      const res = await fetch("/api/models/select", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ model, unload_existing: true }),
      });

      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err.detail || `HTTP ${res.status}`);
      }

      setSelectedModel(model);
      saveModelToStorage(model);
      await Promise.all([fetchModels(), fetchHealth()]);
      toast.success(`Malli vaihdettu: ${model}`, { id: toastId });
    } catch (e: any) {
      console.error("Failed to switch model:", e);
      await fetchModels();
      toast.error(`Mallin vaihto epäonnistui: ${e?.message || "tuntematon virhe"}`, {
        id: toastId,
      });
    } finally {
      setIsSwitchingModel(false);
    }
  };

  const fetchDocuments = async (cid: string | null = activeConvRef.current) => {
    if (!cid) return;
    try {
      const res = await fetch(
        `/api/conversations/${encodeURIComponent(cid)}/documents`,
      );
      if (res.ok && activeConvRef.current === cid)
        setDocuments(await res.json());
    } catch (e) {
      console.error("Failed to fetch documents:", e);
    }
  };

  const fetchConversations = async () => {
    try {
      const res = await fetch("/api/conversations");
      if (res.ok) setConversations(await res.json());
    } catch (e) {
      console.error("Failed to fetch conversations:", e);
    }
  };

  const ensureConversation = async (): Promise<string> => {
    if (activeConvRef.current) return activeConvRef.current;
    const res = await fetch("/api/conversations", { method: "POST" });
    if (!res.ok) throw new Error("Keskustelun luonti epäonnistui");
    const conv: ConversationSummary = await res.json();
    setCurrentConversation(conv.id);
    fetchConversations();
    return conv.id;
  };

  const selectConversation = async (id: string): Promise<boolean> => {
    try {
      const res = await fetch(`/api/conversations/${encodeURIComponent(id)}`);
      if (!res.ok) {
        if (res.status === 404 && activeConvRef.current === id) {
          setCurrentConversation(null);
        }
        return false;
      }
      const conv: { messages: Message[]; documents: DocumentItem[] } =
        await res.json();
      setCurrentConversation(id);
      setMessages([
        WELCOME_MESSAGE,
        ...(conv.messages || []).map((m) => ({ ...m, isStreaming: false })),
      ]);
      setDocuments(conv.documents || []);
      setView("chat");
      setSidebarOpen(false);
      return true;
    } catch (e) {
      console.error("Failed to open conversation:", e);
      return false;
    }
  };

  const saveOverrides = (next: Record<string, Override>) => {
    setOverrides(next);
    try {
      localStorage.setItem(OVERRIDE_KEY, JSON.stringify(next));
    } catch {
      /* storage unavailable */
    }
  };

  const patchConversation = async (id: string, patch: Override) => {
    saveOverrides({ ...overrides, [id]: { ...overrides[id], ...patch } });
    try {
      const res = await fetch(`/api/conversations/${encodeURIComponent(id)}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(patch),
      });
      if (res.ok) {
        const rest = { ...(overrides[id] || {}) } as Override;
        Object.keys(patch).forEach((k) => delete rest[k as keyof Override]);
        const next = { ...overrides, [id]: rest };
        if (!Object.keys(rest).length) delete next[id];
        saveOverrides(next);
        fetchConversations();
      }
    } catch {
      /* keep the local override */
    }
  };

  const convs = useMemo(
    () =>
      conversations
        .map((c) => ({ ...c, ...overrides[c.id] }))
        .sort((a, b) => b.updated_at - a.updated_at),
    [conversations, overrides],
  );
  const activeConvs = useMemo(
    () => convs.filter((c) => !c.archived),
    [convs],
  );
  const archivedConvs = useMemo(
    () => convs.filter((c) => Boolean(c.archived)),
    [convs],
  );
  const pinned = activeConvs.filter((c) => c.pinned);
  const grouped = useMemo(() => {
    const out: { label: string; items: ConversationSummary[] }[] = [];
    activeConvs
      .filter((c) => !c.pinned)
      .forEach((c) => {
        const label = groupLabel(c.updated_at);
        const g = out.find((x) => x.label === label);
        g ? g.items.push(c) : out.push({ label, items: [c] });
      });
    return out;
  }, [activeConvs]);

  const confirmRename = () => {
    const title = renameValue.trim();
    if (renameTarget && title && title !== renameTarget.title) {
      patchConversation(renameTarget.id, { title });
      toast.success("Nimi päivitetty");
    }
    setRenameTarget(null);
  };

  const confirmDeleteConversation = async () => {
    const target = deleteConvTarget;
    setDeleteConvTarget(null);
    if (!target) return;
    try {
      const res = await fetch(
        `/api/conversations/${encodeURIComponent(target.id)}`,
        {
          method: "DELETE",
        },
      );
      if (!res.ok) throw new Error();
      if (activeConvRef.current === target.id) startNewConversation();
      const { [target.id]: _, ...rest } = overrides;
      saveOverrides(rest);
      fetchConversations();
      toast.success("Keskustelu poistettu");
    } catch {
      toast.error("Keskustelun poisto epäonnistui");
    }
  };

  const confirmDeleteDocument = async () => {
    const target = deleteDocTarget;
    setDeleteDocTarget(null);
    if (!target) return;
    const docId = target.id || target.doc_id || "";
    try {
      const res = await fetch(`/api/documents/${docId}`, { method: "DELETE" });
      if (!res.ok) throw new Error();
      setDocuments((prev) => prev.filter((d) => (d.id || d.doc_id) !== docId));
      fetchConversations();
    } catch {
      toast.error("Liitteen poisto epäonnistui");
    }
  };

  const fetchHealth = async () => {
    try {
      const res = await fetch("/api/health");
      if (res.ok) setHealth(await res.json());
    } catch (e) {
      console.error("Failed to fetch health status:", e);
    }
  };

  const handleRefreshHealth = () => {
    void fetchHealth();
    void fetchModels();
  };

  const fetchLogs = async () => {
    setIsLogsLoading(true);
    try {
      const res = await fetch("/api/admin/search-logs");
      if (res.ok) setSearchLogs((await res.json()).reverse());
    } catch (e) {
      console.error("Failed to fetch search logs:", e);
    } finally {
      setIsLogsLoading(false);
    }
  };

  const openLog = async (id: string) => {
    setIsLogDetailLoading(true);
    try {
      const res = await fetch(
        `/api/admin/search-logs/${encodeURIComponent(id)}`,
      );
      if (res.ok) setSelectedLog(await res.json());
    } catch (e) {
      console.error("Failed to fetch log detail:", e);
    } finally {
      setIsLogDetailLoading(false);
    }
  };

  const openLogConversation = async (log: SearchLog) => {
    if (
      log.conversation_id &&
      (await selectConversation(log.conversation_id))
    ) {
      setSelectedLog(null);
    } else {
      toast.error("Keskustelua ei löydy enää, se on voitu poistaa.");
    }
  };

  useEffect(() => {
    if (!entered) return;
    fetchHealth();
    fetchModels();
    fetchConversations();
    const savedId = readPersistedConvId();
    if (savedId) {
      void selectConversation(savedId).then((ok) => {
        if (!ok) persistConvId(null);
      });
    }
  }, [entered]);

  useEffect(() => {
    if (!entered || !activeConvId) return;
    fetchDocuments(activeConvId);
    const interval = setInterval(() => fetchDocuments(activeConvId), 4000);
    return () => clearInterval(interval);
  }, [entered, activeConvId]);

  useEffect(() => {
    if (entered && view === "admin") fetchLogs();
  }, [entered, view]);

  const sidebarHealth = useMemo(() => {
    const activeName = selectedModel || health?.llm || "";
    if (!health && !activeName) return null;
    return {
      ...(health || {}),
      ...(activeName ? { llm: activeName } : {}),
    } as HealthStatus;
  }, [health, selectedModel]);

  if (!entered) {
    return (
      <WelcomeScreen
        accessCode={ACCESS_CODE}
        onEnter={handleEnterWorkspace}
      />
    );
  }

  const uploadFiles = async (files: File[]) => {
    const pdfs = files.filter((f) => f.name.toLowerCase().endsWith(".pdf"));
    if (pdfs.length !== files.length)
      toast.error("Vain PDF-tiedostot ovat sallittuja.");
    if (!pdfs.length) return;

    setUploadingCount((n) => n + pdfs.length);
    let cid: string;
    try {
      cid = await ensureConversation();
    } catch {
      toast.error("Keskustelun luonti epäonnistui");
      setUploadingCount((n) => n - pdfs.length);
      return;
    }
    for (const file of pdfs) {
      const formData = new FormData();
      formData.append("file", file);
      try {
        const res = await fetch(
          `/api/conversations/${encodeURIComponent(cid)}/documents`,
          {
            method: "POST",
            body: formData,
          },
        );
        if (res.ok) {
          await Promise.all([fetchDocuments(cid), fetchConversations()]);
        } else {
          const err = await res.json().catch(() => ({}));
          toast.error(`${file.name}: ${err.detail || "lataus epäonnistui"}`);
        }
      } catch {
        toast.error(`${file.name}: yhteys palvelimeen epäonnistui`);
      } finally {
        setUploadingCount((n) => n - 1);
      }
    }
  };

  const handleSendQuery = async (queryText?: string) => {
    const textToSend = (queryText ?? inputQuery).trim();
    if (!textToSend || isGenerating || isSwitchingModel) return;

    let cid: string;
    try {
      cid = await ensureConversation();
    } catch {
      toast.error("Keskustelun luonti epäonnistui");
      return;
    }

    const userMsgId = Date.now().toString();
    const assistantMsgId = (Date.now() + 1).toString();
    const patch = (fn: (m: Message) => Message) =>
      setMessages((prev) =>
        prev.map((m) => (m.id === assistantMsgId ? fn(m) : m)),
      );

    setMessages((prev) => [
      ...prev,
      { id: userMsgId, sender: "user", text: textToSend },
      {
        id: assistantMsgId,
        sender: "assistant",
        text: "",
        sources: [],
        followups: [],
        isStreaming: true,
      },
    ]);
    if (queryText === undefined) setInputQuery("");
    setIsGenerating(true);

    try {
      const response = await fetch("/api/query", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          question: textToSend,
          conversation_id: cid,
          ...(selectedModel ? { model: selectedModel } : {}),
        }),
      });
      if (!response.ok || !response.body)
        throw new Error("Palvelinvirhe pyyntöä käsiteltäessä.");

      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let buffer = "";

      while (true) {
        const { value, done } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const blocks = buffer.split("\n\n");
        buffer = blocks.pop() || "";

        for (const block of blocks) {
          if (!block.trim()) continue;
          const eventMatch = block.match(/^event:\s*(.+)$/m);
          const dataMatch = block.match(/^data:\s*(.+)$/m);
          if (!eventMatch || !dataMatch) continue;
          const eventType = eventMatch[1].trim();
          try {
            const data = JSON.parse(dataMatch[1].trim());
            if (eventType === "sources")
              patch((m) => ({ ...m, sources: data }));
            else if (eventType === "followups")
              patch((m) => ({
                ...m,
                followups: Array.isArray(data) ? data : [],
              }));
            else if (eventType === "token")
              patch((m) => ({ ...m, text: m.text + data }));
            else if (eventType === "done")
              patch((m) => ({
                ...m,
                isStreaming: false,
                retrieval_ms: data.retrieval_ms,
                total_ms: data.total_ms,
              }));
            else if (eventType === "error")
              patch((m) => ({
                ...m,
                text: m.text + `\n\n**Virhe:** ${data.message}`,
                isStreaming: false,
              }));
          } catch (err) {
            console.error("SSE parsing error:", err);
          }
        }
      }
    } catch (error: any) {
      patch((m) => ({
        ...m,
        text: `Yhteyttä palvelimeen ei saatu muodostettua. ${error.message}`,
        isStreaming: false,
      }));
    } finally {
      setIsGenerating(false);
      fetchConversations();
    }
  };

  const readyDocs = documents.filter((d) => d.status === "ready");
  const isSuggesting = readyDocs.some(
    (d) => d.suggestions_status === "pending",
  );
  const generatedPrompts: string[] = [];
  for (let i = 0; i < 3; i++) {
    for (const d of readyDocs) {
      const q = d.suggestions?.[i];
      if (q && generatedPrompts.length < 3 && !generatedPrompts.includes(q))
        generatedPrompts.push(q);
    }
  }
  const visibleMessages = messages.filter((m) => m.id !== WELCOME_ID);
  const activeTitle = convs.find((c) => c.id === activeConvId)?.title;
  const suggestionList = readyDocs.length
    ? [...generatedPrompts, SUMMARY_PROMPT]
    : [];

  return (
    <div
      className="flex h-screen w-screen overflow-hidden bg-[#050507] text-zinc-100 antialiased selection:bg-white/20 selection:text-white"
      style={{ fontFamily: "'Inter Variable', Inter, system-ui, sans-serif" }}
    >
      <Toaster
        theme="dark"
        position="bottom-right"
        toastOptions={{
          style: {
            background: "#0d0f14",
            border: "1px solid rgba(255,255,255,0.14)",
            color: "#f4f4f5",
            fontSize: 13,
          },
        }}
      />

      <Sidebar
        open={sidebarOpen}
        collapsed={sidebarCollapsed}
        onClose={() => setSidebarOpen(false)}
        onToggleCollapse={() => setSidebarCollapsed((c) => !c)}
        view={view}
        onChangeView={setView}
        pinned={pinned}
        grouped={grouped}
        archived={archivedConvs}
        showArchived={showArchived}
        onToggleShowArchived={() => setShowArchived((prev) => !prev)}
        onToggleArchive={handleToggleArchiveConversation}
        convsCount={activeConvs.length}
        activeConvId={activeConvId}
        isGenerating={isGenerating || isSwitchingModel}
        health={sidebarHealth}
        onLogout={handleLogout}
        onNewConversation={startNewConversation}
        onSelectConversation={selectConversation}
        onPatchConversation={patchConversation}
        onRequestRename={(conv) => {
          setRenameValue(conv.title);
          setRenameTarget(conv);
        }}
        onRequestDelete={setDeleteConvTarget}
        onRefreshHealth={handleRefreshHealth}
      />

      <main className="relative flex min-w-0 flex-1 flex-col bg-[#050507]">
        <header className="relative flex h-12 shrink-0 items-center gap-3 border-b border-white/[0.08] bg-[#06070a]/90 px-4">
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-x-0 top-0 h-full bg-[radial-gradient(ellipse_65%_100%_at_50%_0%,rgba(255,255,255,0.045),transparent_75%)]"
          />
          <button
            type="button"
            onClick={() => setSidebarOpen(true)}
            aria-label="Avaa valikko"
            className="relative grid h-8 w-8 place-items-center rounded-lg text-zinc-400 transition-colors hover:bg-white/[0.08] hover:text-white md:hidden"
          >
            <PanelLeft className="h-4 w-4" />
          </button>
          {sidebarCollapsed && (
            <button
              type="button"
              onClick={() => setSidebarCollapsed(false)}
              aria-label="Näytä sivupalkki"
              title="Näytä sivupalkki"
              className="relative grid h-8 w-8 place-items-center rounded-lg text-zinc-400 transition-colors hover:bg-white/[0.08] hover:text-white"
            >
              <PanelLeftOpen className="h-4 w-4" />
            </button>
          )}
          <p className="relative truncate text-[13px] font-medium text-zinc-300">
            {view === "admin" ? "Hakulokit" : activeTitle || ""}
          </p>
        </header>

        {view === "chat" && (
          <ChatView
            messages={visibleMessages}
            readyDocs={readyDocs}
            suggestionList={suggestionList}
            isSuggesting={isSuggesting}
            isGenerating={isGenerating || isSwitchingModel}
            onSendQuery={handleSendQuery}
            onDropFiles={uploadFiles}
          >
            <Composer
              uploadingCount={uploadingCount}
              inputQuery={inputQuery}
              isGenerating={isGenerating || isSwitchingModel}
              models={availableModels}
              selectedModel={selectedModel}
              onSelectModel={handleSelectModel}
              onChangeQuery={setInputQuery}
              onSendQuery={() => handleSendQuery()}
              onUploadFiles={uploadFiles}
            />
          </ChatView>
        )}

        {view === "admin" && (
          <AdminLogsView
            searchLogs={searchLogs}
            isLogsLoading={isLogsLoading}
            onRefresh={fetchLogs}
            onSelectLog={openLog}
          />
        )}
      </main>

      {view === "chat" && (
        <RightSidebar
          documents={documents}
          uploadingCount={uploadingCount}
          disabled={isGenerating || isSwitchingModel}
          onUploadFiles={uploadFiles}
          onRequestDeleteDoc={setDeleteDocTarget}
        />
      )}

      <AppModals
        renameTarget={renameTarget}
        renameValue={renameValue}
        onChangeRenameValue={setRenameValue}
        onCloseRename={() => setRenameTarget(null)}
        onConfirmRename={confirmRename}
        deleteConvTarget={deleteConvTarget}
        onCloseDeleteConv={() => setDeleteConvTarget(null)}
        onConfirmDeleteConv={confirmDeleteConversation}
        deleteDocTarget={deleteDocTarget}
        onCloseDeleteDoc={() => setDeleteDocTarget(null)}
        onConfirmDeleteDoc={confirmDeleteDocument}
        selectedLog={selectedLog}
        isLogDetailLoading={isLogDetailLoading}
        onCloseLog={() => setSelectedLog(null)}
        onOpenLogConversation={openLogConversation}
      />
    </div>
  );
}