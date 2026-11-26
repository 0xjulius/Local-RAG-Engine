import { useRef } from "react";
import { motion } from "framer-motion";
import { AlertCircle, FileText, Loader2, Paperclip, Trash2 } from "lucide-react";
import type { DocumentItem } from "../types/rag";
import { Btn, cx } from "./ui/Primitives";

interface RightSidebarProps {
  documents: DocumentItem[];
  uploadingCount: number;
  disabled?: boolean;
  onUploadFiles: (files: File[]) => void;
  onRequestDeleteDoc: (doc: DocumentItem) => void;
}

const EASE_OUT: [number, number, number, number] = [0.22, 1, 0.36, 1];

export function RightSidebar({
  documents,
  uploadingCount,
  disabled,
  onUploadFiles,
  onRequestDeleteDoc,
}: RightSidebarProps) {
  const fileInputRef = useRef<HTMLInputElement>(null);

  return (
    <motion.aside
      initial={{ opacity: 0, x: 8 }}
      animate={{ opacity: 1, x: 0 }}
      transition={{ duration: 0.3, ease: EASE_OUT }}
      className="relative hidden w-72 shrink-0 flex-col overflow-hidden border-l border-white/[0.11] bg-[#06070a] text-zinc-100 lg:flex"
    >
      {/* Hienovarainen satiininen valokiilto ylhäällä */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-0 top-0 h-36 bg-[radial-gradient(ellipse_85%_65%_at_65%_0%,rgba(255,255,255,0.055),transparent_75%)]"
      />

      <div className="relative flex items-center justify-between px-4 pb-3 pt-4">
        <div>
          <h2 className="text-sm font-semibold tracking-tight text-white">
            Keskustelun liitteet
          </h2>
          <p className="mt-0.5 text-xs text-zinc-400">
            {documents.length > 0
              ? `${documents.length} liitettä mukana haussa`
              : "Ei liitettyjä dokumentteja"}
          </p>
        </div>
        <span
          className={cx(
            "rounded-md border px-2 py-0.5 text-xs font-medium tabular-nums transition-colors",
            documents.length > 0
              ? "border-white/[0.24] bg-white/[0.1] text-white"
              : "border-white/[0.12] bg-[#0d0f14] text-zinc-400"
          )}
        >
          {documents.length}
        </span>
      </div>

      <div className="relative px-3 pb-3">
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
        <Btn
          onClick={() => fileInputRef.current?.click()}
          disabled={disabled}
          className="w-full justify-start border-white/[0.14] bg-[#0d0f14] text-white hover:border-white/[0.28] hover:bg-white/[0.08]"
        >
          <Paperclip className="h-4 w-4 text-zinc-200" />
          Liitä PDF-dokumentti
        </Btn>
      </div>

      <div className="relative min-h-0 flex-1 space-y-2 overflow-y-auto px-3 pb-4 [scrollbar-color:rgba(255,255,255,0.16)_transparent] [scrollbar-width:thin]">
        {uploadingCount > 0 && (
          <motion.div
            initial={{ opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.22, ease: EASE_OUT }}
            className="flex items-center gap-2.5 rounded-xl border border-dashed border-white/[0.25] bg-white/[0.05] px-3 py-2.5 text-xs text-zinc-200"
          >
            <Loader2 className="h-4 w-4 shrink-0 animate-spin text-white" />
            <span>Ladataan liitettä ({uploadingCount})...</span>
          </motion.div>
        )}

        {documents.length === 0 && uploadingCount === 0 ? (
          <motion.div
            initial={{ opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.26, ease: EASE_OUT }}
            className="rounded-xl border border-white/[0.1] bg-[#0d0f14]/90 p-3.5 text-xs leading-5 text-zinc-400"
          >
            Liitetyt PDF-tiedostot näkyvät tässä ja pysyvät aktiivisina koko keskustelun ajan.
          </motion.div>
        ) : (
          documents.map((doc, idx) => {
            const key = doc.id || doc.doc_id || doc.name;
            const isActiveProcessing =
              doc.status === "processing" || doc.status === "queued";

            return (
              <motion.div
                key={key}
                initial={{ opacity: 0, y: 6 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.24, delay: idx * 0.03, ease: EASE_OUT }}
                className={cx(
                  "group flex items-start gap-2.5 rounded-xl border p-3 transition-colors",
                  doc.status === "failed"
                    ? "border-rose-400/35 bg-rose-950/35 hover:border-rose-400/50"
                    : isActiveProcessing
                    ? "border-white/[0.24] bg-[#0d0f14] hover:border-white/[0.34]"
                    : "border-white/[0.12] bg-[#0d0f14] hover:border-white/[0.22] hover:bg-[#12151d]"
                )}
              >
                <div className="mt-0.5 shrink-0">
                  {doc.status === "ready" ? (
                    <FileText className="h-4 w-4 text-zinc-200" />
                  ) : doc.status === "failed" ? (
                    <AlertCircle className="h-4 w-4 text-rose-400" />
                  ) : (
                    <Loader2 className="h-4 w-4 animate-spin text-white" />
                  )}
                </div>

                <div className="min-w-0 flex-1">
                  <p
                    className="truncate text-[13px] font-medium text-white"
                    title={doc.error || doc.name}
                  >
                    {doc.name}
                  </p>
                  <p
                    className={cx(
                      "mt-0.5 text-xs",
                      doc.status === "failed"
                        ? "text-rose-200"
                        : isActiveProcessing
                        ? "text-zinc-200"
                        : "text-zinc-400"
                    )}
                  >
                    {doc.status === "ready"
                      ? doc.pages
                        ? `Valmis · ${doc.pages} s.`
                        : "Valmis"
                      : doc.status === "processing"
                      ? "Indeksoidaan..."
                      : doc.status === "queued"
                      ? "Jonossa..."
                      : doc.status === "failed"
                      ? cx("Virhe", doc.error ? `: ${doc.error}` : "")
                      : ""}
                  </p>
                </div>

                <button
                  type="button"
                  onClick={() => onRequestDeleteDoc(doc)}
                  aria-label={`Poista ${doc.name}`}
                  title="Poista liite keskustelusta"
                  className="grid h-7 w-7 shrink-0 place-items-center rounded-lg text-zinc-400 transition-colors hover:bg-rose-500/20 hover:text-rose-200"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </motion.div>
            );
          })
        )}
      </div>
    </motion.aside>
  );
}