import { useEffect, useRef, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import {
  ArrowDown,
  ArrowUpRight,
  ChevronLeft,
  ChevronRight,
  CornerDownRight,
  Loader2,
  Plus,
  X,
} from "lucide-react";
import type { DocumentItem, Message, SourceCitation } from "../types/rag";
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

interface PreviewImageState {
  msgId: string;
  sourceNum?: number;
  url: string;
  title: string;
  page?: string | number;
  score?: number;
  snippet?: string;
}

interface MarkdownSection {
  heading: string | null;
  body: string;
}

interface CaseItemBlock {
  titleMarkdown: string;
  bodyMarkdown: string;
  matchedSource?: SourceCitation;
}

const BOTTOM_THRESHOLD = 96;
const EASE_OUT: [number, number, number, number] = [0.22, 1, 0.36, 1];
const MAX_IMAGES_PER_SECTION = 3;
const MAX_TOTAL_IMAGES = 12;
const HIGH_CONFIDENCE_THRESHOLD = 0.95;

const GENERAL_STARTER_QUESTION =
  "Mikä on aineiston pääaihe ja keskeisimmät teemat?";

const EXTRA_GENERAL_QUESTIONS = [
  "Mitkä ovat tärkeimmät käsitteet, määritelmät ja pääkohdat?",
  "Mitkä ovat keskeisimmät käytännön ohjeet, säännöt tai poikkeukset?",
  "Millaisia yhteenvetoja tai vertailuja aineistosta voidaan tehdä?",
];

function getNormalizedScore(src: SourceCitation): number {
  if (typeof src.score !== "number" || Number.isNaN(src.score)) return 0;
  return src.score > 1 ? src.score / 100 : src.score;
}

function isHighConfidenceSource(src: SourceCitation): boolean {
  return getNormalizedScore(src) >= HIGH_CONFIDENCE_THRESHOLD;
}

function isLikelyWebsiteOrCoverImage(src: SourceCitation): boolean {
  const snippet = (src.snippet || "").trim();
  const sourceTitle = (src.source || "").trim();
  const combined = `${snippet} ${sourceTitle}`;

  const hasUrlOrDomain =
    /\bhttps?:\/\/\S+|\bwww\.\S+|\b[a-z0-9-]+(?:\.[a-z0-9-]+)*\.(?:com|fi|org|net|io|co|edu|gov|me|info|biz)\b/i.test(
      combined,
    );

  const slashCount = (snippet.match(/[\/\\]/g) ?? []).length;
  const hasPathLikeSlashes =
    slashCount >= 3 ||
    /(?:^|\s)[a-z0-9_-]+\/[a-z0-9_-]+\/[a-z0-9_-]+/i.test(snippet);

  const hasBackCoverOrWebRef =
    /\b(takakansi|back\s*cover|isbn|lähde\s*:|lähteet\s*:)\b/i.test(
      snippet,
    ) && (hasUrlOrDomain || hasPathLikeSlashes);

  return hasUrlOrDomain || hasPathLikeSlashes || hasBackCoverOrWebRef;
}

function hasFilesDragged(e: React.DragEvent): boolean {
  return Array.from(e.dataTransfer?.types ?? []).includes("Files");
}

function getMessageFollowups(
  msg: Message,
  readyDocs: DocumentItem[],
): string[] {
  if (msg.followups && msg.followups.length > 0) {
    return msg.followups.slice(0, 3);
  }
  const items: string[] = [];
  for (const d of readyDocs) {
    for (const s of d.suggestions || []) {
      if (
        s &&
        !items.includes(s) &&
        s.toLowerCase() !== msg.text.toLowerCase()
      ) {
        items.push(s);
        if (items.length >= 3) break;
      }
    }
    if (items.length >= 3) break;
  }
  return items.slice(0, 3);
}

function isStepOrHeadingLine(rawLine: string): boolean {
  const line = rawLine.trim();
  if (!line) return false;

  if (/^#{1,4}\s+\S+/.test(line)) {
    return true;
  }

  if (/^(?:\*\*)?\d{1,2}\.\s+\S+/.test(line)) {
    return true;
  }

  return false;
}

function splitMarkdownIntoSections(markdown: string): MarkdownSection[] {
  const lines = markdown.split(/\r?\n/);
  const sections: MarkdownSection[] = [];
  let currentHeading: string | null = null;
  let currentBodyLines: string[] = [];

  const flush = () => {
    const body = currentBodyLines.join("\n").trim();
    if (currentHeading || body) {
      sections.push({ heading: currentHeading, body });
    }
    currentBodyLines = [];
  };

  for (const line of lines) {
    if (isStepOrHeadingLine(line)) {
      flush();
      currentHeading = line.trim();
    } else {
      currentBodyLines.push(line);
    }
  }
  flush();

  if (sections.length === 0) {
    return [{ heading: null, body: markdown }];
  }
  return sections;
}

function extractCaseBlocks(body: string): {
  introMarkdown: string;
  cases: CaseItemBlock[];
} {
  const lines = body.split(/\r?\n/);

  interface ParsedCandidate {
    startIdx: number;
    titleMarkdown: string;
    inlineRemainder: string;
  }

  const candidates: ParsedCandidate[] = [];

  lines.forEach((line, idx) => {
    const trimmed = line.trim();

    const pureBoldMatch = trimmed.match(/^\*\*([^*]+?)\*\*\s*$/);
    if (pureBoldMatch && pureBoldMatch[1].trim().length >= 2) {
      candidates.push({
        startIdx: idx,
        titleMarkdown: `**${pureBoldMatch[1].trim()}**`,
        inlineRemainder: "",
      });
      return;
    }

    const inlineBoldMatch = trimmed.match(
      /^(?:[-*+]\s+|\d{1,2}\.\s+)?\*\*([^*]+?)\*\*\s*(?:[:—–-]\s*|\s+)(.+)$/,
    );
    if (
      inlineBoldMatch &&
      inlineBoldMatch[1].trim().length >= 2 &&
      inlineBoldMatch[1].trim().length <= 110
    ) {
      candidates.push({
        startIdx: idx,
        titleMarkdown: `**${inlineBoldMatch[1].trim()}**`,
        inlineRemainder: inlineBoldMatch[2].trim(),
      });
    }
  });

  if (candidates.length < 2) {
    return { introMarkdown: body, cases: [] };
  }

  const introMarkdown = lines
    .slice(0, candidates[0].startIdx)
    .join("\n")
    .trim();
  const cases: CaseItemBlock[] = [];

  for (let i = 0; i < candidates.length; i++) {
    const cand = candidates[i];
    const nextStart =
      i + 1 < candidates.length ? candidates[i + 1].startIdx : lines.length;
    const subsequentLines = lines
      .slice(cand.startIdx + 1, nextStart)
      .join("\n")
      .trim();

    const combinedBody = [cand.inlineRemainder, subsequentLines]
      .filter(Boolean)
      .join("\n\n")
      .trim();

    cases.push({
      titleMarkdown: cand.titleMarkdown,
      bodyMarkdown: combinedBody,
    });
  }

  return { introMarkdown, cases };
}

function visualScore(src: SourceCitation): number {
  const snippet = (src.snippet || "").trim();
  const lower = snippet.toLowerCase();

  let score = 0;

  if (isHighConfidenceSource(src)) {
    score += 100;
  }

  score += Math.round(getNormalizedScore(src) * 20);

  if (/\b(contents|sisällysluettelo|table of contents)\b/i.test(lower)) {
    score -= 3;
  }

  const wordCount = snippet.split(/\s+/).filter(Boolean).length;
  if (wordCount > 55) {
    score -= 2;
  } else if (wordCount > 0 && wordCount <= 35) {
    score += 1;
  }

  if (
    /\b(kuva|figure|fig\.?|kaavio|diagram|chart|graph|table|photo|image|annos)\b/i.test(
      lower,
    )
  ) {
    score += 2;
  }

  return score;
}

function getUniqueVisualSources(
  sources: SourceCitation[],
  msgId: string,
  brokenImages: Record<string, boolean>,
): SourceCitation[] {
  return sources
    .filter((src, idx, arr) => {
      if (!src.image_url) return false;
      if (isLikelyWebsiteOrCoverImage(src)) return false;
      const key = `${msgId}-${src.n}`;
      if (brokenImages[key]) return false;
      return arr.findIndex((item) => item.image_url === src.image_url) === idx;
    })
    .sort((a, b) => visualScore(b) - visualScore(a))
    .slice(0, MAX_TOTAL_IMAGES);
}

function getLightboxImagesForMessage(
  msg: Message | undefined,
  brokenImages: Record<string, boolean>,
): PreviewImageState[] {
  if (!msg?.sources?.length) return [];
  const seen = new Set<string>();
  const items: PreviewImageState[] = [];

  for (const src of msg.sources) {
    if (!src.image_url) continue;
    if (brokenImages[`${msg.id}-${src.n}`]) continue;
    if (seen.has(src.image_url)) continue;
    seen.add(src.image_url);
    items.push({
      msgId: msg.id,
      sourceNum: src.n,
      url: src.image_url,
      title: src.source,
      page: src.page,
      score: src.score,
      snippet: src.snippet,
    });
  }
  return items;
}

function extractSignificantKeywords(text: string): string[] {
  return Array.from(
    new Set(
      text
        .toLowerCase()
        .split(/[^\p{L}\p{N}-]+/u)
        .map((w) => w.replace(/^-+|-+$/g, ""))
        .filter((w) => w.length >= 3),
    ),
  );
}

function hasMeaningfulKeywordMatch(
  src: SourceCitation,
  contextKeywords: string[],
): boolean {
  const kws = contextKeywords.filter((k) => k.length >= 4);
  if (kws.length === 0) return true;

  const snippet = (src.snippet || "").toLowerCase();
  const sourceTitle = (src.source || "").toLowerCase();
  const haystack = `${snippet} ${sourceTitle}`;

  return kws.some((kw) => haystack.includes(kw));
}

function scoreSourceForKeywords(
  src: SourceCitation,
  keywords: string[],
  otherContextKeywords: string[],
): number {
  if (!src.image_url || keywords.length === 0) return 0;

  const snippet = (src.snippet || "").toLowerCase();
  const sourceTitle = (src.source || "").toLowerCase();
  const haystack = `${snippet} ${sourceTitle}`;

  const ownSet = new Set(keywords.map((k) => k.toLowerCase()));
  const foreignTerms = Array.from(
    new Set(otherContextKeywords.map((k) => k.toLowerCase())),
  ).filter((t) => !ownSet.has(t));

  let score = 0;

  for (const term of ownSet) {
    if (snippet.includes(term)) {
      score += 3;
    } else if (sourceTitle.includes(term)) {
      score += 2;
    }
  }

  const foreignHitCount = foreignTerms.filter((ft) =>
    haystack.includes(ft),
  ).length;

  if (score === 0 && foreignHitCount > 0) {
    return -10;
  }

  if (score > 0 && foreignHitCount > 0) {
    score -= foreignHitCount * 2;
  }

  return score;
}

function distributeSourcesAcrossSections(
  sections: MarkdownSection[],
  sources: SourceCitation[],
  msgId: string,
  brokenImages: Record<string, boolean>,
): SourceCitation[][] {
  const uniqueSources = getUniqueVisualSources(sources, msgId, brokenImages).filter(
    (src) => !isHighConfidenceSource(src),
  );
  const buckets: SourceCitation[][] = sections.map(() => []);

  if (sections.length === 0 || uniqueSources.length === 0) {
    return buckets;
  }

  const sectionKeywords = sections.map((sec) =>
    extractSignificantKeywords(`${sec.heading || ""} ${sec.body || ""}`),
  );

  const placedUrls = new Set<string>();

  for (const src of uniqueSources) {
    if (!src.image_url || placedUrls.has(src.image_url)) continue;

    let bestSecIdx = -1;
    let bestScore = 0;

    sections.forEach((sec, secIdx) => {
      if (buckets[secIdx].length >= MAX_IMAGES_PER_SECTION) return;
      const headingKws = extractSignificantKeywords(sec.heading || "");
      const bodyKws = sectionKeywords[secIdx];
      const targetKws = headingKws.length > 0 ? headingKws : bodyKws;
      const allSecKws = Array.from(new Set([...headingKws, ...bodyKws]));
      if (!hasMeaningfulKeywordMatch(src, allSecKws)) return;

      const otherKws = sections
        .filter((_, idx) => idx !== secIdx)
        .flatMap((s) =>
          extractSignificantKeywords(`${s.heading || ""} ${s.body || ""}`),
        );

      const s = scoreSourceForKeywords(src, targetKws, otherKws);
      if (s > bestScore) {
        bestScore = s;
        bestSecIdx = secIdx;
      }
    });

    if (bestSecIdx !== -1 && bestScore > 0) {
      buckets[bestSecIdx].push(src);
      placedUrls.add(src.image_url);
    }
  }

  return buckets;
}

function assignSourcesToCaseItems(
  cases: CaseItemBlock[],
  availableSources: SourceCitation[],
  usedUrls: Set<string>,
): CaseItemBlock[] {
  const results: CaseItemBlock[] = cases.map((item) => ({ ...item }));
  const claimedInPass = new Set<string>();

  const itemKeywordLists = results.map((item) => {
    const titleKws = extractSignificantKeywords(item.titleMarkdown);
    const bodyKws = extractSignificantKeywords(item.bodyMarkdown);
    return {
      titleKws,
      allKws: Array.from(new Set([...titleKws, ...bodyKws])),
    };
  });

  results.forEach((item, idx) => {
    const { titleKws, allKws } = itemKeywordLists[idx];
    const primaryKws = titleKws.length > 0 ? titleKws : allKws;
    if (primaryKws.length === 0) return;

    const otherItemKws = results
      .filter((_, otherIdx) => otherIdx !== idx)
      .flatMap((other) =>
        extractSignificantKeywords(`${other.titleMarkdown} ${other.bodyMarkdown}`),
      );

    let bestSrc: SourceCitation | undefined;
    let bestScore = 0;

    for (const src of availableSources) {
      if (!src.image_url) continue;
      if (usedUrls.has(src.image_url) || claimedInPass.has(src.image_url)) {
        continue;
      }

      if (!hasMeaningfulKeywordMatch(src, allKws)) continue;

      const s = scoreSourceForKeywords(src, allKws, otherItemKws);
      if (s > bestScore) {
        bestScore = s;
        bestSrc = src;
      }
    }

    if (bestSrc && bestSrc.image_url && bestScore > 0) {
      item.matchedSource = bestSrc;
      claimedInPass.add(bestSrc.image_url);
      usedUrls.add(bestSrc.image_url);
    }
  });

  return results;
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
  const [expandedSources, setExpandedSources] = useState<
    Record<string, boolean>
  >({});
  const [expandedExtraQuestions, setExpandedExtraQuestions] = useState<
    Record<string, boolean>
  >({});
  const [highlightedSource, setHighlightedSource] = useState<{
    msgId: string;
    num: number;
  } | null>(null);
  const [showScrollToBottom, setShowScrollToBottom] = useState(false);
  const [brokenImages, setBrokenImages] = useState<Record<string, boolean>>({});
  const [previewImage, setPreviewImage] = useState<PreviewImageState | null>(
    null,
  );

  const dragDepthRef = useRef(0);
  const scrollContainerRef = useRef<HTMLDivElement>(null);
  const chatBottomRef = useRef<HTMLDivElement>(null);
  const sourceCardRefs = useRef<Record<string, HTMLDivElement | null>>({});

  const shouldStickToBottomRef = useRef(true);
  const lastScrollTopRef = useRef(0);
  const prevMsgCountRef = useRef(messages.length);
  const prevIsEmptyRef = useRef(messages.length === 0);

  const isEmpty = messages.length === 0;

  const combinedEmptySuggestions = Array.from(
    new Set([
      ...suggestionList.filter((q) => Boolean(q?.trim())),
      GENERAL_STARTER_QUESTION,
    ]),
  );

  const previewMsg = previewImage
    ? messages.find((m) => m.id === previewImage.msgId)
    : undefined;

  const previewGallery = previewImage
    ? getLightboxImagesForMessage(previewMsg, brokenImages)
    : [];

  const activePreviewIndex = previewImage
    ? previewGallery.findIndex((item) => item.url === previewImage.url)
    : -1;

  const hasMultiplePreviewImages = previewGallery.length > 1;

  const showPrevImage = () => {
    if (previewGallery.length <= 1) return;
    const currentIdx = activePreviewIndex >= 0 ? activePreviewIndex : 0;
    const prevIdx =
      (currentIdx - 1 + previewGallery.length) % previewGallery.length;
    setPreviewImage(previewGallery[prevIdx]);
  };

  const showNextImage = () => {
    if (previewGallery.length <= 1) return;
    const currentIdx = activePreviewIndex >= 0 ? activePreviewIndex : 0;
    const nextIdx = (currentIdx + 1) % previewGallery.length;
    setPreviewImage(previewGallery[nextIdx]);
  };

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

  useEffect(() => {
    if (!previewImage) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setPreviewImage(null);
      } else if (e.key === "ArrowLeft") {
        e.preventDefault();
        showPrevImage();
      } else if (e.key === "ArrowRight") {
        e.preventDefault();
        showNextImage();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  });

  const syncScrollLockFromPosition = () => {
    const el = scrollContainerRef.current;
    if (!el) return;

    const currentTop = el.scrollTop;
    const distanceFromBottom = el.scrollHeight - currentTop - el.clientHeight;
    const hasOverflow = el.scrollHeight > el.clientHeight + 40;

    if (
      currentTop < lastScrollTopRef.current - 2 &&
      distanceFromBottom > BOTTOM_THRESHOLD
    ) {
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
        prev?.msgId === msgId && prev?.num === sourceNumber ? null : prev,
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
              const isFinishedAssistant =
                msg.sender === "assistant" && !msg.isStreaming && Boolean(msg.text);

              const followups = isFinishedAssistant
                ? getMessageFollowups(msg, readyDocs)
                : [];

              const sections = isFinishedAssistant
                ? splitMarkdownIntoSections(msg.text)
                : [];

              const sectionBuckets = isFinishedAssistant
                ? distributeSourcesAcrossSections(
                    sections,
                    msg.sources ?? [],
                    msg.id,
                    brokenImages,
                  )
                : [];

              const allUniqueMessageSources = isFinishedAssistant
                ? getUniqueVisualSources(msg.sources ?? [], msg.id, brokenImages)
                : [];

              const answerUsedImageUrls = new Set<string>();

              const answerKeywords = isFinishedAssistant
                ? extractSignificantKeywords(msg.text)
                : [];

              const highConfSources = isFinishedAssistant
                ? allUniqueMessageSources.filter(
                    (src) =>
                      Boolean(src.image_url) &&
                      isHighConfidenceSource(src) &&
                      hasMeaningfulKeywordMatch(src, answerKeywords),
                  )
                : [];

              const renderSectionStrip = (
                stripSources: SourceCitation[],
                secIdx: number,
              ) => {
                const freshSources = stripSources.filter((src) => {
                  if (!src.image_url || answerUsedImageUrls.has(src.image_url)) {
                    return false;
                  }
                  answerUsedImageUrls.add(src.image_url);
                  return true;
                });

                if (freshSources.length === 0) return null;
                const isSingleImage = freshSources.length === 1;

                return (
                  <div
                    className={cx(
                      "my-3.5 grid gap-2.5",
                      isSingleImage
                        ? "grid-cols-1"
                        : "grid-cols-1 sm:grid-cols-2",
                    )}
                  >
                    {freshSources.map((src) => (
                      <button
                        key={`strip-${msg.id}-${secIdx}-${src.n}`}
                        type="button"
                        onClick={() =>
                          setPreviewImage({
                            msgId: msg.id,
                            sourceNum: src.n,
                            url: src.image_url!,
                            title: src.source,
                            page: src.page,
                            score: src.score,
                            snippet: src.snippet,
                          })
                        }
                        className="group/strip relative overflow-hidden rounded-xl border border-white/[0.12] bg-[#0d0f14] text-left transition-colors hover:border-white/[0.28]"
                        title="Avaa kuva suurempana"
                      >
                        <img
                          src={src.image_url!}
                          alt={`${src.source}${src.page ? `, sivu ${src.page}` : ""}`}
                          loading="lazy"
                          onError={() =>
                            setBrokenImages((prev) => ({
                              ...prev,
                              [`${msg.id}-${src.n}`]: true,
                            }))
                          }
                          className={cx(
                            "w-full object-cover object-top transition-transform duration-200 group-hover/strip:scale-[1.03]",
                            isSingleImage ? "h-48 sm:h-52" : "h-32",
                          )}
                        />
                        <span className="pointer-events-none absolute bottom-1.5 right-1.5 rounded bg-black/75 px-1.5 py-0.5 text-[10px] font-medium text-zinc-200">
                          s. {src.page ?? src.n}
                        </span>
                      </button>
                    ))}
                  </div>
                );
              };

              const extraVisible = Boolean(expandedExtraQuestions[msg.id]);
              const filteredExtraQuestions = EXTRA_GENERAL_QUESTIONS.filter(
                (eq) =>
                  !followups.some(
                    (fq) => fq.toLowerCase() === eq.toLowerCase(),
                  ),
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
                        isFinishedAssistant ? (
                          <div className="space-y-4">
                            {highConfSources.length > 0 && (
                              <div className="space-y-2.5">
                                {highConfSources
                                  .filter((src) => {
                                    if (
                                      !src.image_url ||
                                      answerUsedImageUrls.has(src.image_url)
                                    ) {
                                      return false;
                                    }
                                    answerUsedImageUrls.add(src.image_url);
                                    return true;
                                  })
                                  .map((src) => (
                                    <button
                                      key={`highconf-${msg.id}-${src.n}`}
                                      type="button"
                                      onClick={() =>
                                        setPreviewImage({
                                          msgId: msg.id,
                                          sourceNum: src.n,
                                          url: src.image_url!,
                                          title: src.source,
                                          page: src.page,
                                          score: src.score,
                                          snippet: src.snippet,
                                        })
                                      }
                                      className="group/high relative block w-full overflow-hidden rounded-xl border border-white/[0.24] bg-[#0d0f14] text-left transition-colors hover:border-white/[0.4]"
                                      title="Avaa kuva suurempana"
                                    >
                                      <img
                                        src={src.image_url!}
                                        alt={`${src.source}${
                                          src.page ? `, sivu ${src.page}` : ""
                                        }`}
                                        loading="lazy"
                                        onError={() =>
                                          setBrokenImages((prev) => ({
                                            ...prev,
                                            [`${msg.id}-${src.n}`]: true,
                                          }))
                                        }
                                        className="max-h-[420px] min-h-[260px] w-full object-cover object-top transition-transform duration-200 group-hover/high:scale-[1.02] sm:min-h-[320px]"
                                      />
                                      <span className="pointer-events-none absolute bottom-1.5 right-1.5 rounded bg-black/75 px-1.5 py-0.5 text-[10px] font-medium text-zinc-200">
                                        s. {src.page ?? src.n}
                                      </span>
                                    </button>
                                  ))}
                              </div>
                            )}

                            {sections.map((sec, secIdx) => {
                              const stripSources = sectionBuckets[secIdx] ?? [];
                              const hasHeading = Boolean(sec.heading);
                              const parsedCases = sec.body
                                ? extractCaseBlocks(sec.body)
                                : { introMarkdown: "", cases: [] };

                              const lowerConfSources =
                                allUniqueMessageSources.filter(
                                  (s) => !isHighConfidenceSource(s),
                                );

                              const combinedCasePool: SourceCitation[] = [];
                              const seenCaseUrls = new Set<string>();
                              for (const s of [
                                ...stripSources,
                                ...lowerConfSources,
                              ]) {
                                if (s.image_url && !seenCaseUrls.has(s.image_url)) {
                                  seenCaseUrls.add(s.image_url);
                                  combinedCasePool.push(s);
                                }
                              }

                              const assignedCases =
                                parsedCases.cases.length >= 2 &&
                                combinedCasePool.length >= 1
                                  ? assignSourcesToCaseItems(
                                      parsedCases.cases,
                                      combinedCasePool,
                                      answerUsedImageUrls,
                                    )
                                  : [];

                              const matchedCount = assignedCases.filter((c) =>
                                Boolean(c.matchedSource),
                              ).length;

                              const useCaseRowLayout =
                                parsedCases.cases.length >= 2 &&
                                matchedCount >= 1;

                              return (
                                <div key={`sec-${msg.id}-${secIdx}`}>
                                  {sec.heading && (
                                    <Markdown
                                      onCitationClick={(num) =>
                                        handleCitationClick(msg.id, num)
                                      }
                                    >
                                      {sec.heading}
                                    </Markdown>
                                  )}

                                  {useCaseRowLayout ? (
                                    <div className="mt-2 space-y-4">
                                      {parsedCases.introMarkdown && (
                                        <Markdown
                                          onCitationClick={(num) =>
                                            handleCitationClick(msg.id, num)
                                          }
                                        >
                                          {parsedCases.introMarkdown}
                                        </Markdown>
                                      )}
                                      <div className="divide-y divide-white/[0.08]">
                                        {assignedCases.map((item, cIdx) => {
                                          const itemSrc = item.matchedSource;

                                          return (
                                            <div
                                              key={`case-${msg.id}-${secIdx}-${cIdx}`}
                                              className="flex flex-col gap-3.5 py-3.5 first:pt-1 last:pb-1 sm:flex-row sm:items-start"
                                            >
                                              {itemSrc?.image_url && (
                                                <button
                                                  type="button"
                                                  onClick={() =>
                                                    setPreviewImage({
                                                      msgId: msg.id,
                                                      sourceNum: itemSrc.n,
                                                      url: itemSrc.image_url!,
                                                      title: itemSrc.source,
                                                      page: itemSrc.page,
                                                      score: itemSrc.score,
                                                      snippet: itemSrc.snippet,
                                                    })
                                                  }
                                                  className="group/case relative h-24 w-full shrink-0 overflow-hidden rounded-xl border border-white/[0.12] bg-[#0d0f14] text-left transition-colors hover:border-white/[0.28] sm:h-24 sm:w-36"
                                                  title="Avaa kuva suurempana"
                                                >
                                                  <img
                                                    src={itemSrc.image_url}
                                                    alt={`${itemSrc.source}${
                                                      itemSrc.page
                                                        ? `, sivu ${itemSrc.page}`
                                                        : ""
                                                    }`}
                                                    loading="lazy"
                                                    onError={() =>
                                                      setBrokenImages(
                                                        (prev) => ({
                                                          ...prev,
                                                          [`${msg.id}-${itemSrc.n}`]: true,
                                                        }),
                                                      )
                                                    }
                                                    className="h-full w-full object-cover object-top transition-transform duration-200 group-hover/case:scale-[1.03]"
                                                  />
                                                  <span className="pointer-events-none absolute bottom-1 right-1 rounded bg-black/75 px-1.5 py-0.5 text-[10px] font-medium text-zinc-200">
                                                    s.{" "}
                                                    {itemSrc.page ?? itemSrc.n}
                                                  </span>
                                                </button>
                                              )}
                                              <div className="min-w-0 flex-1">
                                                <Markdown
                                                  onCitationClick={(num) =>
                                                    handleCitationClick(
                                                      msg.id,
                                                      num,
                                                    )
                                                  }
                                                >
                                                  {item.titleMarkdown}
                                                </Markdown>
                                                {item.bodyMarkdown && (
                                                  <div className="mt-1">
                                                    <Markdown
                                                      onCitationClick={(num) =>
                                                        handleCitationClick(
                                                          msg.id,
                                                          num,
                                                        )
                                                      }
                                                    >
                                                      {item.bodyMarkdown}
                                                    </Markdown>
                                                  </div>
                                                )}
                                              </div>
                                            </div>
                                          );
                                        })}
                                      </div>
                                    </div>
                                  ) : (
                                    <>
                                      {hasHeading &&
                                        renderSectionStrip(
                                          stripSources,
                                          secIdx,
                                        )}
                                      {sec.body && (
                                        <Markdown
                                          onCitationClick={(num) =>
                                            handleCitationClick(msg.id, num)
                                          }
                                        >
                                          {sec.body}
                                        </Markdown>
                                      )}
                                      {!hasHeading &&
                                        renderSectionStrip(
                                          stripSources,
                                          secIdx,
                                        )}
                                    </>
                                  )}
                                </div>
                              );
                            })}
                          </div>
                        ) : (
                          <Markdown
                            onCitationClick={(num) =>
                              handleCitationClick(msg.id, num)
                            }
                          >
                            {msg.text}
                          </Markdown>
                        )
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

                      {!msg.isStreaming &&
                        msg.sources &&
                        msg.sources.length > 0 && (
                          <div className="mt-3.5">
                            <button
                              type="button"
                              onClick={() =>
                                setExpandedSources((p) => ({
                                  ...p,
                                  [msg.id]: !p[msg.id],
                                }))
                              }
                              className="flex items-center gap-1.5 rounded-md py-0.5 text-[13px] font-medium text-zinc-400 transition-colors hover:text-white"
                            >
                              <ChevronRight
                                className={cx(
                                  "h-3.5 w-3.5 transition-transform",
                                  expandedSources[msg.id] &&
                                    "rotate-90 text-white",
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
                                      const imageKey = `${msg.id}-${src.n}`;
                                      const hasImage =
                                        Boolean(src.image_url) &&
                                        !brokenImages[imageKey] &&
                                        !isLikelyWebsiteOrCoverImage(src);
                                      const isBigSourceImage =
                                        isHighConfidenceSource(src);

                                      return (
                                        <div
                                          key={src.n}
                                          ref={(el) => {
                                            sourceCardRefs.current[
                                              `${msg.id}-${src.n}`
                                            ] = el;
                                          }}
                                          className={cx(
                                            "rounded-xl border p-3 text-xs transition-all duration-300",
                                            isBigSourceImage && "sm:col-span-2",
                                            isHighlighted
                                              ? "border-white/50 bg-white/[0.1] shadow-[0_0_0_1px_rgba(255,255,255,0.22)]"
                                              : "border-white/[0.12] bg-[#0d0f14] hover:border-white/[0.22]",
                                          )}
                                        >
                                          <div className="flex items-center gap-2">
                                            <span
                                              className={cx(
                                                "grid h-4 w-4 shrink-0 place-items-center rounded text-[10px] font-semibold transition-colors",
                                                isHighlighted
                                                  ? "bg-white text-black"
                                                  : "bg-white/[0.12] text-white",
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
                                              {(getNormalizedScore(src) * 100).toFixed(0)} %
                                            </span>
                                          </div>

                                          {hasImage && src.image_url && (
                                            <button
                                              type="button"
                                              onClick={() =>
                                                setPreviewImage({
                                                  msgId: msg.id,
                                                  sourceNum: src.n,
                                                  url: src.image_url!,
                                                  title: src.source,
                                                  page: src.page,
                                                  score: src.score,
                                                  snippet: src.snippet,
                                                })
                                              }
                                              className="group/img relative mt-2.5 block w-full overflow-hidden rounded-lg border border-white/[0.1] bg-[#080a0e] text-left transition-colors hover:border-white/[0.26]"
                                              title="Avaa sivu suurempana"
                                            >
                                              <img
                                                src={src.image_url}
                                                alt={`${src.source}${src.page ? `, sivu ${src.page}` : ""}`}
                                                loading="lazy"
                                                onError={() =>
                                                  setBrokenImages((prev) => ({
                                                    ...prev,
                                                    [imageKey]: true,
                                                  }))
                                                }
                                                className={cx(
                                                  "w-full object-cover object-top transition-transform duration-200 group-hover/img:scale-[1.02]",
                                                  isBigSourceImage
                                                    ? "max-h-[380px] min-h-[240px]"
                                                    : "max-h-40",
                                                )}
                                              />
                                              <span className="pointer-events-none absolute bottom-1.5 right-1.5 rounded bg-black/75 px-1.5 py-0.5 text-[10px] font-medium text-zinc-200">
                                                Suurenna
                                              </span>
                                            </button>
                                          )}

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
                          transition={{
                            duration: 0.28,
                            delay: 0.06,
                            ease: EASE_OUT,
                          }}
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
                                    : "border-dashed border-white/[0.22] bg-[#0d0f14]/70 text-zinc-300 hover:border-white/35 hover:bg-white/[0.07] hover:text-white",
                                )}
                              >
                                <Plus className="h-3.5 w-3.5 shrink-0 text-zinc-300" />
                                <span>+ Lisää kysymyksiä</span>
                              </button>
                            )}
                          </div>

                          <AnimatePresence initial={false}>
                            {extraVisible &&
                              filteredExtraQuestions.length > 0 && (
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

      <AnimatePresence>
        {previewImage && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.18, ease: EASE_OUT }}
            onClick={() => setPreviewImage(null)}
            className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 backdrop-blur-sm"
          >
            <motion.div
              initial={{ opacity: 0, scale: 0.97 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.97 }}
              transition={{ duration: 0.2, ease: EASE_OUT }}
              onClick={(e) => e.stopPropagation()}
              className="relative flex max-h-[90vh] w-full max-w-4xl flex-col overflow-hidden rounded-2xl border border-white/[0.16] bg-[#0d0f14] shadow-2xl"
            >
              <div className="flex items-center justify-between gap-4 border-b border-white/[0.1] px-4 py-3">
                <div className="min-w-0">
                  <div className="truncate text-sm font-medium text-white">
                    {previewImage.title}
                  </div>
                  <div className="flex items-center gap-2 text-xs text-zinc-400">
                    {previewImage.page && <span>Sivu {previewImage.page}</span>}
                    {hasMultiplePreviewImages && (
                      <span>
                        {previewImage.page ? "• " : ""}
                        {(activePreviewIndex >= 0 ? activePreviewIndex : 0) + 1} /{" "}
                        {previewGallery.length}
                      </span>
                    )}
                  </div>
                </div>

                <div className="flex items-center gap-1.5">
                  {hasMultiplePreviewImages && (
                    <>
                      <button
                        type="button"
                        onClick={showPrevImage}
                        aria-label="Edellinen kuva"
                        title="Edellinen kuva (←)"
                        className="grid h-8 w-8 shrink-0 place-items-center rounded-lg border border-white/[0.14] bg-[#14171f] text-zinc-300 transition-colors hover:border-white/30 hover:text-white"
                      >
                        <ChevronLeft className="h-4 w-4" />
                      </button>
                      <button
                        type="button"
                        onClick={showNextImage}
                        aria-label="Seuraava kuva"
                        title="Seuraava kuva (→)"
                        className="grid h-8 w-8 shrink-0 place-items-center rounded-lg border border-white/[0.14] bg-[#14171f] text-zinc-300 transition-colors hover:border-white/30 hover:text-white"
                      >
                        <ChevronRight className="h-4 w-4" />
                      </button>
                    </>
                  )}
                  <button
                    type="button"
                    onClick={() => setPreviewImage(null)}
                    aria-label="Sulje esikatselu"
                    title="Sulje (Esc)"
                    className="grid h-8 w-8 shrink-0 place-items-center rounded-lg border border-white/[0.14] bg-[#14171f] text-zinc-300 transition-colors hover:border-white/30 hover:text-white"
                  >
                    <X className="h-4 w-4" />
                  </button>
                </div>
              </div>

              <div className="overflow-y-auto bg-[#07080b]">
                <div className="relative flex min-h-[260px] items-center justify-center p-4">
                  {hasMultiplePreviewImages && (
                    <button
                      type="button"
                      onClick={showPrevImage}
                      aria-label="Edellinen kuva"
                      className="absolute left-3 top-1/2 z-10 grid h-10 w-10 -translate-y-1/2 place-items-center rounded-full border border-white/[0.16] bg-[#0d0f14]/90 text-zinc-200 shadow-lg backdrop-blur transition-colors hover:border-white/35 hover:bg-[#171b24] hover:text-white"
                    >
                      <ChevronLeft className="h-5 w-5" />
                    </button>
                  )}

                  <img
                    src={previewImage.url}
                    alt={`${previewImage.title}${previewImage.page ? `, sivu ${previewImage.page}` : ""}`}
                    className="mx-auto max-h-[62vh] w-auto rounded-lg object-contain"
                  />

                  {hasMultiplePreviewImages && (
                    <button
                      type="button"
                      onClick={showNextImage}
                      aria-label="Seuraava kuva"
                      className="absolute right-3 top-1/2 z-10 grid h-10 w-10 -translate-y-1/2 place-items-center rounded-full border border-white/[0.16] bg-[#0d0f14]/90 text-zinc-200 shadow-lg backdrop-blur transition-colors hover:border-white/35 hover:bg-[#171b24] hover:text-white"
                    >
                      <ChevronRight className="h-5 w-5" />
                    </button>
                  )}
                </div>

                {(previewImage.sourceNum !== undefined ||
                  previewImage.title ||
                  previewImage.page ||
                  typeof previewImage.score === "number" ||
                  previewImage.snippet) && (
                  <div className="border-t border-white/[0.1] bg-[#0d0f14] px-5 py-4 text-xs text-zinc-300">
                    <div className="flex flex-wrap items-center gap-2">
                      {previewImage.sourceNum !== undefined && (
                        <span className="grid h-5 min-w-5 place-items-center rounded bg-white/[0.14] px-1.5 text-[11px] font-semibold text-white">
                          {previewImage.sourceNum}
                        </span>
                      )}
                      <span className="text-sm font-medium text-white">
                        {previewImage.title}
                      </span>
                      {previewImage.page && (
                        <span className="text-zinc-400">
                          s. {previewImage.page}
                        </span>
                      )}
                      {typeof previewImage.score === "number" && (
                        <span className="ml-auto tabular-nums text-zinc-400">
                          {(
                            (previewImage.score > 1
                              ? previewImage.score / 100
                              : previewImage.score) * 100
                          ).toFixed(0)}{" "}
                          %
                        </span>
                      )}
                    </div>
                    {previewImage.snippet && (
                      <p className="mt-2.5 whitespace-pre-line leading-5 text-zinc-300">
                        {previewImage.snippet}
                      </p>
                    )}
                  </div>
                )}
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {children}
    </div>
  );
}