import Markdown from 'react-markdown';

export function MarkdownPrompt({ children }: { children: string }) {
  return (
    <div className="markdown-prompt">
      <Markdown
        components={{
          img: () => null,
          a: ({ href, children }) => (
            <a href={href} rel="noopener noreferrer">
              {children}
            </a>
          ),
        }}
      >
        {children}
      </Markdown>
    </div>
  );
}

export function MarkdownLabel({ children }: { children: string }) {
  return (
    <span className="markdown-label">
      <Markdown
        allowedElements={['p', 'strong', 'em', 'code', 'a', 'del']}
        unwrapDisallowed
        components={{
          p: ({ children }) => <span>{children}</span>,
          a: ({ href, children }) => (
            <a href={href} rel="noopener noreferrer">
              {children}
            </a>
          ),
        }}
      >
        {children}
      </Markdown>
    </span>
  );
}
