import { motion } from "framer-motion";
import { RefreshCw } from "lucide-react";
import type { SearchLog } from "../types/rag";
import { Btn, cx } from "./ui/Primitives";

interface AdminLogsViewProps {
  searchLogs: SearchLog[];
  isLogsLoading: boolean;
  onRefresh: () => void;
  onSelectLog: (id: string) => void;
}

const EASE_OUT: [number, number, number, number] = [0.22, 1, 0.36, 1];

export function AdminLogsView({
  searchLogs,
  isLogsLoading,
  onRefresh,
  onSelectLog,
}: AdminLogsViewProps) {
  return (
    <div className="relative min-h-0 flex-1 overflow-y-auto bg-[#050507] px-6 pb-10 pt-4 text-zinc-100 [scrollbar-color:rgba(255,255,255,0.18)_transparent] [scrollbar-width:thin]">
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-0 top-0 h-56 bg-[radial-gradient(ellipse_70%_55%_at_50%_-5%,rgba(255,255,255,0.06),transparent_75%)]"
      />

      <motion.div
        initial={{ opacity: 0, y: 8 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.28, ease: EASE_OUT }}
        className="relative mx-auto max-w-5xl"
      >
        <div className="flex items-end justify-between gap-4 pb-5 pt-2">
          <div>
            <h2 className="text-xl font-semibold tracking-tight text-white">
              Hakulokit
            </h2>
            <p className="mt-1 text-[13px] text-zinc-400">
              Viimeisimmät 100 kyselyä ja niiden suoritusajat.
            </p>
          </div>
          <Btn onClick={onRefresh} disabled={isLogsLoading}>
            <RefreshCw
              className={cx("h-3.5 w-3.5 text-zinc-200", isLogsLoading && "animate-spin")}
            />
            Päivitä
          </Btn>
        </div>

        <div className="overflow-x-auto rounded-xl border border-white/[0.13] bg-[#0d0f14] shadow-[0_20px_50px_-20px_rgba(0,0,0,0.95)]">
          <table className="w-full border-collapse text-left text-[13px]">
            <thead>
              <tr className="border-b border-white/[0.11] bg-[#090b10] text-xs font-medium text-zinc-400">
                {["Aika", "Kysymys", "Palaset", "Paras osuma", "Hakuviive"].map((h) => (
                  <th key={h} className="px-4 py-3 font-medium">
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-white/[0.08]">
              {searchLogs.length === 0 ? (
                <tr>
                  <td colSpan={5} className="px-4 py-10 text-center text-zinc-400">
                    {isLogsLoading ? "Ladataan hakulokeja..." : "Ei hakuja vielä."}
                  </td>
                </tr>
              ) : (
                searchLogs.map((log, idx) => {
                  const top = log.scores?.length ? Math.max(...log.scores) : 0;
                  return (
                    <tr
                      key={log.id ?? idx}
                      onClick={() => log.id && onSelectLog(log.id)}
                      className="cursor-pointer transition-colors hover:bg-white/[0.05]"
                    >
                      <td className="whitespace-nowrap px-4 py-3 tabular-nums text-zinc-400">
                        {new Date(log.ts * 1000).toLocaleTimeString("fi-FI")}
                      </td>
                      <td className="max-w-md truncate px-4 py-3 font-medium text-white">
                        {log.question}
                      </td>
                      <td className="px-4 py-3 tabular-nums text-zinc-300">
                        {log.retrieved}
                      </td>
                      <td className="px-4 py-3 tabular-nums">
                        <span className="rounded-full border border-white/[0.15] bg-white/[0.08] px-2.5 py-0.5 text-xs font-medium text-white">
                          {(top * 100).toFixed(1)} %
                        </span>
                      </td>
                      <td className="whitespace-nowrap px-4 py-3 tabular-nums text-zinc-400">
                        {log.retrieval_ms} ms
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </motion.div>
    </div>
  );
}