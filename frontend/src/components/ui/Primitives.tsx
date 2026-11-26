import {
  Children,
  cloneElement,
  Fragment,
  isValidElement,
  type ReactNode,
} from "react";
import * as Dialog from "@radix-ui/react-dialog";
import { AnimatePresence, motion } from "framer-motion";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";

const EASE_OUT: [number, number, number, number] = [0.22, 1, 0.36, 1];

export const PROSE =
  "prose prose-invert max-w-none text-[15.5px] leading-[1.72] text-zinc-200 sm:text-[16.5px] sm:leading-[1.75] " +
  "prose-p:my-3.5 prose-li:my-1.5 prose-ul:my-3.5 prose-ol:my-3.5 prose-hr:my-6 prose-hr:border-white/[0.12] " +
  "prose-headings:text-white prose-headings:font-semibold prose-headings:tracking-tight prose-h2:text-[18px] prose-h3:text-[16px] " +
  "prose-strong:text-white prose-a:text-white prose-a:underline-offset-4 " +
  "prose-code:font-mono prose-code:rounded prose-code:border prose-code:border-white/[0.1] prose-code:bg-white/[0.08] prose-code:px-1.5 prose-code:py-0.5 prose-code:text-[0.9em] prose-code:font-normal prose-code:text-zinc-100 prose-code:before:content-none prose-code:after:content-none " +
  "prose-pre:font-mono prose-pre:rounded-xl prose-pre:border prose-pre:border-white/[0.12] prose-pre:bg-[#0d0f14] prose-pre:text-[14px] " +
  "prose-th:px-3.5 prose-th:py-2 prose-th:text-left prose-th:text-[13.5px] prose-th:font-medium prose-th:text-white prose-td:px-3.5 prose-td:py-2 prose-td:text-[14.5px] prose-td:text-zinc-300 prose-thead:border-white/[0.12] prose-tr:border-white/[0.08]";

function formatCitations(
  node: ReactNode,
  onCitationClick?: (sourceNumber: number) => void
): ReactNode {
  if (typeof node === "string") {
    const merged = node.replace(/\[(\d+)\](?:\s*,\s*\[(\d+)\])+/g, (match) => {
      const nums = [...match.matchAll(/\[(\d+)\]/g)].map((m) => m[1]);
      return `[${nums.join(", ")}]`;
    });

    const parts = merged.split(/(\[\d+(?:\s*,\s*\d+)*\])/g);
    return parts.map((part, idx) => {
      const match = part.match(/^\[(\d+(?:\s*,\s*\d+)*)\]$/);
      if (!match) return part;

      const nums = match[1]
        .split(",")
        .map((s) => Number(s.trim()))
        .filter((n) => Number.isFinite(n) && n > 0);

      if (nums.length === 0) return part;

      return (
        <sup
          key={idx}
          className="ml-0.5 select-none align-baseline text-[11px] font-normal tracking-tight text-zinc-400"
        >
          {nums.map((num, nIdx) => (
            <Fragment key={`${num}-${nIdx}`}>
              {nIdx > 0 && <span className="text-zinc-500">,</span>}
              {onCitationClick ? (
                <button
                  type="button"
                  onClick={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    onCitationClick(num);
                  }}
                  title={`Avaa lähde ${num}`}
                  className="cursor-pointer rounded px-0.5 text-zinc-300 underline decoration-white/30 underline-offset-2 transition-colors hover:bg-white/[0.12] hover:text-white hover:decoration-white/70"
                >
                  {num}
                </button>
              ) : (
                <span>{num}</span>
              )}
            </Fragment>
          ))}
        </sup>
      );
    });
  }

  if (Array.isArray(node)) {
    return node.map((child, i) => (
      <Fragment key={i}>{formatCitations(child, onCitationClick)}</Fragment>
    ));
  }

  if (isValidElement<{ children?: ReactNode }>(node) && node.props.children) {
    if (
      node.type === "code" ||
      node.type === "pre" ||
      node.type === "a" ||
      node.type === "button"
    ) {
      return node;
    }
    return cloneElement(node, {
      children: formatCitations(node.props.children, onCitationClick),
    });
  }

  return node;
}

export function Markdown({
  children,
  onCitationClick,
}: {
  children: string;
  onCitationClick?: (sourceNumber: number) => void;
}) {
  const wrapTextChildren = (nodes: ReactNode) =>
    Children.map(nodes, (child) => formatCitations(child, onCitationClick));

  return (
    <div className={PROSE}>
      <ReactMarkdown
        remarkPlugins={[remarkGfm]}
        components={{
          p: ({ children }) => <p>{wrapTextChildren(children)}</p>,
          li: ({ children }) => <li>{wrapTextChildren(children)}</li>,
          td: ({ children }) => <td>{wrapTextChildren(children)}</td>,
          table: ({ children }) => (
            <div className="my-4 overflow-x-auto rounded-xl border border-white/[0.12] bg-[#0d0f14]">
              <table className="m-0 w-full">{children}</table>
            </div>
          ),
        }}
      >
        {children}
      </ReactMarkdown>
    </div>
  );
}

export const cx = (...c: (string | false | null | undefined)[]) =>
  c.filter(Boolean).join(" ");

export function groupLabel(ts: number) {
  const days = Math.floor((Date.now() - ts * 1000) / 86400000);
  if (days < 1 && new Date(ts * 1000).toDateString() === new Date().toDateString())
    return "Tänään";
  if (days <= 1) return "Eilen";
  if (days <= 7) return "Viimeiset 7 päivää";
  return "Vanhemmat";
}

export type BtnProps = React.ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: "primary" | "ghost" | "danger";
};

export function Btn({ variant = "ghost", className, ...p }: BtnProps) {
  return (
    <button
      {...p}
      className={cx(
        "inline-flex h-9 items-center justify-center gap-2 rounded-lg px-3.5 text-[13px] font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/35 disabled:cursor-not-allowed disabled:opacity-40",
        variant === "primary" && "bg-white text-black hover:bg-zinc-200",
        variant === "ghost" &&
          "border border-white/[0.13] bg-[#0d0f14] text-zinc-200 hover:border-white/[0.25] hover:bg-white/[0.07] hover:text-white",
        variant === "danger" && "bg-rose-500 text-white hover:bg-rose-400",
        className
      )}
    />
  );
}

export function Modal({
  open,
  onOpenChange,
  title,
  description,
  children,
  wide,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  title: string;
  description?: string;
  children: React.ReactNode;
  wide?: boolean;
}) {
  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <AnimatePresence>
        {open && (
          <Dialog.Portal forceMount>
            <Dialog.Overlay asChild>
              <motion.div
                className="fixed inset-0 z-50 bg-black/75 backdrop-blur-[2px]"
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                transition={{ duration: 0.16, ease: EASE_OUT }}
              />
            </Dialog.Overlay>
            <Dialog.Content asChild>
              <motion.div
                className={cx(
                  "fixed inset-x-0 top-[14vh] z-50 mx-auto max-h-[75vh] w-[calc(100%-2rem)] overflow-y-auto rounded-2xl border border-white/[0.14] bg-[#0d0f14] p-6 text-zinc-100 shadow-[0_0_0_1px_rgba(255,255,255,0.03),0_28px_80px_-12px_rgba(0,0,0,0.95)] focus:outline-none",
                  wide ? "max-w-3xl" : "max-w-md"
                )}
                initial={{ opacity: 0, y: 8, scale: 0.98 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={{ opacity: 0, y: 4, scale: 0.98 }}
                transition={{ duration: 0.18, ease: EASE_OUT }}
              >
                <Dialog.Title className="text-[15px] font-semibold tracking-tight text-white">
                  {title}
                </Dialog.Title>
                {description ? (
                  <Dialog.Description className="mt-1.5 text-[13px] leading-5 text-zinc-400">
                    {description}
                  </Dialog.Description>
                ) : (
                  <Dialog.Description className="sr-only">{title}</Dialog.Description>
                )}
                <div className="mt-5">{children}</div>
              </motion.div>
            </Dialog.Content>
          </Dialog.Portal>
        )}
      </AnimatePresence>
    </Dialog.Root>
  );
}

export const menuItem =
  "flex cursor-pointer select-none items-center gap-2.5 rounded-lg px-2.5 py-2 text-[13px] text-zinc-200 outline-none transition-colors data-[highlighted]:bg-white/[0.08] data-[highlighted]:text-white";