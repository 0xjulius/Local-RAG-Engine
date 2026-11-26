import { RefreshCw } from "lucide-react";
import type { SearchLog } from "../types/rag";
import { Btn, cx } from "./ui/Primitives";

interface AdminLogsViewProps {
  searchLogs: SearchLog[];
  isLogsLoading: boolean;
  onRefresh: () => void;
  onSelectLog: (id: string) => void;
}

export function AdminLogsView({
  searchLogs,
  isLogsLoading,
  onRefresh,
  onSelectLog,
}: AdminLogsViewProps) {
  return (
    <div className="min-h-0 flex-1 overflow-y-auto px-6 pb-10">
      <div className="mx-auto max-w-5xl">
        <div className="flex items-end justify-between pb-5 pt-2">
          <div>
            <h2 className="text-xl font-semibold tracking-tight">Hakulokit</h2>
            <p className="mt-1 text-[13px] text-white/45">
              Viimeisimmät 100 kyselyä ja niiden suoritusajat.
            </p>
          </div>
          <Btn onClick={onRefresh}>
            <RefreshCw className={cx("h-3.5 w-3.5", isLogsLoading && "animate-spin")} />
            Päivitä
          </Btn>
        </div>

        <div className="overflow-x-auto rounded-xl border border-white/10">
          <table className="w-full border-collapse text-left text-[13px]">
            <thead>
              <tr className="border-b border-white/10 text-white/40">
                {["Aika", "Kysymys", "Palaset", "Paras osuma", "Hakuviive"].map((h) => (
                  <th key={h} className="px-4 py-3 font-medium">
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-white/[0.06]">
              {searchLogs.length === 0 ? (
                <tr>
                  <td colSpan={5} className="px-4 py-10 text-center text-white/35">
                    Ei hakuja vielä.
                  </td>
                </tr>
              ) : (
                searchLogs.map((log, idx) => {
                  const top = log.scores?.length ? Math.max(...log.scores) : 0;
                  return (
                    <tr
                      key={log.id ?? idx}
                      onClick={() => log.id && onSelectLog(log.id)}
                      className="cursor-pointer transition-colors hover:bg-white/[0.03]"
                    >
                      <td className="whitespace-nowrap px-4 py-3 tabular-nums text-white/45">
                        {new Date(log.ts * 1000).toLocaleTimeString("fi-FI")}
                      </td>
                      <td className="max-w-md truncate px-4 py-3 text-white/90">
                        {log.question}
                      </td>
                      <td className="px-4 py-3 tabular-nums text-white/60">{log.retrieved}</td>
                      <td className="px-4 py-3 tabular-nums">
                        <span className="rounded-full border border-white/10 bg-white/[0.05] px-2 py-0.5 text-xs text-white/80">
                          {(top * 100).toFixed(1)} %
                        </span>
                      </td>
                      <td className="px-4 py-3 tabular-nums text-white/45">
                        {log.retrieval_ms} ms
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}