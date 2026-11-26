import { useEffect, useRef } from "react";
import { motion } from "framer-motion";
import { ArrowUp, Loader2, Paperclip } from "lucide-react";

interface ComposerProps {
  uploadingCount: number;
  inputQuery: string;
  isGenerating: boolean;
  onChangeQuery: (value: string) => void;
  onSendQuery: () => void;
  onUploadFiles: (files: File[]) => void;
}

const EASE_OUT: [number, number, number, number] = [0.22, 1, 0.36, 1];

export function Composer({
  uploadingCount,
  inputQuery,
  isGenerating,
  onChangeQuery,
  onSendQuery,
  onUploadFiles,
}: ComposerProps) {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = Math.min(el.scrollHeight, 200) + "px";
  }, [inputQuery]);

  const canSend = Boolean(inputQuery.trim()) && !isGenerating;

  return (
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

          <div className="flex items-center justify-between px-2.5 pb-2.5 pt-1">
            <div className="flex items-center gap-2">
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
                className="grid h-8 w-8 place-items-center rounded-lg text-slate-400 transition-colors hover:bg-teal-400/[0.08] hover:text-teal-300"
              >
                <Paperclip className="h-4 w-4" />
              </button>
              {uploadingCount > 0 && (
                <span className="inline-flex items-center gap-1.5 text-xs text-teal-300/90">
                  <Loader2 className="h-3.5 w-3.5 animate-spin text-teal-400" />
                  Ladataan liitettä...
                </span>
              )}
            </div>

            <button
              type="button"
              onClick={onSendQuery}
              disabled={!canSend}
              aria-label="Lähetä"
              className="grid h-8 w-8 place-items-center rounded-lg bg-teal-400 text-slate-950 transition-all hover:bg-teal-300 disabled:bg-white/[0.06] disabled:text-slate-500"
            >
              {isGenerating ? (
                <Loader2 className="h-4 w-4 animate-spin text-teal-300" />
              ) : (
                <ArrowUp className="h-4 w-4" strokeWidth={2.25} />
              )}
            </button>
          </div>
        </div>

        <p className="mt-2 text-center text-[11px] text-slate-500">
          Enter lähettää, Shift + Enter rivinvaihdon · Tarkista tärkeät tiedot lähteistä.
        </p>
      </div>
    </motion.div>
  );
}