import { useRef } from "react";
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

export function RightSidebar({
  documents,
  uploadingCount,
  disabled,
  onUploadFiles,
  onRequestDeleteDoc,
}: RightSidebarProps) {
  const fileInputRef = useRef<HTMLInputElement>(null);

  return (
    <aside className="hidden w-72 shrink-0 flex-col border-l border-white/[0.08] bg-[#050505] lg:flex">
      <div className="flex items-center justify-between px-4 pb-3 pt-4">
        <div>
          <h2 className="text-sm font-semibold tracking-tight text-white">
            Keskustelun liitteet
          </h2>
          <p className="mt-0.5 text-xs text-white/40">
            {documents.length > 0
              ? `${documents.length} liitettä mukana haussa`
              : "Ei liitettyjä dokumentteja"}
          </p>
        </div>
        <span className="rounded-md border border-white/10 bg-white/[0.03] px-2 py-0.5 text-xs tabular-nums text-white/60">
          {documents.length}
        </span>
      </div>

      <div className="px-3 pb-3">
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
          className="w-full justify-start"
        >
          <Paperclip className="h-4 w-4" />
          Liitä PDF-dokumentti
        </Btn>
      </div>

      <div className="min-h-0 flex-1 space-y-2 overflow-y-auto px-3 pb-4 [scrollbar-color:rgba(255,255,255,0.12)_transparent] [scrollbar-width:thin]">
        {uploadingCount > 0 && (
          <div className="flex items-center gap-2.5 rounded-xl border border-dashed border-white/15 bg-white/[0.02] px-3 py-2.5 text-xs text-white/60">
            <Loader2 className="h-4 w-4 shrink-0 animate-spin" />
            <span>Ladataan liitettä ({uploadingCount})...</span>
          </div>
        )}

        {documents.length === 0 && uploadingCount === 0 ? (
          <div className="rounded-xl border border-white/[0.06] bg-white/[0.02] p-3.5 text-xs leading-5 text-white/40">
            Liitetyt PDF-tiedostot näkyvät tässä ja pysyvät aktiivisina koko keskustelun ajan.
          </div>
        ) : (
          documents.map((doc) => {
            const key = doc.id || doc.doc_id || doc.name;
            return (
              <div
                key={key}
                className="group flex items-start gap-2.5 rounded-xl border border-white/10 bg-white/[0.03] p-3 transition-colors hover:bg-white/[0.05]"
              >
                <div className="mt-0.5 shrink-0">
                  {doc.status === "ready" ? (
                    <FileText className="h-4 w-4 text-white/70" />
                  ) : doc.status === "failed" ? (
                    <AlertCircle className="h-4 w-4 text-rose-400" />
                  ) : (
                    <Loader2 className="h-4 w-4 animate-spin text-white/60" />
                  )}
                </div>

                <div className="min-w-0 flex-1">
                  <p
                    className="truncate text-[13px] font-medium text-white/90"
                    title={doc.error || doc.name}
                  >
                    {doc.name}
                  </p>
                  <p className="mt-0.5 text-xs text-white/45">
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
                  onClick={() => onRequestDeleteDoc(doc)}
                  aria-label={`Poista ${doc.name}`}
                  title="Poista liite keskustelusta"
                  className="grid h-7 w-7 shrink-0 place-items-center rounded-lg text-white/40 transition-colors hover:bg-white/10 hover:text-rose-300"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </div>
            );
          })
        )}
      </div>
    </aside>
  );
}