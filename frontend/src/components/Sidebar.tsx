import { useEffect, useRef, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import * as Menu from "@radix-ui/react-dropdown-menu";
import {
  Activity,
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
  convsCount: number;
  activeConvId: string | null;
  isGenerating: boolean;
  health: HealthStatus | null;
  onNewConversation: () => void;
  onSelectConversation: (id: string) => void;
  onPatchConversation: (id: string, patch: Override) => void;
  onRequestRename: (conv: ConversationSummary) => void;
  onRequestDelete: (conv: ConversationSummary) => void;
  onRefreshHealth: () => void;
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
  convsCount,
  activeConvId,
  isGenerating,
  health,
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
  const filteredTotal =
    filteredPinned.length + filteredGrouped.reduce((acc, g) => acc + g.items.length, 0);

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
          "group relative flex items-center rounded-lg transition-colors",
          active ? "bg-white/[0.08]" : "hover:bg-white/[0.04]"
        )}
      >
        <button
          onClick={() => onSelectConversation(c.id)}
          disabled={isGenerating}
          title={c.title}
          className="min-w-0 flex-1 truncate px-2.5 py-2 text-left text-[13px] text-white/75 outline-none focus-visible:text-white disabled:opacity-60 group-hover:text-white aria-[current=true]:text-white"
          aria-current={active}
        >
          {c.title}
        </button>
        {c.pinned && (
          <Pin className="mr-2 h-3 w-3 shrink-0 text-white/30 group-hover:hidden group-has-[[data-state=open]]:hidden" />
        )}
        <Menu.Root>
          <Menu.Trigger asChild>
            <button
              aria-label="Keskustelun toiminnot"
              className="mr-1 hidden h-6 w-6 shrink-0 items-center justify-center rounded-md text-white/50 outline-none hover:bg-white/10 hover:text-white focus-visible:flex group-hover:flex data-[state=open]:flex data-[state=open]:bg-white/10"
            >
              <MoreHorizontal className="h-4 w-4" />
            </button>
          </Menu.Trigger>
          <Menu.Portal>
            <Menu.Content
              align="start"
              sideOffset={6}
              className="z-50 w-44 rounded-xl border border-white/10 bg-[#0a0a0a] p-1 shadow-[0_16px_48px_-8px_rgba(0,0,0,0.9)]"
            >
              <Menu.Item
                className={menuItem}
                onSelect={() => onPatchConversation(c.id, { pinned: !c.pinned })}
              >
                {c.pinned ? <PinOff className="h-3.5 w-3.5" /> : <Pin className="h-3.5 w-3.5" />}
                {c.pinned ? "Poista kiinnitys" : "Kiinnitä"}
              </Menu.Item>
              <Menu.Item
                className={menuItem}
                onSelect={() => onRequestRename(c)}
              >
                <Pencil className="h-3.5 w-3.5" />
                Nimeä uudelleen
              </Menu.Item>
              <Menu.Separator className="my-1 h-px bg-white/10" />
              <Menu.Item
                className={cx(menuItem, "text-rose-400 data-[highlighted]:text-rose-300")}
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

  const sectionLabel = "px-2.5 pb-1.5 pt-4 text-xs font-medium text-white/35";

  return (
    <>
      <AnimatePresence>
        {open && !collapsed && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.15 }}
            className="fixed inset-0 z-30 bg-black/60 md:hidden"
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
            transition={{ duration: 0.18, ease: [0.2, 0, 0, 1] }}
            className={cx(
              "fixed inset-y-0 left-0 z-40 flex w-72 flex-col border-r border-white/[0.08] bg-[#050505] md:static",
              open ? "translate-x-0" : "-translate-x-full md:translate-x-0"
            )}
          >
            <div className="flex items-center justify-between gap-2 px-4 pb-3 pt-4">
              <div className="flex min-w-0 items-center gap-2.5">
                <div className="grid h-7 w-7 shrink-0 place-items-center rounded-lg border border-white/15 bg-white/[0.04] text-[13px] font-bold">
                  R
                </div>
                <span className="truncate text-sm font-semibold tracking-tight">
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
                    "grid h-7 w-7 shrink-0 place-items-center rounded-lg text-white/55 transition-colors hover:bg-white/[0.08] hover:text-white",
                    searchOpen && "bg-white/[0.08] text-white"
                  )}
                >
                  <Search className="h-4 w-4" />
                </button>

                <button
                  type="button"
                  onClick={onToggleCollapse}
                  aria-label="Piilota sivupalkki"
                  title="Piilota sivupalkki"
                  className="grid h-7 w-7 shrink-0 place-items-center rounded-lg text-white/55 transition-colors hover:bg-white/[0.08] hover:text-white"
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
                  transition={{ duration: 0.16, ease: [0.2, 0, 0, 1] }}
                  className="overflow-hidden px-3"
                >
                  <div className="pb-2.5">
                    <div className="flex h-9 items-center gap-2 rounded-lg border border-white/10 bg-white/[0.03] px-2.5 focus-within:border-white/25">
                      <Search className="h-3.5 w-3.5 shrink-0 text-white/40" />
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
                        className="min-w-0 flex-1 bg-transparent text-[13px] text-white outline-none placeholder:text-white/30"
                      />
                      {searchQuery && (
                        <button
                          type="button"
                          onClick={() => setSearchQuery("")}
                          aria-label="Tyhjennä haku"
                          className="grid h-5 w-5 shrink-0 place-items-center rounded text-white/40 hover:bg-white/10 hover:text-white"
                        >
                          <X className="h-3 w-3" />
                        </button>
                      )}
                    </div>
                  </div>
                </motion.div>
              )}
            </AnimatePresence>

            <div className="px-3">
              <Btn
                onClick={onNewConversation}
                disabled={isGenerating}
                className="w-full justify-start"
              >
                <Plus className="h-4 w-4" />
                Uusi keskustelu
              </Btn>
            </div>

            <nav className="mt-1 flex-1 overflow-y-auto px-3 pb-3 [scrollbar-color:rgba(255,255,255,0.12)_transparent] [scrollbar-width:thin]">
              {convsCount === 0 && (
                <p className="px-2.5 pt-6 text-[13px] leading-5 text-white/35">
                  Keskustelut näkyvät tässä, kun lähetät ensimmäisen kysymyksesi.
                </p>
              )}
              {convsCount > 0 && filteredTotal === 0 && (
                <p className="px-2.5 pt-6 text-[13px] leading-5 text-white/35">
                  Hakusanalla ei löytynyt keskusteluja.
                </p>
              )}
              {filteredPinned.length > 0 && (
                <>
                  <p className={sectionLabel}>Kiinnitetyt</p>
                  <div className="space-y-0.5">{filteredPinned.map(renderConv)}</div>
                </>
              )}
              {filteredGrouped.map((g) => (
                <div key={g.label}>
                  <p className={sectionLabel}>{g.label}</p>
                  <div className="space-y-0.5">{g.items.map(renderConv)}</div>
                </div>
              ))}
            </nav>

            <div className="border-t border-white/[0.08] p-3">
              <button
                type="button"
                onClick={() => {
                  onChangeView(view === "admin" ? "chat" : "admin");
                  onClose();
                }}
                className={cx(
                  "flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-[13px] transition-colors",
                  view === "admin"
                    ? "bg-white/[0.08] text-white"
                    : "text-white/60 hover:bg-white/[0.04] hover:text-white"
                )}
              >
                {view === "admin" ? (
                  <MessageSquare className="h-4 w-4" />
                ) : (
                  <Activity className="h-4 w-4" />
                )}
                {view === "admin" ? "Takaisin keskusteluun" : "Hakulokit"}
              </button>
              <button
                type="button"
                onClick={onRefreshHealth}
                title="Päivitä tila"
                className="mt-1 flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-xs text-white/40 hover:text-white/70"
              >
                <span
                  className={cx(
                    "h-1.5 w-1.5 rounded-full",
                    health ? "bg-emerald-400" : "bg-white/25"
                  )}
                />
                <span className="truncate">
                  {health ? `${health.llm} / ${health.embeddings}` : "Ei yhteyttä"}
                </span>
              </button>
            </div>
          </motion.aside>
        )}
      </AnimatePresence>
    </>
  );
}