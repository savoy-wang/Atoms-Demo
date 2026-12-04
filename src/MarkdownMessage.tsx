import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import VisualReport, { splitVisualReport } from './VisualReport';

/** Render model text as React elements; never interpret model-supplied HTML. */
export default function MarkdownMessage({ content }: { content: string }) {
  const report = splitVisualReport(content);
  if (report) {
    return (
      <>
        {report.before.trim() && <MarkdownMessage content={report.before} />}
        <VisualReport review={report.review} />
      </>
    );
  }
  return (
    <div className="markdown-body">
      <ReactMarkdown
        remarkPlugins={[remarkGfm]}
        skipHtml
        components={{
          a: ({ node, children, ...props }) => (
            <a {...props} target="_blank" rel="noopener noreferrer">
              {children}
            </a>
          ),
          img: ({ alt }) => <span className="markdown-image-label">{alt || '图片'}</span>,
          table: ({ node, ...props }) => (
            <div className="markdown-table">
              <table {...props} />
            </div>
          ),
        }}
      >
        {content}
      </ReactMarkdown>
    </div>
  );
}
