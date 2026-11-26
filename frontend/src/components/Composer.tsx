import { useEffect, useRef, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { ArrowUp, Check, Cpu, Loader2, Paperclip, X } from "lucide-react";

interface ComposerProps {
  uploadingCount: number;
  inputQuery: string;
  isGenerating: boolean;
  models: string[];
  selectedModel: string;
  onSelectModel: (model: string) => void;
  onChangeQuery: (value: string) => void;
  onSendQuery: () => void;
  onUploadFiles: (files: File[]) => void;
}

const EASE_OUT: [number, number, number, number] = [0.22, 1, 0.36, 1];
const EASE_IN_OUT: [number, number, number, number] = [0.4, 0, 0.2, 1];

export function Composer({
  uploadingCount,
  inputQuery,
  isGenerating,
  models,
  selectedModel,
  onSelectModel,
  onChangeQuery,
  onSendQuery,
  onUploadFiles,
}: ComposerProps) {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const pickerRef = useRef<HTMLDivElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const [menuOpen, setMenuOpen] = useState(false);
  const [pendingModel, setPendingModel] = useState<string | null>(null);

  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = Math.min(el.scrollHeight, 200) + "px";
  }, [inputQuery]);

  const activeModel = selectedModel || models[0] || "local-model";
  const modelOptions = models.length > 0 ? models : [activeModel];
  const canSwitchModel = !isGenerating && modelOptions.length > 1;
  const canSend = Boolean(inputQuery.trim()) && !isGenerating;

  useEffect(() => {
    if (isGenerating || !canSwitchModel) {
      setMenuOpen(false);
      setPendingModel(null);
    }
  }, [isGenerating, canSwitchModel]);

  useEffect(() => {
    if (!menuOpen && !pendingModel) return;

    const handlePointerDown = (e: MouseEvent) => {
      if (pendingModel) return;
      if (pickerRef.current && !pickerRef.current.contains(e.target as Node)) {
        setMenuOpen(false);
      }
    };

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        if (pendingModel) {
          setPendingModel(null);
        } else {
          setMenuOpen(false);
        }
      }
    };

    document.addEventListener("mousedown", handlePointerDown);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("mousedown", handlePointerDown);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [menuOpen, pendingModel]);

  const confirmModelSwitch = () => {
    if (!pendingModel) return;
    onSelectModel(pendingModel);
    setPendingModel(null);
    setMenuOpen(false);
  };

  return (
    <>
      <motion.div
        initial={{ opacity: 0, y: 10 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.32, ease: EASE_OUT }}
        className="relative shrink-0 bg-gradient-to-t from-[#0b0d11] via-[#0b0d11]/95 to-transparent px-6 pb-5 pt-2"
      >
        <div className="mx-auto max-w-3xl">
          <div className="rounded-2xl border border-white/[0.08] bg-[#12161e]/95 shadow-[0_14px_38px_-16px_rgba(0,0,0,0.85)] transition-all duration-200 focus-within:border-teal-400/45 focus-within:bg-[#141923] focus-within:shadow-[0_0_0_1px_rgba(45,212,191,0.16),0_16px_40px_-16px_rgba(0,0,0,0.9)]">
            <textarea
              ref={textareaRef}
              rows={1}
              value={inputQuery}
              onChange={(e) => onChangeQuery(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
                  e.preventDefault();
                  onSendQuery();
                }
              }}
              placeholder="Kirjoita kysymyksesi..."
              disabled={isGenerating}
              className="block max-h-[200px] w-full resize-none bg-transparent px-4 pb-1 pt-3.5 text-[15px] leading-6 text-slate-100 outline-none placeholder:text-slate-500 disabled:opacity-60"
            />

            <div className="flex items-center justify-between gap-2 px-2.5 pb-2.5 pt-1">
              <div className="flex min-w-0 items-center gap-2">
                <input
                  ref={fileInputRef}
                  type="file"
                  accept=".pdf,application/pdf"
                  multiple
                  className="hidden"
                  onChange={(e) => {
                    if (e.target.files?.length) onUploadFiles(Array.from(e.target.files));
                    e.target.value = "";
                  }}
                />
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  aria-label="Liitä PDF"
                  title="Liitä PDF keskusteluun"
                  className="grid h-8 w-8 shrink-0 place-items-center rounded-lg text-slate-400 transition-colors hover:bg-teal-400/[0.08] hover:text-teal-300"
                >
                  <Paperclip className="h-4 w-4" />
                </button>

                {uploadingCount > 0 && (
                  <span className="inline-flex shrink-0 items-center gap-1.5 text-xs text-teal-300/90">
                    <Loader2 className="h-3.5 w-3.5 animate-spin text-teal-400" />
                    Ladataan liitettä...
                  </span>
                )}
              </div>

              <div className="flex shrink-0 items-center gap-2">
                <div ref={pickerRef} className="relative h-8 w-8 shrink-0">
                  <button
                    type="button"
                    onClick={() => canSwitchModel && setMenuOpen((prev) => !prev)}
                    disabled={!canSwitchModel}
                    aria-label="Vaihda kielimalli"
                    aria-expanded={menuOpen}
                    title={
                      canSwitchModel
                        ? `Vaihda kielimalli (nyt: ${activeModel})`
                        : `Aktiivinen malli: ${activeModel}`
                    }
                    className={`grid h-8 w-8 place-items-center rounded-lg border text-teal-300 transition-colors ${
                      menuOpen
                        ? "border-teal-400/50 bg-teal-400/15 text-teal-200"
                        : "border-white/[0.08] bg-[#0d1017] hover:border-teal-400/40 hover:bg-teal-400/[0.08] hover:text-teal-200"
                    } disabled:cursor-default disabled:border-white/[0.08] disabled:bg-[#0d1017] disabled:text-slate-400 disabled:hover:bg-[#0d1017]`}
                  >
                    <Cpu className="h-4 w-4" />
                  </button>

                  <AnimatePresence>
                    {menuOpen && (
                      <motion.div
                        role="listbox"
                        aria-label="Saatavilla olevat kielimallit"
                        initial={{ opacity: 0, y: 6, scale: 0.98 }}
                        animate={{ opacity: 1, y: 0, scale: 1 }}
                        exit={{ opacity: 0, y: 4, scale: 0.98 }}
                        transition={{ duration: 0.16, ease: EASE_IN_OUT }}
                        className="absolute bottom-10 right-0 z-50 min-w-[240px] max-w-[340px] rounded-xl border border-white/[0.14] bg-[#0e121a] p-1.5 shadow-[0_18px_42px_-10px_rgba(0,0,0,0.95)]"
                      >
                        <div className="px-2.5 py-1 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                          Kielimalli
                        </div>
                        <div className="max-h-60 space-y-0.5 overflow-y-auto">
                          {modelOptions.map((modelName) => {
                            const isSelected = modelName === activeModel;
                            return (
                              <button
                                key={modelName}
                                type="button"
                                role="option"
                                aria-selected={isSelected}
                                onClick={() => {
                                  setMenuOpen(false);
                                  if (!isSelected) {
                                    setPendingModel(modelName);
                                  }
                                }}
                                className={`flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-2 text-left text-[13px] transition-colors ${
                                  isSelected
                                    ? "bg-teal-400/15 font-medium text-teal-200"
                                    : "text-slate-200 hover:bg-white/[0.06] hover:text-white"
                                }`}
                              >
                                <span className="truncate">{modelName}</span>
                                {isSelected && <Check className="h-4 w-4 shrink-0 text-teal-300" />}
                              </button>
                            );
                          })}
                        </div>
                      </motion.div>
                    )}
                  </AnimatePresence>
                </div>

                <button
                  type="button"
                  onClick={onSendQuery}
                  disabled={!canSend}
                  aria-label="Lähetä"
                  className="grid h-8 w-8 shrink-0 place-items-center rounded-lg bg-teal-400 text-slate-950 transition-all hover:bg-teal-300 disabled:bg-white/[0.06] disabled:text-slate-400"
                >
                  {isGenerating ? (
                    <Loader2 className="h-4 w-4 animate-spin text-slate-200" />
                  ) : (
                    <ArrowUp className="h-4 w-4" strokeWidth={2.25} />
                  )}
                </button>
              </div>
            </div>
          </div>

          <p className="mt-2 text-center text-[11px] text-slate-500">
            Enter lähettää, Shift + Enter rivinvaihdon · Tarkista tärkeät tiedot lähteistä.
          </p>
        </div>
      </motion.div>

      <AnimatePresence>
        {pendingModel && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.2, ease: EASE_IN_OUT }}
            className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 px-4 backdrop-blur-[2px]"
            onClick={() => setPendingModel(null)}
          >
            <motion.div
              role="dialog"
              aria-modal="true"
              aria-labelledby="model-switch-title"
              initial={{ opacity: 0, scale: 0.96, y: 8 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.96, y: 8 }}
              transition={{ duration: 0.2, ease: EASE_OUT }}
              onClick={(e) => e.stopPropagation()}
              className="w-full max-w-md rounded-2xl border border-white/[0.14] bg-[#12161e] p-6 text-slate-100 shadow-[0_24px_60px_-12px_rgba(0,0,0,0.95)]"
            >
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-center gap-3">
                  <div className="grid h-10 w-10 shrink-0 place-items-center rounded-xl border border-teal-400/25 bg-teal-400/10 text-teal-300">
                    <Cpu className="h-5 w-5" />
                  </div>
                  <div>
                    <h2 id="model-switch-title" className="text-lg font-semibold leading-snug text-white">
                      Haluatko vaihtaa tähän malliin?
                    </h2>
                    <p className="mt-1 text-sm leading-relaxed text-slate-400">
                      Uusi malli otetaan käyttöön seuraavissa kysymyksissä.
                    </p>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => setPendingModel(null)}
                  aria-label="Sulje"
                  className="grid h-8 w-8 shrink-0 place-items-center rounded-lg text-slate-400 transition-colors hover:bg-white/[0.06] hover:text-slate-200"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>

              <div className="mt-5 rounded-xl border border-white/[0.1] bg-[#0c0f15] px-4 py-3">
                <div className="text-xs font-medium text-slate-400">Valittu malli</div>
                <div className="mt-1 break-all font-mono text-sm font-semibold text-teal-200">
                  {pendingModel}
                </div>
              </div>

              <div className="mt-6 grid grid-cols-2 gap-3">
                <button
                  type="button"
                  onClick={() => setPendingModel(null)}
                  className="flex h-11 w-full items-center justify-center rounded-xl border border-white/[0.14] bg-white/[0.04] px-4 text-[15px] font-semibold text-slate-200 transition-colors hover:border-white/[0.24] hover:bg-white/[0.09] hover:text-white"
                >
                  Peruuta
                </button>
                <button
                  type="button"
                  onClick={confirmModelSwitch}
                  className="flex h-11 w-full items-center justify-center rounded-xl bg-teal-400 px-4 text-[15px] font-semibold text-slate-950 shadow-[0_8px_24px_-6px_rgba(45,212,191,0.55)] transition-colors hover:bg-teal-300"
                >
                  Vaihda malli
                </button>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </>
  );
}