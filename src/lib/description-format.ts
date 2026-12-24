/**
 * Helpers for converting pasted/imported HTML or rich-text problem descriptions
 * cleanly into Markdown that ProblemDescriptionRenderer formats in LeetCode style.
 */

const KNOWN_HTML_TAG_RE =
  /<\/?(?:p|div|br|strong|b|em|i|code|pre|ul|ol|li|sup|sub|h[1-6]|span)\b[^>]*>/i;

export function hasRichHtmlTags(text: string): boolean {
  if (!text) return false;
  return KNOWN_HTML_TAG_RE.test(text);
}

function decodeHtmlEntities(text: string): string {
  return text
    .replace(/&nbsp;/gi, ' ')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&amp;/gi, '&')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&le;/gi, '<=')
    .replace(/&ge;/gi, '>=')
    .replace(/&ndash;/gi, '-')
    .replace(/&mdash;/gi, '-')
    .replace(/&times;/gi, '×');
}

export function htmlToMarkdownDescription(rawHtml: string): string {
  if (!rawHtml) return '';

  let md = rawHtml
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/<style[\s\S]*?<\/style>/gi, '')
    .replace(/<script[\s\S]*?<\/script>/gi, '');

  // Preserve bold/italic inside inline spans commonly produced by Google Docs / LeetCode / Word
  md = md.replace(
    /<span[^>]*style=["'][^"']*font-weight\s*:\s*(?:bold|[6-9]00)[^"']*["'][^>]*>([\s\S]*?)<\/span>/gi,
    '<strong>$1</strong>'
  );
  md = md.replace(
    /<span[^>]*style=["'][^"']*font-style\s*:\s*italic[^"']*["'][^>]*>([\s\S]*?)<\/span>/gi,
    '<em>$1</em>'
  );

  // Convert HTML entities after structural replacements carefully? Better handle entities inside text segments below,
  // except pre/sup/code need clean handling.
  md = md.replace(/<sup[^>]*>([\s\S]*?)<\/sup>/gi, (_, inner) => {
    const clean = inner.replace(/<[^>]+>/g, '').trim();
    if (!clean) return '';
    return clean.length === 1 || /^-?\d+$/.test(clean) ? `^${clean}` : `^(${clean})`;
  });

  // Headings
  md = md.replace(/<h[1-6][^>]*>([\s\S]*?)<\/h[1-6]>/gi, '\n### $1\n');
  md = md.replace(/<strong[^>]*class=["'][^"']*example[^"']*["'][^>]*>([\s\S]*?)<\/strong>/gi, '\n### $1\n');

  // Preformatted example blocks
  md = md.replace(/<pre[^>]*>([\s\S]*?)<\/pre>/gi, (_, block) => {
    const cleanBlock = decodeHtmlEntities(
      block
        .replace(/<br\s*\/?>/gi, '\n')
        .replace(/<code[^>]*>([\s\S]*?)<\/code>/gi, '`$1`')
        .replace(/<[^>]+>/g, '')
    ).trim();
    return cleanBlock ? `\n\`\`\`text\n${cleanBlock}\n\`\`\`\n` : '\n';
  });

  // Inline code
  md = md.replace(/<code[^>]*>([\s\S]*?)<\/code>/gi, (_, inner) => {
    const clean = decodeHtmlEntities(inner.replace(/<[^>]+>/g, '')).replace(/\s+/g, ' ').trim();
    if (!clean) return '';
    return clean.startsWith('`') && clean.endsWith('`') ? clean : `\`${clean}\``;
  });

  // Bold & italic (avoid adding whitespace inside markers so Markdown parses reliably)
  md = md.replace(/<(?:strong|b)\b[^>]*>([\s\S]*?)<\/(?:strong|b)>/gi, (_, inner) => {
    const lead = inner.match(/^\s*/)?.[0] || '';
    const trail = inner.match(/\s*$/)?.[0] || '';
    const trimmed = inner.trim();
    if (!trimmed) return inner;
    return `${lead}**${trimmed}**${trail}`;
  });
  md = md.replace(/<(?:em|i)\b[^>]*>([\s\S]*?)<\/(?:em|i)>/gi, (_, inner) => {
    const lead = inner.match(/^\s*/)?.[0] || '';
    const trail = inner.match(/\s*$/)?.[0] || '';
    const trimmed = inner.trim();
    if (!trimmed) return inner;
    return `${lead}*${trimmed}*${trail}`;
  });

  // Lists & paragraphs
  md = md.replace(/<li[^>]*>([\s\S]*?)<\/li>/gi, (_, inner) => `- ${inner.replace(/\n+/g, ' ').trim()}\n`);
  md = md.replace(/<\/?(?:ul|ol)[^>]*>/gi, '\n');
  md = md.replace(/<br\s*\/?>/gi, '\n');
  md = md.replace(/<p[^>]*>/gi, '\n');
  md = md.replace(/<\/p>/gi, '\n');
  md = md.replace(/<div[^>]*>/gi, '\n');
  md = md.replace(/<\/div>/gi, '\n');

  // Strip only recognized leftover HTML tags, leaving math `<` or `<=` untouched
  md = md.replace(
    /<\/?(?:p|div|br|strong|b|em|i|code|pre|ul|ol|li|sup|sub|h[1-6]|span|a|font|o:p)\b[^>]*>/gi,
    ''
  );
  md = decodeHtmlEntities(md);
  md = md
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();

  return md;
}

export const PROBLEM_DESCRIPTION_SNIPPETS = {
  example: `\n### Example 1:\n**Input:** \`nums = [2, 7, 11, 15], target = 9\`\n**Output:** \`[0, 1]\`\n**Explanation:** The sum of \`nums[0]\` and \`nums[1]\` is \`2 + 7 = 9\`, so return \`[0, 1]\`.\n`,
  constraints: `\n### Constraints:\n- \`2 <= nums.length <= 10^4\`\n- \`-10^9 <= nums[i] <= 10^9\`\n`
};
