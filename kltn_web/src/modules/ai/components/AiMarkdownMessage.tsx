"use client";

import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";

type Props = {
  content: string;
  className?: string;
};

export function AiMarkdownMessage({ content, className = "" }: Props) {
  return (
    <div className={`ai-markdown-content text-sm leading-6 break-words ${className}`}>
      <ReactMarkdown
        remarkPlugins={[remarkGfm]}
        components={{
          p: ({ children }) => <p className="mb-2 last:mb-0 leading-relaxed">{children}</p>,
          strong: ({ children }) => (
            <strong className="font-semibold text-zinc-950 dark:text-zinc-50">{children}</strong>
          ),
          em: ({ children }) => <em className="italic">{children}</em>,
          ul: ({ children }) => (
            <ul className="mb-3 mt-1 ml-4 list-disc space-y-1 text-zinc-800 dark:text-zinc-200">
              {children}
            </ul>
          ),
          ol: ({ children }) => (
            <ol className="mb-3 mt-1 ml-4 list-decimal space-y-1 text-zinc-800 dark:text-zinc-200">
              {children}
            </ol>
          ),
          li: ({ children }) => <li className="leading-relaxed">{children}</li>,
          table: ({ children }) => (
            <div className="my-3 max-w-full overflow-x-auto rounded-lg border border-zinc-200  dark:border-zinc-800">
              <table className="w-full border-collapse text-left text-xs">{children}</table>
            </div>
          ),
          thead: ({ children }) => (
            <thead className="bg-zinc-100/90 font-semibold text-zinc-900 dark:bg-zinc-800/70 dark:text-zinc-100">
              {children}
            </thead>
          ),
          tbody: ({ children }) => (
            <tbody className="divide-y divide-zinc-200/70 dark:divide-zinc-800/60 bg-white dark:bg-zinc-950">
              {children}
            </tbody>
          ),
          tr: ({ children }) => (
            <tr className="transition-colors hover:bg-zinc-50/80 dark:hover:bg-zinc-900/50">
              {children}
            </tr>
          ),
          th: ({ children }) => (
            <th className="px-3 py-2.5 whitespace-nowrap font-semibold">{children}</th>
          ),
          td: ({ children }) => (
            <td className="px-3 py-2 text-zinc-700 dark:text-zinc-300">{children}</td>
          ),
          code: ({ className: codeClassName, children, ...props }) => {
            const isInline = !codeClassName && typeof children === "string" && !children.includes("\n");
            if (isInline) {
              return (
                <code
                  className="rounded bg-zinc-200/70 px-1.5 py-0.5 font-mono text-xs text-zinc-900 dark:bg-zinc-800 dark:text-zinc-100"
                  {...props}
                >
                  {children}
                </code>
              );
            }
            return (
              <pre className="my-2 max-w-full overflow-x-auto rounded-lg bg-zinc-900 p-3 font-mono text-xs text-zinc-100 dark:bg-zinc-950 dark:border dark:border-zinc-800">
                <code>{children}</code>
              </pre>
            );
          },
          blockquote: ({ children }) => (
            <blockquote className="my-2 border-l-3 border-brand-500 pl-3 italic text-zinc-600 dark:text-zinc-400">
              {children}
            </blockquote>
          ),
          h1: ({ children }) => (
            <h1 className="mb-2 mt-3 text-base font-bold text-zinc-950 dark:text-zinc-50">
              {children}
            </h1>
          ),
          h2: ({ children }) => (
            <h2 className="mb-2 mt-3 text-sm font-bold text-zinc-950 dark:text-zinc-50">
              {children}
            </h2>
          ),
          h3: ({ children }) => (
            <h3 className="mb-1 mt-2 text-sm font-semibold text-zinc-900 dark:text-zinc-100">
              {children}
            </h3>
          ),
        }}
      >
        {content}
      </ReactMarkdown>
    </div>
  );
}
