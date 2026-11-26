import { Loader2 } from "lucide-react";
import type { ConversationSummary, DocumentItem, SearchLog } from "../types/rag";
import { Btn, Markdown, Modal } from "./ui/Primitives";

interface AppModalsProps {
  renameTarget: ConversationSummary | null;
  renameValue: string;
  onChangeRenameValue: (v: string) => void;
  onCloseRename: () => void;
  onConfirmRename: () => void;

  deleteConvTarget: ConversationSummary | null;
  onCloseDeleteConv: () => void;
  onConfirmDeleteConv: () => void;

  deleteDocTarget: DocumentItem | null;
  onCloseDeleteDoc: () => void;
  onConfirmDeleteDoc: () => void;

  selectedLog: SearchLog | null;
  isLogDetailLoading: boolean;
  onCloseLog: () => void;
  onOpenLogConversation: (log: SearchLog) => void;
}

export function AppModals({
  renameTarget,
  renameValue,
  onChangeRenameValue,
  onCloseRename,
  onConfirmRename,
  deleteConvTarget,
  onCloseDeleteConv,
  onConfirmDeleteConv,
  deleteDocTarget,
  onCloseDeleteDoc,
  onConfirmDeleteDoc,
  selectedLog,
  isLogDetailLoading,
  onCloseLog,
  onOpenLogConversation,
}: AppModalsProps) {
  return (
    <>
      <Modal
        open={!!renameTarget}
        onOpenChange={(o) => !o && onCloseRename()}
        title="Nimeä keskustelu uudelleen"
      >
        <form
          onSubmit={(e) => {
            e.preventDefault();
            onConfirmRename();
          }}
        >
          <label
            htmlFor="rename"
            className="mb-1.5 block text-xs font-medium text-zinc-400"
          >
            Nimi
          </label>
          <input
            id="rename"
            autoFocus
            value={renameValue}
            onChange={(e) => onChangeRenameValue(e.target.value)}
            onFocus={(e) => e.currentTarget.select()}
            maxLength={120}
            className="h-10 w-full rounded-lg border border-white/[0.13] bg-[#090b10] px-3 text-sm text-white outline-none transition-colors placeholder:text-zinc-500 focus:border-white/30"
          />
          <div className="mt-5 flex justify-end gap-2">
            <Btn type="button" onClick={onCloseRename}>
              Peruuta
            </Btn>
            <Btn type="submit" variant="primary" disabled={!renameValue.trim()}>
              Tallenna
            </Btn>
          </div>
        </form>
      </Modal>

      <Modal
        open={!!deleteConvTarget}
        onOpenChange={(o) => !o && onCloseDeleteConv()}
        title="Poistetaanko keskustelu?"
        description={`”${deleteConvTarget?.title ?? ""}” ja sen liitteet poistetaan pysyvästi. Toimintoa ei voi perua.`}
      >
        <div className="flex justify-end gap-2">
          <Btn onClick={onCloseDeleteConv}>Peruuta</Btn>
          <Btn variant="danger" onClick={onConfirmDeleteConv}>
            Poista keskustelu
          </Btn>
        </div>
      </Modal>

      <Modal
        open={!!deleteDocTarget}
        onOpenChange={(o) => !o && onCloseDeleteDoc()}
        title="Poistetaanko liite?"
        description={`${deleteDocTarget?.name ?? ""} poistetaan tästä keskustelusta. Aiemmat vastaukset säilyvät.`}
      >
        <div className="flex justify-end gap-2">
          <Btn onClick={onCloseDeleteDoc}>Peruuta</Btn>
          <Btn variant="danger" onClick={onConfirmDeleteDoc}>
            Poista liite
          </Btn>
        </div>
      </Modal>

      <Modal
        open={!!selectedLog || isLogDetailLoading}
        onOpenChange={(o) => !o && onCloseLog()}
        title={selectedLog?.question ?? "Ladataan"}
        description={
          selectedLog
            ? `${new Date(selectedLog.ts * 1000).toLocaleString("fi-FI")}. Haku ${selectedLog.retrieval_ms} ms${
                selectedLog.total_ms ? `, yhteensä ${selectedLog.total_ms} ms` : ""
              }.`
            : undefined
        }
        wide
      >
        {isLogDetailLoading && !selectedLog ? (
          <div className="flex items-center gap-2.5 rounded-xl border border-white/[0.12] bg-[#090b10] p-4 text-sm text-zinc-400">
            <Loader2 className="h-4 w-4 animate-spin text-zinc-200" />
            <span>Ladataan hakulokin tietoja...</span>
          </div>
        ) : (
          selectedLog && (
            <>
              <div className="rounded-xl border border-white/[0.12] bg-[#090b10] p-4">
                {selectedLog.answer ? (
                  <Markdown>{selectedLog.answer}</Markdown>
                ) : (
                  <p className="text-sm text-zinc-400">
                    Vastausta ei tallennettu, kysely oli kesken tai epäonnistui.
                  </p>
                )}
                {selectedLog.error && (
                  <p className="mt-2 text-xs text-rose-400">{selectedLog.error}</p>
                )}
              </div>

              {selectedLog.sources && selectedLog.sources.length > 0 && (
                <div className="mt-3 grid gap-2 sm:grid-cols-2">
                  {selectedLog.sources.map((src) => (
                    <div
                      key={src.n}
                      className="rounded-xl border border-white/[0.12] bg-[#090b10] p-3 text-xs transition-colors hover:border-white/[0.2]"
                    >
                      <div className="flex items-center gap-2 font-medium text-white">
                        <span className="grid h-4 w-4 shrink-0 place-items-center rounded bg-white/[0.12] text-[10px] font-semibold text-white">
                          {src.n}
                        </span>
                        <span className="truncate">
                          {src.source}, s. {src.page ?? "?"}
                        </span>
                        <span className="ml-auto shrink-0 tabular-nums text-zinc-400">
                          {(src.score * 100).toFixed(1)} %
                        </span>
                      </div>
                      <p className="mt-1.5 line-clamp-3 leading-5 text-zinc-400">
                        {src.snippet}
                      </p>
                    </div>
                  ))}
                </div>
              )}

              <div className="mt-5 flex justify-end gap-2">
                <Btn onClick={onCloseLog}>Sulje</Btn>
                <Btn variant="primary" onClick={() => onOpenLogConversation(selectedLog)}>
                  Avaa keskustelu
                </Btn>
              </div>
            </>
          )
        )}
      </Modal>
    </>
  );
}