import { useEffect, useRef } from "react";
import { ArrowUp, Loader2, Paperclip } from "lucide-react";

interface ComposerProps {
  uploadingCount: number;
  inputQuery: string;
  isGenerating: boolean;
  onChangeQuery: (value: string) => void;
  onSendQuery: () => void;
  onUploadFiles: (files: File[]) => void;
}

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

  return (
    <div className="shrink-0 px-6 pb-5 pt-2">
      <div className="mx-auto max-w-3xl">
        <div className="rounded-2xl border border-white/10 bg-white/[0.03] transition-colors focus-within:border-white/25">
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
            className="block max-h-[200px] w-full resize-none bg-transparent px-4 pb-1 pt-3.5 text-[15px] leading-6 text-white outline-none placeholder:text-white/30"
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
                onClick={() => fileInputRef.current?.click()}
                aria-label="Liitä PDF"
                title="Liitä PDF keskusteluun"
                className="grid h-8 w-8 place-items-center rounded-lg text-white/55 transition-colors hover:bg-white/[0.08] hover:text-white"
              >
                <Paperclip className="h-4 w-4" />
              </button>
              {uploadingCount > 0 && (
                <span className="inline-flex items-center gap-1.5 text-xs text-white/50">
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  Ladataan liitettä...
                </span>
              )}
            </div>

            <button
              onClick={onSendQuery}
              disabled={!inputQuery.trim() || isGenerating}
              aria-label="Lähetä"
              className="grid h-8 w-8 place-items-center rounded-lg bg-white text-black transition-opacity hover:bg-white/90 disabled:bg-white/10 disabled:text-white/30"
            >
              {isGenerating ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <ArrowUp className="h-4 w-4" strokeWidth={2.25} />
              )}
            </button>
          </div>
        </div>
        <p className="mt-2 text-center text-[11px] text-white/25">
          Keskustelun aktiiviset liitteet näkyvät oikeassa palkissa. Tarkista tärkeät tiedot lähteistä.
        </p>
      </div>
    </div>
  );
}