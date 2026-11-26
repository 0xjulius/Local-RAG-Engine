import { Children, cloneElement, Fragment, isValidElement, type ReactNode } from "react";
import * as Dialog from "@radix-ui/react-dialog";
import { AnimatePresence, motion } from "framer-motion";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";

export const PROSE =
  "prose prose-sm prose-invert max-w-none text-[15px] leading-7 text-white/85 " +
  "prose-p:my-3 prose-li:my-1 prose-ul:my-3 prose-ol:my-3 prose-hr:my-6 prose-hr:border-white/10 " +
  "prose-headings:text-white prose-headings:font-semibold prose-headings:tracking-tight prose-h2:text-base prose-h3:text-[15px] " +
  "prose-strong:text-white prose-a:text-white prose-a:underline-offset-4 " +
  "prose-code:rounded prose-code:bg-white/10 prose-code:px-1.5 prose-code:py-0.5 prose-code:font-normal prose-code:text-white prose-code:before:content-none prose-code:after:content-none " +
  "prose-pre:rounded-xl prose-pre:border prose-pre:border-white/10 prose-pre:bg-white/[0.03] " +
  "prose-th:px-3 prose-th:py-2 prose-th:text-left prose-th:font-medium prose-th:text-white prose-td:px-3 prose-td:py-2 prose-thead:border-white/10 prose-tr:border-white/5";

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
          className="ml-0.5 select-none align-baseline text-[10px] font-normal tracking-tight text-white/45"
        >
          {nums.map((num, nIdx) => (
            <Fragment key={`${num}-${nIdx}`}>
              {nIdx > 0 && <span className="text-white/30">,</span>}
              {onCitationClick ? (
                <button
                  type="button"
                  onClick={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    onCitationClick(num);
                  }}
                  title={`Avaa lähde ${num}`}
                  className="cursor-pointer rounded px-0.5 text-white/55 underline decoration-white/25 underline-offset-2 transition-colors hover:bg-white/10 hover:text-white hover:decoration-white/60"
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
            <div className="my-4 overflow-x-auto rounded-xl border border-white/10">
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
        "inline-flex h-9 items-center justify-center gap-2 rounded-lg px-3.5 text-[13px] font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/30 disabled:cursor-not-allowed disabled:opacity-40",
        variant === "primary" && "bg-white text-black hover:bg-white/90",
        variant === "ghost" &&
          "border border-white/10 bg-white/[0.03] text-white/90 hover:bg-white/[0.07]",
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
                className="fixed inset-0 z-50 bg-black/70 backdrop-blur-[2px]"
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                transition={{ duration: 0.15 }}
              />
            </Dialog.Overlay>
            <Dialog.Content asChild>
              <motion.div
                className={cx(
                  "fixed inset-x-0 top-[14vh] z-50 mx-auto max-h-[75vh] w-[calc(100%-2rem)] overflow-y-auto rounded-2xl border border-white/10 bg-[#0a0a0a] p-6 shadow-[0_0_0_1px_rgba(255,255,255,0.02),0_24px_80px_-12px_rgba(0,0,0,0.9)] focus:outline-none",
                  wide ? "max-w-3xl" : "max-w-md"
                )}
                initial={{ opacity: 0, y: 8, scale: 0.98 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={{ opacity: 0, y: 4, scale: 0.98 }}
                transition={{ duration: 0.16, ease: [0.2, 0, 0, 1] }}
              >
                <Dialog.Title className="text-[15px] font-semibold tracking-tight text-white">
                  {title}
                </Dialog.Title>
                {description ? (
                  <Dialog.Description className="mt-1.5 text-[13px] leading-5 text-white/50">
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
  "flex cursor-pointer select-none items-center gap-2.5 rounded-md px-2.5 py-2 text-[13px] text-white/80 outline-none data-[highlighted]:bg-white/[0.07] data-[highlighted]:text-white";