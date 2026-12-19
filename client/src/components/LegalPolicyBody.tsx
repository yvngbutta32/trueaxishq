function escapeHtml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function renderInline(text: string): string {
  return escapeHtml(text).replace(/\*\*(.+?)\*\*/g, "<strong class='text-[var(--foreground)]'>$1</strong>");
}

/**
 * Renders the plain-text sections used by the Privacy Policy and Terms pages.
 * Bullet groups ("- " lines) become a real <ul>/<li> list so the markup stays valid.
 */
export function LegalPolicyBody({ content }: { content: string }) {
  return (
    <>
      {content.split("\n\n").map((para, i) => {
        const lines = para.split("\n");
        if (lines.length > 0 && lines.every((line) => line.startsWith("- "))) {
          return (
            <ul key={i} className="ml-4 list-disc space-y-1">
              {lines.map((line, j) => (
                <li key={j} dangerouslySetInnerHTML={{ __html: renderInline(line.slice(2)) }} />
              ))}
            </ul>
          );
        }
        return <p key={i} dangerouslySetInnerHTML={{ __html: renderInline(para) }} />;
      })}
    </>
  );
}
