import { useEffect, useRef, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import * as Menu from "@radix-ui/react-dropdown-menu";
import {
  Activity,
  Archive,
  ArchiveRestore,
  ChevronUp,
  LogOut,
  MessageSquare,
  MoreHorizontal,
  PanelLeftClose,
  Pencil,
  Pin,
  PinOff,
  Plus,
  Search,
  Trash2,
  X,
} from "lucide-react";
import type { ConversationSummary, HealthStatus, Override } from "../types/rag";
import { Btn, cx, menuItem } from "./ui/Primitives";

interface SidebarProps {
  open: boolean;
  collapsed: boolean;
  onClose: () => void;
  onToggleCollapse: () => void;
  view: "chat" | "admin";
  onChangeView: (view: "chat" | "admin") => void;
  pinned: ConversationSummary[];
  grouped: { label: string; items: ConversationSummary[] }[];
  archived?: ConversationSummary[];
  showArchived?: boolean;
  onToggleShowArchived?: () => void;
  onToggleArchive?: (conv: ConversationSummary) => void;
  convsCount: number;
  activeConvId: string | null;
  isGenerating: boolean;
  health: HealthStatus | null;
  userName?: string;
  onLogout?: () => void;
  onNewConversation: () => void;
  onSelectConversation: (id: string) => void;
  onPatchConversation: (id: string, patch: Override) => void;
  onRequestRename: (conv: ConversationSummary) => void;
  onRequestDelete: (conv: ConversationSummary) => void;
  onRefreshHealth: () => void;
}

const EASE_OUT: [number, number, number, number] = [0.22, 1, 0.36, 1];

function getInitials(name?: string): string {
  const parts = (name || "")
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (!parts.length) return "K";
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

export function Sidebar({
  open,
  collapsed,
  onClose,
  onToggleCollapse,
  view,
  onChangeView,
  pinned,
  grouped,
  archived = [],
  showArchived = false,
  onToggleShowArchived,
  onToggleArchive,
  convsCount,
  activeConvId,
  isGenerating,
  health,
  userName = "Käyttäjä",
  onLogout,
  onNewConversation,
  onSelectConversation,
  onPatchConversation,
  onRequestRename,
  onRequestDelete,
  onRefreshHealth,
}: SidebarProps) {
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const searchInputRef = useRef<HTMLInputElement>(null);

  const normalizedQuery = searchQuery.trim().toLowerCase();
  const activeLlm = health?.llm || "";
  const statusLabel = health
    ? health.embeddings
      ? `${activeLlm} / ${health.embeddings}`
      : activeLlm || "Yhdistetty"
    : "Ei yhteyttä";
  const displayName = userName.trim() || "Käyttäjä";
  const initials = getInitials(displayName);

  useEffect(() => {
    if (searchOpen && !collapsed) {
      searchInputRef.current?.focus();
    }
  }, [searchOpen, collapsed]);

  useEffect(() => {
    if (collapsed) {
      setSearchOpen(false);
    }
  }, [collapsed]);

  const matchesSearch = (c: ConversationSummary) => {
    if (!normalizedQuery) return true;
    const inTitle = c.title.toLowerCase().includes(normalizedQuery);
    const inDocs = (c.doc_names || []).some((name) =>
      name.toLowerCase().includes(normalizedQuery)
    );
    return inTitle || inDocs;
  };

  const filteredPinned = pinned.filter(matchesSearch);
  const filteredGrouped = grouped
    .map((g) => ({ ...g, items: g.items.filter(matchesSearch) }))
    .filter((g) => g.items.length > 0);
  const filteredArchived = archived.filter(matchesSearch);
  const filteredTotal =
    filteredPinned.length +
    filteredGrouped.reduce((acc, g) => acc + g.items.length, 0) +
    (showArchived ? filteredArchived.length : 0);

  const handleSearchButtonClick = () => {
    if (searchOpen) {
      setSearchOpen(false);
      setSearchQuery("");
    } else {
      setSearchOpen(true);
    }
  };

  const renderConv = (c: ConversationSummary) => {
    const active = c.id === activeConvId && view === "chat";
    return (
      <div
        key={c.id}
        className={cx(
          "group relative flex items-center rounded-xl border transition-colors",
          active
            ? "border-white/[0.24] bg-white/[0.09] shadow-[inset_2px_0_0_0_rgba(255,255,255,0.9)]"
            : "border-transparent hover:border-white/[0.1] hover:bg-white/[0.04]"
        )}
      >
        <button
          type="button"
          onClick={() => onSelectConversation(c.id)}
          disabled={isGenerating}
          title={c.title}
          className={cx(
            "min-w-0 flex-1 truncate px-2.5 py-2 text-left text-[13px] outline-none transition-colors focus-visible:text-white disabled:opacity-60",
            active ? "font-medium text-white" : "text-zinc-300/90 group-hover:text-white"
          )}
          aria-current={active}
        >
          {c.title}
        </button>
        {c.pinned && !c.archived && (
          <Pin className="mr-2 h-3 w-3 shrink-0 text-zinc-400 group-hover:hidden group-has-[[data-state=open]]:hidden" />
        )}
        <Menu.Root>
          <Menu.Trigger asChild>
            <button
              type="button"
              aria-label="Keskustelun toiminnot"
              className="mr-1 hidden h-6 w-6 shrink-0 items-center justify-center rounded-md text-zinc-400 outline-none hover:bg-white/10 hover:text-white focus-visible:flex group-hover:flex data-[state=open]:flex data-[state=open]:bg-white/10 data-[state=open]:text-white"
            >
              <MoreHorizontal className="h-4 w-4" />
            </button>
          </Menu.Trigger>
          <Menu.Portal>
            <Menu.Content
              align="start"
              sideOffset={6}
              className="z-50 w-48 rounded-xl border border-white/[0.15] bg-[#0e1016] p-1 text-zinc-100 shadow-[0_18px_48px_-10px_rgba(0,0,0,0.95)]"
            >
              {!c.archived && (
                <Menu.Item
                  className={cx(
                    menuItem,
                    "text-zinc-200 data-[highlighted]:bg-white/[0.08] data-[highlighted]:text-white"
                  )}
                  onSelect={() => onPatchConversation(c.id, { pinned: !c.pinned })}
                >
                  {c.pinned ? (
                    <PinOff className="h-3.5 w-3.5 text-zinc-300" />
                  ) : (
                    <Pin className="h-3.5 w-3.5 text-zinc-300" />
                  )}
                  {c.pinned ? "Poista kiinnitys" : "Kiinnitä"}
                </Menu.Item>
              )}
              <Menu.Item
                className={cx(
                  menuItem,
                  "text-zinc-200 data-[highlighted]:bg-white/[0.08] data-[highlighted]:text-white"
                )}
                onSelect={() => onRequestRename(c)}
              >
                <Pencil className="h-3.5 w-3.5 text-zinc-300" />
                Nimeä uudelleen
              </Menu.Item>
              {onToggleArchive && (
                <Menu.Item
                  className={cx(
                    menuItem,
                    "text-zinc-200 data-[highlighted]:bg-white/[0.08] data-[highlighted]:text-white"
                  )}
                  onSelect={() => onToggleArchive(c)}
                >
                  {c.archived ? (
                    <>
                      <ArchiveRestore className="h-3.5 w-3.5 text-zinc-300" />
                      Palauta arkistosta
                    </>
                  ) : (
                    <>
                      <Archive className="h-3.5 w-3.5 text-zinc-300" />
                      Arkistoi
                    </>
                  )}
                </Menu.Item>
              )}
              <Menu.Separator className="my-1 h-px bg-white/[0.1]" />
              <Menu.Item
                className={cx(
                  menuItem,
                  "text-rose-300 data-[highlighted]:bg-rose-500/20 data-[highlighted]:text-rose-200"
                )}
                onSelect={() => onRequestDelete(c)}
              >
                <Trash2 className="h-3.5 w-3.5" />
                Poista
              </Menu.Item>
            </Menu.Content>
          </Menu.Portal>
        </Menu.Root>
      </div>
    );
  };

  const sectionLabel =
    "px-2.5 pb-1.5 pt-4 text-[11px] font-semibold uppercase tracking-wider text-zinc-500";

  return (
    <>
      <AnimatePresence>
        {open && !collapsed && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.16, ease: EASE_OUT }}
            className="fixed inset-0 z-30 bg-black/75 backdrop-blur-[2px] md:hidden"
            onClick={onClose}
          />
        )}
      </AnimatePresence>

      <AnimatePresence initial={false}>
        {!collapsed && (
          <motion.aside
            key="sidebar"
            initial={{ x: -24, opacity: 0 }}
            animate={{ x: 0, opacity: 1 }}
            exit={{ x: -24, opacity: 0 }}
            transition={{ duration: 0.24, ease: EASE_OUT }}
            className={cx(
              "relative fixed inset-y-0 left-0 z-40 flex w-72 flex-col overflow-hidden border-r border-white/[0.11] bg-[#06070a] text-zinc-100 md:static",
              open ? "translate-x-0" : "-translate-x-full md:translate-x-0"
            )}
          >
            {/* Hienovarainen satiininen valokiilto ylhäällä */}
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-x-0 top-0 h-36 bg-[radial-gradient(ellipse_85%_65%_at_35%_0%,rgba(255,255,255,0.055),transparent_75%)]"
            />

            <div className="relative flex items-center justify-between gap-2 px-4 pb-3 pt-4">
              <div className="flex min-w-0 items-center gap-2.5">
                <div className="grid h-7 w-7 shrink-0 place-items-center rounded-lg border border-white/[0.2] bg-white text-[13px] font-bold text-black shadow-sm">
                  R
                </div>
                <span className="truncate text-sm font-semibold tracking-tight text-white">
                  RAG Engine
                </span>
              </div>

              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={handleSearchButtonClick}
                  aria-label="Hae keskusteluista"
                  title="Hae keskusteluista"
                  className={cx(
                    "grid h-7 w-7 shrink-0 place-items-center rounded-lg text-zinc-400 transition-colors hover:bg-white/[0.08] hover:text-white",
                    searchOpen && "border border-white/[0.22] bg-white/[0.1] text-white"
                  )}
                >
                  <Search className="h-4 w-4" />
                </button>

                <button
                  type="button"
                  onClick={onToggleCollapse}
                  aria-label="Piilota sivupalkki"
                  title="Piilota sivupalkki"
                  className="grid h-7 w-7 shrink-0 place-items-center rounded-lg text-zinc-400 transition-colors hover:bg-white/[0.08] hover:text-white"
                >
                  <PanelLeftClose className="h-4 w-4" />
                </button>
              </div>
            </div>

            <AnimatePresence initial={false}>
              {searchOpen && (
                <motion.div
                  key="sidebar-search"
                  initial={{ height: 0, opacity: 0, y: -4 }}
                  animate={{ height: "auto", opacity: 1, y: 0 }}
                  exit={{ height: 0, opacity: 0, y: -4 }}
                  transition={{ duration: 0.18, ease: EASE_OUT }}
                  className="relative overflow-hidden px-3"
                >
                  <div className="pb-2.5">
                    <div className="flex h-9 items-center gap-2 rounded-xl border border-white/[0.13] bg-[#0d0f14] px-2.5 transition-colors focus-within:border-white/[0.3]">
                      <Search className="h-3.5 w-3.5 shrink-0 text-zinc-400" />
                      <input
                        ref={searchInputRef}
                        type="text"
                        value={searchQuery}
                        onChange={(e) => setSearchQuery(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === "Escape") {
                            setSearchQuery("");
                            setSearchOpen(false);
                          }
                        }}
                        placeholder="Hae keskusteluja tai liitteitä..."
                        className="min-w-0 flex-1 bg-transparent text-[13px] text-white outline-none placeholder:text-zinc-500"
                      />
                      {searchQuery && (
                        <button
                          type="button"
                          onClick={() => setSearchQuery("")}
                          aria-label="Tyhjennä haku"
                          className="grid h-5 w-5 shrink-0 place-items-center rounded text-zinc-400 hover:bg-white/10 hover:text-white"
                        >
                          <X className="h-3 w-3" />
                        </button>
                      )}
                    </div>
                  </div>
                </motion.div>
              )}
            </AnimatePresence>

            <div className="relative px-3">
              <Btn
                onClick={onNewConversation}
                disabled={isGenerating}
                className="w-full justify-start border-white/[0.14] bg-[#0d0f14] text-white hover:border-white/[0.28] hover:bg-white/[0.08]"
              >
                <Plus className="h-4 w-4 text-zinc-200" />
                Uusi keskustelu
              </Btn>
            </div>

            <nav className="relative mt-1 flex-1 overflow-y-auto px-3 pb-3 [scrollbar-color:rgba(255,255,255,0.16)_transparent] [scrollbar-width:thin]">
              {showArchived ? (
                <>
                  <div className="flex items-center justify-between px-2.5 pb-1.5 pt-4">
                    <p className="text-[11px] font-semibold uppercase tracking-wider text-zinc-500">
                      Arkistoidut ({filteredArchived.length})
                    </p>
                    {onToggleShowArchived && (
                      <button
                        type="button"
                        onClick={onToggleShowArchived}
                        className="text-[11px] font-medium text-zinc-400 transition-colors hover:text-white"
                      >
                        Takaisin
                      </button>
                    )}
                  </div>
                  {filteredArchived.length === 0 ? (
                    <p className="px-2.5 pt-4 text-[13px] leading-5 text-zinc-500">
                      Ei arkistoituja keskusteluja.
                    </p>
                  ) : (
                    <div className="space-y-0.5">{filteredArchived.map(renderConv)}</div>
                  )}
                </>
              ) : (
                <>
                  {convsCount === 0 && (
                    <motion.p
                      initial={{ opacity: 0 }}
                      animate={{ opacity: 1 }}
                      transition={{ duration: 0.25, ease: EASE_OUT }}
                      className="px-2.5 pt-6 text-[13px] leading-5 text-zinc-500"
                    >
                      Keskustelut näkyvät tässä, kun lähetät ensimmäisen kysymyksesi.
                    </motion.p>
                  )}
                  {convsCount > 0 && filteredTotal === 0 && (
                    <motion.p
                      initial={{ opacity: 0 }}
                      animate={{ opacity: 1 }}
                      transition={{ duration: 0.25, ease: EASE_OUT }}
                      className="px-2.5 pt-6 text-[13px] leading-5 text-zinc-500"
                    >
                      Hakusanalla ei löytynyt keskusteluja.
                    </motion.p>
                  )}
                  {filteredPinned.length > 0 && (
                    <motion.div
                      initial={{ opacity: 0, y: 6 }}
                      animate={{ opacity: 1, y: 0 }}
                      transition={{ duration: 0.24, ease: EASE_OUT }}
                    >
                      <p className={sectionLabel}>Kiinnitetyt</p>
                      <div className="space-y-0.5">{filteredPinned.map(renderConv)}</div>
                    </motion.div>
                  )}
                  {filteredGrouped.map((g, gIdx) => (
                    <motion.div
                      key={g.label}
                      initial={{ opacity: 0, y: 6 }}
                      animate={{ opacity: 1, y: 0 }}
                      transition={{ duration: 0.24, delay: gIdx * 0.04, ease: EASE_OUT }}
                    >
                      <p className={sectionLabel}>{g.label}</p>
                      <div className="space-y-0.5">{g.items.map(renderConv)}</div>
                    </motion.div>
                  ))}
                </>
              )}
            </nav>

            <div className="relative border-t border-white/[0.11] bg-[#050507] p-3">
              <button
                type="button"
                onClick={() => {
                  onChangeView(view === "admin" ? "chat" : "admin");
                  onClose();
                }}
                className={cx(
                  "flex w-full items-center gap-2.5 rounded-xl border px-2.5 py-2 text-[13px] transition-colors",
                  view === "admin"
                    ? "border-white/[0.24] bg-white/[0.09] font-medium text-white"
                    : "border-transparent text-zinc-300 hover:border-white/[0.1] hover:bg-white/[0.04] hover:text-white"
                )}
              >
                {view === "admin" ? (
                  <MessageSquare className="h-4 w-4 text-white" />
                ) : (
                  <Activity className="h-4 w-4 text-zinc-400" />
                )}
                {view === "admin" ? "Takaisin keskusteluun" : "Hakulokit"}
              </button>
              <button
                type="button"
                onClick={onRefreshHealth}
                title="Päivitä tila ja mallit"
                className="mt-1 flex w-full items-center gap-2.5 rounded-xl px-2.5 py-2 text-left text-xs text-zinc-500 transition-colors hover:bg-white/[0.04] hover:text-zinc-300"
              >
                <span
                  className={cx(
                    "h-2 w-2 shrink-0 rounded-full",
                    health
                      ? "bg-white shadow-[0_0_8px_rgba(255,255,255,0.55)]"
                      : "bg-zinc-700"
                  )}
                />
                <span className="truncate">{statusLabel}</span>
              </button>

              <div className="mt-2 border-t border-white/[0.08] pt-2">
                <Menu.Root>
                  <Menu.Trigger asChild>
                    <button
                      type="button"
                      disabled={isGenerating}
                      aria-label="Käyttäjävalikko"
                      className="flex w-full items-center gap-2.5 rounded-xl border border-transparent px-2 py-1.5 text-left transition-colors hover:border-white/[0.1] hover:bg-white/[0.05] data-[state=open]:border-white/[0.18] data-[state=open]:bg-white/[0.07] disabled:opacity-60"
                    >
                      <div className="grid h-8 w-8 shrink-0 place-items-center rounded-full border border-white/[0.2] bg-white/[0.12] text-xs font-semibold text-white">
                        {initials}
                      </div>
                      <span className="min-w-0 flex-1 truncate text-[13px] font-medium text-zinc-200">
                        {displayName}
                      </span>
                      <ChevronUp className="h-4 w-4 shrink-0 text-zinc-400" />
                    </button>
                  </Menu.Trigger>
                  <Menu.Portal>
                    <Menu.Content
                      align="start"
                      side="top"
                      sideOffset={8}
                      className="z-50 w-56 rounded-xl border border-white/[0.15] bg-[#0e1016] p-1 text-zinc-100 shadow-[0_18px_48px_-10px_rgba(0,0,0,0.95)]"
                    >
                      <div className="px-2.5 py-1.5 text-xs text-zinc-400">
                        Kirjautuneena: <span className="font-medium text-zinc-200">{displayName}</span>
                      </div>
                      {onToggleShowArchived && (
                        <Menu.Item
                          className={cx(
                            menuItem,
                            "text-zinc-200 data-[highlighted]:bg-white/[0.08] data-[highlighted]:text-white"
                          )}
                          onSelect={() => {
                            onToggleShowArchived();
                          }}
                        >
                          {showArchived ? (
                            <>
                              <ArchiveRestore className="h-3.5 w-3.5 text-zinc-300" />
                              Piilota arkistoidut
                            </>
                          ) : (
                            <>
                              <Archive className="h-3.5 w-3.5 text-zinc-300" />
                              Arkistoidut ({archived.length})
                            </>
                          )}
                        </Menu.Item>
                      )}
                      <Menu.Separator className="my-1 h-px bg-white/[0.1]" />
                      <Menu.Item
                        className={cx(
                          menuItem,
                          "text-rose-300 data-[highlighted]:bg-rose-500/20 data-[highlighted]:text-rose-200"
                        )}
                        onSelect={() => {
                          onClose();
                          onLogout?.();
                        }}
                      >
                        <LogOut className="h-3.5 w-3.5" />
                        Kirjaudu ulos
                      </Menu.Item>
                    </Menu.Content>
                  </Menu.Portal>
                </Menu.Root>
              </div>
            </div>
          </motion.aside>
        )}
      </AnimatePresence>
    </>
  );
}