import { useEffect, useRef, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { ArrowDown, ChevronRight, CornerDownRight, Loader2 } from "lucide-react";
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

const BOTTOM_THRESHOLD = 120;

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
  const [highlightedSource, setHighlightedSource] = useState<{
    msgId: string;
    num: number;
  } | null>(null);
  const [showScrollToBottom, setShowScrollToBottom] = useState(false);

  const scrollContainerRef = useRef<HTMLDivElement>(null);
  const chatBottomRef = useRef<HTMLDivElement>(null);
  const sourceCardRefs = useRef<Record<string, HTMLDivElement | null>>({});
  const shouldStickToBottomRef = useRef(true);
  const prevMsgCountRef = useRef(messages.length);
  const prevIsEmptyRef = useRef(messages.length === 0);

  const isEmpty = messages.length === 0;

  const updateScrollState = () => {
    const el = scrollContainerRef.current;
    if (!el) return;
    const distanceFromBottom = el.scrollHeight - el.scrollTop - el.clientHeight;
    const nearBottom = distanceFromBottom <= BOTTOM_THRESHOLD;
    shouldStickToBottomRef.current = nearBottom;
    setShowScrollToBottom(!nearBottom && el.scrollHeight > el.clientHeight + 40);
  };

  const handleUserScrollIntent = (deltaY?: number) => {
    const el = scrollContainerRef.current;
    if (!el) return;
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
    chatBottomRef.current?.scrollIntoView({ behavior });
  };

  const handleCitationClick = (msgId: string, sourceNumber: number) => {
    shouldStickToBottomRef.current = false;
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
    }, 2000);
  };

  useEffect(() => {
    if (prevIsEmptyRef.current !== isEmpty) {
      prevIsEmptyRef.current = isEmpty;
      setExpandedSources({});
      setHighlightedSource(null);
      shouldStickToBottomRef.current = true;
      setShowScrollToBottom(false);
    }
  }, [isEmpty]);

  useEffect(() => {
    const addedNewMessage = messages.length > prevMsgCountRef.current;
    prevMsgCountRef.current = messages.length;

    // Lukitse pohjaan vain kun käyttäjä on lähettänyt uuden viestin tai keskustelu alkoi alusta
    if (addedNewMessage) {
      const lastMsg = messages[messages.length - 1];
      if (lastMsg?.sender === "user" || messages.length === 1) {
        shouldStickToBottomRef.current = true;
      }
    }

    if (shouldStickToBottomRef.current) {
      chatBottomRef.current?.scrollIntoView({
        behavior: isGenerating ? "auto" : "smooth",
      });
      setShowScrollToBottom(false);
    } else {
      const el = scrollContainerRef.current;
      if (el && el.scrollHeight > el.clientHeight + 40) {
        setShowScrollToBottom(true);
      }
    }
  }, [messages, isGenerating]);

  return (
    <div
      className="relative flex min-h-0 flex-1 flex-col"
      onDragOver={(e) => {
        e.preventDefault();
        setIsDragging(true);
      }}
      onDragLeave={(e) => {
        if (e.currentTarget === e.target) setIsDragging(false);
      }}
      onDrop={(e) => {
        e.preventDefault();
        setIsDragging(false);
        onDropFiles(Array.from(e.dataTransfer.files));
      }}
    >
      <AnimatePresence>
        {isDragging && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="pointer-events-none absolute inset-3 z-20 grid place-items-center rounded-2xl border border-dashed border-white/30 bg-black/80 text-sm text-white/80"
          >
            Pudota PDF liitteeksi keskusteluun
          </motion.div>
        )}
      </AnimatePresence>

      <div
        ref={scrollContainerRef}
        onScroll={updateScrollState}
        onWheel={(e) => handleUserScrollIntent(e.deltaY)}
        onTouchStart={() => handleUserScrollIntent()}
        onTouchMove={() => handleUserScrollIntent()}
        className="min-h-0 flex-1 overflow-y-auto [scrollbar-color:rgba(255,255,255,0.12)_transparent] [scrollbar-width:thin]"
      >
        {isEmpty ? (
          <div className="mx-auto flex h-full max-w-2xl flex-col justify-center px-6 pb-24">
            <h1 className="text-[28px] font-semibold leading-tight tracking-tight">
              Mitä haluat tietää dokumenteistasi?
            </h1>
            <p className="mt-2 text-sm leading-6 text-white/50">
              {readyDocs.length
                ? `${readyDocs.length} liitettä mukana keskustelussa. Kysy mitä tahansa tai valitse ehdotus.`
                : "Liitä PDF klipsistä, pudota se tähän tai hallinnoi liitteitä oikeasta palkista."}
            </p>
            {(suggestionList.length > 0 || isSuggesting) && (
              <div className="mt-8 divide-y divide-white/[0.06] overflow-hidden rounded-xl border border-white/10">
                {suggestionList.map((q, i) => (
                  <button
                    key={i}
                    onClick={() => onSendQuery(q)}
                    disabled={isGenerating}
                    className="block w-full px-4 py-3 text-left text-[13px] text-white/70 transition-colors hover:bg-white/[0.04] hover:text-white disabled:opacity-50"
                  >
                    {q}
                  </button>
                ))}
                {isSuggesting && (
                  <div className="flex items-center gap-2 px-4 py-3 text-[13px] text-white/35">
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    Luodaan ehdotuksia
                  </div>
                )}
              </div>
            )}
          </div>
        ) : (
          <div className="mx-auto max-w-3xl space-y-8 px-6 pb-10 pt-4">
            {messages.map((msg) => {
              const followups =
                msg.sender === "assistant" && !msg.isStreaming && msg.text
                  ? getMessageFollowups(msg, readyDocs)
                  : [];

              return (
                <div
                  key={msg.id}
                  className={cx("flex", msg.sender === "user" && "justify-end")}
                >
                  {msg.sender === "user" ? (
                    <div className="max-w-[85%] whitespace-pre-wrap rounded-2xl bg-white/[0.07] px-4 py-2.5 text-[15px] leading-6 text-white">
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
                              className="h-1.5 w-1.5 rounded-full bg-white/50"
                              animate={{ opacity: [0.2, 1, 0.2] }}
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
                        <div className="mt-3">
                          <button
                            onClick={() =>
                              setExpandedSources((p) => ({ ...p, [msg.id]: !p[msg.id] }))
                            }
                            className="flex items-center gap-1.5 text-xs text-white/45 transition-colors hover:text-white/80"
                          >
                            <ChevronRight
                              className={cx(
                                "h-3.5 w-3.5 transition-transform",
                                expandedSources[msg.id] && "rotate-90"
                              )}
                            />
                            {msg.sources.length} lähdettä
                            {msg.total_ms
                              ? `, ${(msg.total_ms / 1000).toFixed(1).replace(".", ",")} s`
                              : ""}
                          </button>
                          <AnimatePresence initial={false}>
                            {expandedSources[msg.id] && (
                              <motion.div
                                initial={{ height: 0, opacity: 0 }}
                                animate={{ height: "auto", opacity: 1 }}
                                exit={{ height: 0, opacity: 0 }}
                                transition={{ duration: 0.18 }}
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
                                          "rounded-xl border p-3 text-xs transition-colors duration-300",
                                          isHighlighted
                                            ? "border-white/35 bg-white/[0.08]"
                                            : "border-white/10"
                                        )}
                                      >
                                        <div className="flex items-center gap-2">
                                          <span className="grid h-4 w-4 shrink-0 place-items-center rounded bg-white/10 text-[10px] font-medium text-white">
                                            {src.n}
                                          </span>
                                          <span
                                            className="truncate font-medium text-white/85"
                                            title={src.source}
                                          >
                                            {src.source}
                                          </span>
                                          {src.page && (
                                            <span className="shrink-0 text-white/40">
                                              s. {src.page}
                                            </span>
                                          )}
                                          <span className="ml-auto shrink-0 tabular-nums text-white/40">
                                            {(src.score * 100).toFixed(0)} %
                                          </span>
                                        </div>
                                        <p className="mt-2 line-clamp-3 leading-5 text-white/45">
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
                        <div className="mt-4 flex flex-wrap gap-2">
                          {followups.map((q, idx) => (
                            <button
                              key={idx}
                              onClick={() => onSendQuery(q)}
                              disabled={isGenerating}
                              className="inline-flex items-center gap-1.5 rounded-xl border border-white/10 bg-white/[0.03] px-3 py-1.5 text-left text-xs text-white/75 transition-colors hover:border-white/20 hover:bg-white/[0.07] hover:text-white disabled:opacity-40"
                            >
                              <CornerDownRight className="h-3 w-3 shrink-0 text-white/40" />
                              <span>{q}</span>
                            </button>
                          ))}
                        </div>
                      )}
                    </div>
                  )}
                </div>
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
              transition={{ duration: 0.15 }}
              aria-label="Vieritä alas"
              className="sticky bottom-3 left-1/2 z-10 inline-flex -translate-x-1/2 items-center gap-1.5 rounded-full border border-white/15 bg-[#0e0e0e]/95 px-3 py-1.5 text-xs font-medium text-white/85 shadow-lg backdrop-blur transition-colors hover:border-white/25 hover:bg-[#161616] hover:text-white"
            >
              <ArrowDown className="h-3.5 w-3.5" />
              <span>Vieritä alas</span>
            </motion.button>
          )}
        </AnimatePresence>
      </div>

      {children}
    </div>
  );
}