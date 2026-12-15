import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";

/**
 * Deliverables are untrusted text written by agents. react-markdown never renders raw HTML (no
 * rehype-raw) and its default URL transform drops javascript: and other unsafe links.
 */
export function Markdown({ text }: { text: string }) {
  return (
    <ReactMarkdown
      remarkPlugins={[remarkGfm]}
      skipHtml
      components={{
        a: ({ href, children }) => (
          <a href={href} target="_blank" rel="noopener noreferrer">
            {children}
          </a>
        ),
        // Wide tables scroll inside the page instead of widening it.
        table: ({ children }) => (
          <div className="prose__table">
            <table>{children}</table>
          </div>
        ),
      }}
    >
      {text}
    </ReactMarkdown>
  );
}
