import { useEffect, useRef, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import {
  ArrowDown,
  ArrowUpRight,
  ChevronRight,
  CornerDownRight,
  Loader2,
  Plus,
  X,
} from "lucide-react";
import type { DocumentItem, Message } from "../types/rag";
import { cx, Markdown } from "./ui/Primitives";

interface ChatViewProps {
  messages: Message[];
  readyDocs: DocumentItem[];
  suggestionList: string[];
  isSuggesting: boolean;
  isGenerating: boolean;
  onSendQuery: (queryText?: string) => void;
  onDropFiles: (files: File[]) => void;
  children?: React.ReactNode;
}

const BOTTOM_THRESHOLD = 96;
const EASE_OUT: [number, number, number, number] = [0.22, 1, 0.36, 1];

const GENERAL_STARTER_QUESTION =
  "Mikä on aineiston pääaihe ja keskeisimmät teemat?";

const EXTRA_GENERAL_QUESTIONS = [
  "Mitkä ovat tärkeimmät käsitteet, määritelmät ja pääkohdat?",
  "Mitkä ovat keskeisimmät käytännön ohjeet, säännöt tai poikkeukset?",
  "Millaisia yhteenvetoja tai vertailuja aineistosta voidaan tehdä?",
];

function hasFilesDragged(e: React.DragEvent): boolean {
  return Array.from(e.dataTransfer?.types ?? []).includes("Files");
}

function getMessageFollowups(msg: Message, readyDocs: DocumentItem[]): string[] {
  if (msg.followups && msg.followups.length > 0) {
    return msg.followups.slice(0, 3);
  }
  const items: string[] = [];
  for (const d of readyDocs) {
    for (const s of d.suggestions || []) {
      if (s && !items.includes(s) && s.toLowerCase() !== msg.text.toLowerCase()) {
        items.push(s);
        if (items.length >= 3) break;
      }
    }
    if (items.length >= 3) break;
  }
  return items.slice(0, 3);
}

export function ChatView({
  messages,
  readyDocs,
  suggestionList,
  isSuggesting,
  isGenerating,
  onSendQuery,
  onDropFiles,
  children,
}: ChatViewProps) {
  const [isDragging, setIsDragging] = useState(false);
  const [expandedSources, setExpandedSources] = useState<Record<string, boolean>>({});
  const [expandedExtraQuestions, setExpandedExtraQuestions] = useState<Record<string, boolean>>({});
  const [highlightedSource, setHighlightedSource] = useState<{
    msgId: string;
    num: number;
  } | null>(null);
  const [showScrollToBottom, setShowScrollToBottom] = useState(false);

  const dragDepthRef = useRef(0);
  const scrollContainerRef = useRef<HTMLDivElement>(null);
  const chatBottomRef = useRef<HTMLDivElement>(null);
  const sourceCardRefs = useRef<Record<string, HTMLDivElement | null>>({});

  // Pidämme kiinni pohjasta vain, jos käyttäjä ei ole vierittänyt pois pohjalta
  const shouldStickToBottomRef = useRef(true);
  const lastScrollTopRef = useRef(0);
  const prevMsgCountRef = useRef(messages.length);
  const prevIsEmptyRef = useRef(messages.length === 0);

  const isEmpty = messages.length === 0;

  const combinedEmptySuggestions = Array.from(
    new Set([
      ...suggestionList.filter((q) => Boolean(q?.trim())),
      GENERAL_STARTER_QUESTION,
    ])
  );

  const closeDropOverlay = () => {
    dragDepthRef.current = 0;
    setIsDragging(false);
  };

  useEffect(() => {
    const onWindowDragEnd = () => closeDropOverlay();
    const onWindowDrop = () => closeDropOverlay();
    window.addEventListener("dragend", onWindowDragEnd);
    window.addEventListener("drop", onWindowDrop);
    return () => {
      window.removeEventListener("dragend", onWindowDragEnd);
      window.removeEventListener("drop", onWindowDrop);
    };
  }, []);

  const syncScrollLockFromPosition = () => {
    const el = scrollContainerRef.current;
    if (!el) return;

    const currentTop = el.scrollTop;
    const distanceFromBottom = el.scrollHeight - currentTop - el.clientHeight;
    const hasOverflow = el.scrollHeight > el.clientHeight + 40;

    // Jos käyttäjä siirtyi selvästi ylöspäin, irrotetaan pohjalukitus heti
    if (currentTop < lastScrollTopRef.current - 2 && distanceFromBottom > BOTTOM_THRESHOLD) {
      shouldStickToBottomRef.current = false;
    } else if (distanceFromBottom <= BOTTOM_THRESHOLD) {
      shouldStickToBottomRef.current = true;
    } else if (distanceFromBottom > BOTTOM_THRESHOLD) {
      shouldStickToBottomRef.current = false;
    }

    lastScrollTopRef.current = currentTop;
    setShowScrollToBottom(!shouldStickToBottomRef.current && hasOverflow);
  };

  const handleUserScrollIntent = (deltaY?: number) => {
    const el = scrollContainerRef.current;
    if (!el) return;

    // Kun käyttäjä rullaa ylöspäin tai koskettaa näyttöä, estä heti pohjalle vetäminen
    if (deltaY === undefined || deltaY < 0) {
      shouldStickToBottomRef.current = false;
      if (el.scrollHeight > el.clientHeight + 40) {
        setShowScrollToBottom(true);
      }
    }
  };

  const scrollToBottom = (behavior: ScrollBehavior = "smooth") => {
    shouldStickToBottomRef.current = true;
    setShowScrollToBottom(false);
    const el = scrollContainerRef.current;
    if (el) {
      el.scrollTo({
        top: el.scrollHeight,
        behavior,
      });
      lastScrollTopRef.current = el.scrollHeight;
    } else {
      chatBottomRef.current?.scrollIntoView({ behavior });
    }
  };

  const handleCitationClick = (msgId: string, sourceNumber: number) => {
    shouldStickToBottomRef.current = false;
    setShowScrollToBottom(true);
    setExpandedSources((prev) => ({ ...prev, [msgId]: true }));
    setHighlightedSource({ msgId, num: sourceNumber });

    requestAnimationFrame(() => {
      setTimeout(() => {
        const el = sourceCardRefs.current[`${msgId}-${sourceNumber}`];
        el?.scrollIntoView({ behavior: "smooth", block: "nearest" });
      }, 120);
    });

    setTimeout(() => {
      setHighlightedSource((prev) =>
        prev?.msgId === msgId && prev?.num === sourceNumber ? null : prev
      );
    }, 2200);
  };

  const toggleExtraQuestions = (msgId: string) => {
    setExpandedExtraQuestions((prev) => ({
      ...prev,
      [msgId]: !prev[msgId],
    }));
  };

  useEffect(() => {
    if (prevIsEmptyRef.current !== isEmpty) {
      prevIsEmptyRef.current = isEmpty;
      setExpandedSources({});
      setExpandedExtraQuestions({});
      setHighlightedSource(null);
      shouldStickToBottomRef.current = true;
      lastScrollTopRef.current = 0;
      setShowScrollToBottom(false);
    }
  }, [isEmpty]);

  useEffect(() => {
    const addedNewMessage = messages.length > prevMsgCountRef.current;
    prevMsgCountRef.current = messages.length;

    if (addedNewMessage) {
      const lastMsg = messages[messages.length - 1];
      // Kun käyttäjä lähettää uuden kysymyksen, palaamme pohjalle
      if (lastMsg?.sender === "user" || messages.length === 1) {
        shouldStickToBottomRef.current = true;
      }
    }

    const el = scrollContainerRef.current;
    if (!el) return;

    if (shouldStickToBottomRef.current) {
      el.scrollTop = el.scrollHeight;
      lastScrollTopRef.current = el.scrollHeight;
      setShowScrollToBottom(false);
    } else if (el.scrollHeight > el.clientHeight + 40) {
      setShowScrollToBottom(true);
    }
  }, [messages, isGenerating]);

  return (
    <div
      className="relative flex min-h-0 flex-1 flex-col bg-[#050507] text-zinc-100"
      onDragEnter={(e) => {
        if (!hasFilesDragged(e)) return;
        e.preventDefault();
        dragDepthRef.current += 1;
        setIsDragging(true);
      }}
      onDragOver={(e) => {
        if (!hasFilesDragged(e)) return;
        e.preventDefault();
        if (!isDragging) setIsDragging(true);
      }}
      onDragLeave={(e) => {
        if (!hasFilesDragged(e)) return;
        e.preventDefault();
        dragDepthRef.current = Math.max(0, dragDepthRef.current - 1);
        if (dragDepthRef.current === 0) {
          setIsDragging(false);
        }
      }}
      onDrop={(e) => {
        e.preventDefault();
        const droppedFiles = Array.from(e.dataTransfer?.files ?? []);
        closeDropOverlay();
        if (droppedFiles.length > 0) {
          onDropFiles(droppedFiles);
        }
      }}
    >
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_75%_45%_at_50%_-5%,rgba(255,255,255,0.07),transparent_70%)]"
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 opacity-60 bg-[linear-gradient(125deg,transparent_25%,rgba(255,255,255,0.025)_48%,transparent_72%)]"
      />

      <AnimatePresence>
        {isDragging && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.5, ease: EASE_OUT }}
            className="absolute inset-3 z-20 grid place-items-center rounded-2xl border border-dashed border-white/40 bg-[#050507]/95 text-sm font-medium text-white backdrop-blur-sm"
          >
            <button
              type="button"
              onClick={closeDropOverlay}
              aria-label="Sulje pudotusnäkymä"
              title="Sulje"
              className="absolute right-3 top-3 grid h-8 w-8 place-items-center rounded-lg border border-white/[0.15] bg-[#0d0f14] text-zinc-300 transition-colors hover:border-white/30 hover:bg-white/[0.1] hover:text-white"
            >
              <X className="h-4 w-4" />
            </button>
            <span>Pudota PDF liitteeksi keskusteluun</span>
          </motion.div>
        )}
      </AnimatePresence>

      <div
        ref={scrollContainerRef}
        onScroll={syncScrollLockFromPosition}
        onWheel={(e) => handleUserScrollIntent(e.deltaY)}
        onTouchStart={() => handleUserScrollIntent()}
        onTouchMove={() => handleUserScrollIntent()}
        className="relative min-h-0 flex-1 overflow-y-auto [scrollbar-color:rgba(255,255,255,0.18)_transparent] [scrollbar-width:thin]"
      >
        {isEmpty ? (
          <div className="mx-auto flex h-full max-w-2xl flex-col justify-center px-6 pb-24">
            <motion.div
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.34, ease: EASE_OUT }}
              className="mb-4 inline-flex w-fit items-center gap-1.5 rounded-full border border-white/[0.14] bg-white/[0.04] px-3 py-1 text-[11px] font-medium tracking-wide text-zinc-200"
            >
              <span>RAG Workspace</span>
              <ArrowUpRight className="h-3 w-3 text-zinc-400" />
            </motion.div>

            <motion.h1
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.42, delay: 0.06, ease: EASE_OUT }}
              className="font-display text-[42px] font-normal leading-[1.08] tracking-[-0.015em] text-white sm:text-[48px]"
            >
              Mitä haluat tietää dokumenteistasi?
            </motion.h1>

            <motion.p
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.4, delay: 0.12, ease: EASE_OUT }}
              className="mt-3 max-w-xl text-sm leading-6 text-zinc-400"
            >
              {readyDocs.length
                ? `${readyDocs.length} liitettä mukana keskustelussa. Kysy mitä tahansa tai valitse ehdotus.`
                : "Liitä PDF klipsistä, pudota se tähän tai hallinnoi liitteitä oikeasta palkista."}
            </motion.p>

            {(combinedEmptySuggestions.length > 0 || isSuggesting) && (
              <motion.div
                initial={{ opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.42, delay: 0.18, ease: EASE_OUT }}
                className="mt-8 divide-y divide-white/[0.08] overflow-hidden rounded-xl border border-white/[0.13] bg-[#0d0f14]/95 shadow-[0_20px_50px_-20px_rgba(0,0,0,0.95)]"
              >
                {combinedEmptySuggestions.map((q, i) => (
                  <motion.button
                    key={q}
                    type="button"
                    initial={{ opacity: 0, y: 6 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{
                      duration: 0.28,
                      delay: 0.22 + i * 0.05,
                      ease: EASE_OUT,
                    }}
                    onClick={() => onSendQuery(q)}
                    disabled={isGenerating}
                    className="group flex w-full items-center justify-between gap-3 px-4 py-3.5 text-left text-[13.5px] text-zinc-200 transition-colors hover:bg-white/[0.06] hover:text-white disabled:opacity-50 sm:text-sm"
                  >
                    <span>{q}</span>
                    <ChevronRight className="h-3.5 w-3.5 shrink-0 text-zinc-500 transition-transform group-hover:translate-x-0.5 group-hover:text-white" />
                  </motion.button>
                ))}
                {isSuggesting && (
                  <motion.div
                    initial={{ opacity: 0 }}
                    animate={{ opacity: 1 }}
                    transition={{ duration: 0.25 }}
                    className="flex items-center gap-2 px-4 py-3.5 text-[13.5px] text-zinc-400 sm:text-sm"
                  >
                    <Loader2 className="h-3.5 w-3.5 animate-spin text-zinc-300" />
                    Luodaan ehdotuksia
                  </motion.div>
                )}
              </motion.div>
            )}
          </div>
        ) : (
          <div className="mx-auto max-w-3xl space-y-8 px-6 pb-10 pt-5">
            {messages.map((msg) => {
              const followups =
                msg.sender === "assistant" && !msg.isStreaming && msg.text
                  ? getMessageFollowups(msg, readyDocs)
                  : [];
              const extraVisible = Boolean(expandedExtraQuestions[msg.id]);
              const filteredExtraQuestions = EXTRA_GENERAL_QUESTIONS.filter(
                (eq) => !followups.some((fq) => fq.toLowerCase() === eq.toLowerCase())
              );
              const elapsedMs = msg.answer_ms ?? msg.total_ms;

              return (
                <motion.div
                  key={msg.id}
                  initial={{ opacity: 0, y: 8 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ duration: 0.26, ease: EASE_OUT }}
                  className={cx("flex", msg.sender === "user" && "justify-end")}
                >
                  {msg.sender === "user" ? (
                    <div className="max-w-[85%] whitespace-pre-wrap rounded-2xl border border-white/[0.16] bg-[#14171f] px-4 py-2.5 text-[15px] leading-6 text-white shadow-[0_8px_24px_-12px_rgba(0,0,0,0.9)]">
                      {msg.text}
                    </div>
                  ) : (
                    <div className="min-w-0 flex-1">
                      {msg.text ? (
                        <Markdown
                          onCitationClick={(num) => handleCitationClick(msg.id, num)}
                        >
                          {msg.text}
                        </Markdown>
                      ) : msg.isStreaming ? (
                        <div className="flex items-center gap-1.5 py-2">
                          {[0, 1, 2].map((i) => (
                            <motion.span
                              key={i}
                              className="h-1.5 w-1.5 rounded-full bg-zinc-300"
                              animate={{ opacity: [0.25, 1, 0.25] }}
                              transition={{
                                duration: 1.2,
                                repeat: Infinity,
                                delay: i * 0.2,
                              }}
                            />
                          ))}
                        </div>
                      ) : null}

                      {msg.sources && msg.sources.length > 0 && (
                        <div className="mt-3.5">
                          <button
                            type="button"
                            onClick={() =>
                              setExpandedSources((p) => ({ ...p, [msg.id]: !p[msg.id] }))
                            }
                            className="flex items-center gap-1.5 rounded-md py-0.5 text-[13px] font-medium text-zinc-400 transition-colors hover:text-white"
                          >
                            <ChevronRight
                              className={cx(
                                "h-3.5 w-3.5 transition-transform",
                                expandedSources[msg.id] && "rotate-90 text-white"
                              )}
                            />
                            {msg.sources.length} lähdettä
                            {elapsedMs
                              ? `, ${(elapsedMs / 1000).toFixed(1).replace(".", ",")} s`
                              : ""}
                          </button>

                          <AnimatePresence initial={false}>
                            {expandedSources[msg.id] && (
                              <motion.div
                                initial={{ height: 0, opacity: 0 }}
                                animate={{ height: "auto", opacity: 1 }}
                                exit={{ height: 0, opacity: 0 }}
                                transition={{ duration: 0.2, ease: EASE_OUT }}
                                className="overflow-hidden"
                              >
                                <div className="mt-2.5 grid gap-2 sm:grid-cols-2">
                                  {msg.sources.map((src) => {
                                    const isHighlighted =
                                      highlightedSource?.msgId === msg.id &&
                                      highlightedSource?.num === src.n;

                                    return (
                                      <div
                                        key={src.n}
                                        ref={(el) => {
                                          sourceCardRefs.current[`${msg.id}-${src.n}`] = el;
                                        }}
                                        className={cx(
                                          "rounded-xl border p-3 text-xs transition-all duration-300",
                                          isHighlighted
                                            ? "border-white/50 bg-white/[0.1] shadow-[0_0_0_1px_rgba(255,255,255,0.22)]"
                                            : "border-white/[0.12] bg-[#0d0f14] hover:border-white/[0.22]"
                                        )}
                                      >
                                        <div className="flex items-center gap-2">
                                          <span
                                            className={cx(
                                              "grid h-4 w-4 shrink-0 place-items-center rounded text-[10px] font-semibold transition-colors",
                                              isHighlighted
                                                ? "bg-white text-black"
                                                : "bg-white/[0.12] text-white"
                                            )}
                                          >
                                            {src.n}
                                          </span>
                                          <span
                                            className="truncate font-medium text-white"
                                            title={src.source}
                                          >
                                            {src.source}
                                          </span>
                                          {src.page && (
                                            <span className="shrink-0 text-zinc-500">
                                              s. {src.page}
                                            </span>
                                          )}
                                          <span className="ml-auto shrink-0 tabular-nums text-zinc-400">
                                            {(src.score * 100).toFixed(0)} %
                                          </span>
                                        </div>
                                        <p className="mt-2 line-clamp-3 leading-5 text-zinc-400">
                                          {src.snippet}
                                        </p>
                                      </div>
                                    );
                                  })}
                                </div>
                              </motion.div>
                            )}
                          </AnimatePresence>
                        </div>
                      )}

                      {followups.length > 0 && (
                        <motion.div
                          initial={{ opacity: 0, y: 6 }}
                          animate={{ opacity: 1, y: 0 }}
                          transition={{ duration: 0.28, delay: 0.06, ease: EASE_OUT }}
                          className="mt-4 space-y-2"
                        >
                          <div className="flex flex-wrap gap-2">
                            {followups.map((q, idx) => (
                              <button
                                key={idx}
                                type="button"
                                onClick={() => onSendQuery(q)}
                                disabled={isGenerating}
                                className="inline-flex items-center gap-2 rounded-lg border border-white/[0.13] bg-[#0d0f14] px-3.5 py-2 text-left text-[13.5px] leading-5 text-zinc-200 transition-colors hover:border-white/[0.26] hover:bg-white/[0.08] hover:text-white disabled:opacity-40 sm:text-sm"
                              >
                                <CornerDownRight className="h-3.5 w-3.5 shrink-0 text-zinc-400" />
                                <span>{q}</span>
                              </button>
                            ))}

                            {filteredExtraQuestions.length > 0 && (
                              <button
                                type="button"
                                onClick={() => toggleExtraQuestions(msg.id)}
                                disabled={isGenerating}
                                className={cx(
                                  "inline-flex items-center gap-1.5 rounded-lg border px-3.5 py-2 text-left text-[13.5px] font-medium leading-5 transition-colors disabled:opacity-40 sm:text-sm",
                                  extraVisible
                                    ? "border-white/30 bg-white/[0.1] text-white"
                                    : "border-dashed border-white/[0.22] bg-[#0d0f14]/70 text-zinc-300 hover:border-white/35 hover:bg-white/[0.07] hover:text-white"
                                )}
                              >
                                <Plus className="h-3.5 w-3.5 shrink-0 text-zinc-300" />
                                <span>+ Lisää kysymyksiä</span>
                              </button>
                            )}
                          </div>

                          <AnimatePresence initial={false}>
                            {extraVisible && filteredExtraQuestions.length > 0 && (
                              <motion.div
                                initial={{ height: 0, opacity: 0 }}
                                animate={{ height: "auto", opacity: 1 }}
                                exit={{ height: 0, opacity: 0 }}
                                transition={{ duration: 0.2, ease: EASE_OUT }}
                                className="overflow-hidden"
                              >
                                <div className="flex flex-wrap gap-2 pt-1">
                                  {filteredExtraQuestions.map((q, idx) => (
                                    <button
                                      key={idx}
                                      type="button"
                                      onClick={() => onSendQuery(q)}
                                      disabled={isGenerating}
                                      className="inline-flex items-center gap-2 rounded-lg border border-white/[0.11] bg-[#0a0c10] px-3.5 py-2 text-left text-[13.5px] leading-5 text-zinc-300 transition-colors hover:border-white/[0.24] hover:bg-white/[0.07] hover:text-white disabled:opacity-40 sm:text-sm"
                                    >
                                      <CornerDownRight className="h-3.5 w-3.5 shrink-0 text-zinc-500" />
                                      <span>{q}</span>
                                    </button>
                                  ))}
                                </div>
                              </motion.div>
                            )}
                          </AnimatePresence>
                        </motion.div>
                      )}
                    </div>
                  )}
                </motion.div>
              );
            })}
            <div ref={chatBottomRef} />
          </div>
        )}

        <AnimatePresence>
          {showScrollToBottom && !isEmpty && (
            <motion.button
              type="button"
              onClick={() => scrollToBottom("smooth")}
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: 8 }}
              transition={{ duration: 0.16, ease: EASE_OUT }}
              aria-label="Vieritä alas"
              className="sticky bottom-3 left-1/2 z-10 inline-flex -translate-x-1/2 items-center gap-1.5 rounded-full border border-white/[0.18] bg-[#11141c]/95 px-3.5 py-1.5 text-xs font-medium text-white shadow-lg backdrop-blur transition-colors hover:border-white/35 hover:bg-[#191d28]"
            >
              <ArrowDown className="h-3.5 w-3.5 text-zinc-200" />
              <span>Vieritä alas</span>
            </motion.button>
          )}
        </AnimatePresence>
      </div>

      {children}
    </div>
  );
}