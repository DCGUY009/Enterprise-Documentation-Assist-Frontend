const INLINE_TOKEN_RE = /(\[[^\]\n]+\]\((?:#[^)\s]+|https?:\/\/[^)\s]+)\)|\*\*[^*\n]+\*\*|`[^`\n]+`|\*[^*\s][^*\n]*\*)/g

/** Parse the safe inline Markdown subset emitted by the author/revision agent. */
export function tokenizeInlineMarkdown(value) {
  const parts = String(value ?? '').split(INLINE_TOKEN_RE)
  return parts.filter(Boolean).map((part) => {
    const link = part.match(/^\[([^\]\n]+)\]\((#[^)\s]+|https?:\/\/[^)\s]+)\)$/)
    if (link) return { type: 'link', text: link[1], href: link[2] }
    if (part.startsWith('**') && part.endsWith('**') && part.length > 4) {
      return { type: 'strong', text: part.slice(2, -2) }
    }
    if (part.startsWith('`') && part.endsWith('`') && part.length > 2) {
      return { type: 'code', text: part.slice(1, -1) }
    }
    if (part.startsWith('*') && part.endsWith('*') && part.length > 2) {
      return { type: 'emphasis', text: part.slice(1, -1) }
    }
    return { type: 'text', text: part }
  })
}

/** Match the conventional Markdown heading anchor used in generated TOCs. */
export function headingAnchor(value) {
  return String(value ?? '')
    .normalize('NFKD')
    .replace(/\p{Mark}/gu, '')
    .toLowerCase()
    .replace(/[^\p{Letter}\p{Number}\s-]/gu, '')
    .trim()
    .replace(/[\s-]+/g, '-')
}
