'use client';

import React from 'react';
import { hasRichHtmlTags, htmlToMarkdownDescription } from '@/lib/description-format';

interface ProblemDescriptionRendererProps {
  content?: string | null;
  className?: string;
}

const HEADING_LINE_RE =
  /^(#{1,4})\s+(.+)$/;
const PLAIN_SECTION_HEADING_RE =
  /^(Example\s*\d*|Constraints|Follow-up|Note|Notes|Input\s*Format|Output\s*Format)\s*:\s*$/i;
const LABELED_IO_RE =
  /^(Input|Output|Sample\s+Input|Sample\s+Output|Explanation)\s*:\s*(.*)$/i;
const UNORDERED_ITEM_RE = /^[-•*]\s+(.+)$/;
const ORDERED_ITEM_RE = /^(\d+)\.\s+(.+)$/;

/**
 * Renders inline Markdown tokens (`code pills`, **bold**, *italic*, and math exponents like 10^4)
 * strictly as React elements (never dangerouslySetInnerHTML) to avoid XSS.
 */
function renderInlineTokens(text: string, keyPrefix: string = 'in'): React.ReactNode[] {
  const nodes: React.ReactNode[] = [];
  // Order matters: code pill -> bold -> italic -> superscript exponent (linear-time non-nested quantifiers)
  const tokenRe =
    /(`[^`\n]+`)|(\*\*[^*\n]+\*\*)|(\*[^\s*\n][^*\n]*[^\s*\n]\*|\*[^\s*\n]\*)|((?:^|(?<=[\s(]))_[^\s_\n][^_\n]*[^\s_\n]_(?=$|[\s.,;:!?)]))|(\b\d+\^(?:\([^)\n]+\)|-?\d+))/g;

  let lastIdx = 0;
  let match: RegExpExecArray | null;
  let seg = 0;

  while ((match = tokenRe.exec(text)) !== null) {
    if (match.index > lastIdx) {
      nodes.push(text.slice(lastIdx, match.index));
    }

    const full = match[0];
    const key = `${keyPrefix}-${seg++}`;

    if (match[1]) {
      // Inline `code` pill (LeetCode style)
      const codeBody = match[1].slice(1, -1);
      nodes.push(
        <code
          key={key}
          className="px-1.5 py-0.5 mx-0.5 rounded-md bg-slate-100 dark:bg-slate-800 border border-slate-200/90 dark:border-slate-700 font-mono text-[12.5px] text-slate-800 dark:text-slate-200 align-baseline"
        >
          {codeBody}
        </code>
      );
    } else if (match[2]) {
      // **bold**
      const inner = match[2].slice(2, -2);
      nodes.push(
        <strong key={key} className="font-semibold text-slate-900 dark:text-white">
          {renderInlineTokens(inner, `${key}-b`)}
        </strong>
      );
    } else if (match[3] || match[4]) {
      // *italic* or _italic_
      const raw = match[3] || match[4];
      const inner = raw.slice(1, -1);
      nodes.push(
        <em key={key} className="italic text-slate-800 dark:text-slate-200">
          {renderInlineTokens(inner, `${key}-i`)}
        </em>
      );
    } else if (match[5]) {
      // Exponent like 10^4 or 10^(9)
      const caretIdx = full.indexOf('^');
      const base = full.slice(0, caretIdx);
      const rawExp = full.slice(caretIdx + 1);
      const exp = rawExp.startsWith('(') && rawExp.endsWith(')') ? rawExp.slice(1, -1) : rawExp;
      nodes.push(
        <span key={key} className="whitespace-nowrap">
          {base}
          <sup className="text-[10.5px] font-medium ml-0.5">{exp}</sup>
        </span>
      );
    }

    lastIdx = tokenRe.lastIndex;
  }

  if (lastIdx < text.length) {
    nodes.push(text.slice(lastIdx));
  }

  return nodes;
}

function renderCodeBlock(rawBlock: string, blockKey: string): React.ReactNode {
  const lines = rawBlock.split('\n');
  const hasExampleLabels = lines.some(l => LABELED_IO_RE.test(l.trim()));

  return (
    <div
      key={blockKey}
      className="my-2.5 pl-3.5 pr-3 py-2.5 border-l-2 border-slate-300 dark:border-slate-700 bg-slate-50/80 dark:bg-slate-950/70 rounded-r-lg text-[13px] leading-relaxed overflow-x-auto space-y-1"
    >
      {hasExampleLabels ? (
        lines.map((line, i) => {
          const ioMatch = line.trim().match(LABELED_IO_RE);
          if (ioMatch) {
            const label = ioMatch[1];
            const val = ioMatch[2].trim();
            const isExplanation = label.toLowerCase() === 'explanation';
            const cleanedCodeVal =
              val.startsWith('`') && val.endsWith('`') && val.length >= 2 ? val.slice(1, -1) : val;
            return (
              <div key={`${blockKey}-l-${i}`} className="font-sans text-slate-700 dark:text-slate-300">
                <strong className="font-semibold text-slate-900 dark:text-white mr-1.5">
                  {label}:
                </strong>
                {isExplanation ? (
                  <span>{renderInlineTokens(val, `${blockKey}-exp-${i}`)}</span>
                ) : (
                  <span className="font-mono text-[12.5px] text-slate-800 dark:text-slate-200">{cleanedCodeVal}</span>
                )}
              </div>
            );
          }
          return (
            <div key={`${blockKey}-l-${i}`} className="font-mono text-[12.5px] text-slate-800 dark:text-slate-200 whitespace-pre-wrap">
              {line}
            </div>
          );
        })
      ) : (
        <pre className="font-mono text-[12.5px] text-slate-800 dark:text-slate-200 whitespace-pre-wrap">
          {rawBlock}
        </pre>
      )}
    </div>
  );
}

function renderMarkdownBlocks(markdownText: string, prefix: string): React.ReactNode[] {
  const lines = markdownText.replace(/\r\n/g, '\n').split('\n');
  const elements: React.ReactNode[] = [];

  let i = 0;
  let blockIndex = 0;

  while (i < lines.length) {
    const rawLine = lines[i];
    const trimmed = rawLine.trim();

    if (!trimmed) {
      i++;
      continue;
    }

    // 1. Markdown Headings (#..####) or Plain Section Headings (Example 1:, Constraints:)
    const hMatch = trimmed.match(HEADING_LINE_RE);
    if (hMatch) {
      const headingBody = hMatch[2].trim();
      elements.push(
        <h4
          key={`${prefix}-h-${blockIndex++}`}
          className="text-sm font-bold text-slate-900 dark:text-white pt-2"
        >
          {renderInlineTokens(headingBody, `${prefix}-ht-${blockIndex}`)}
        </h4>
      );
      i++;
      continue;
    }

    if (PLAIN_SECTION_HEADING_RE.test(trimmed)) {
      elements.push(
        <h4
          key={`${prefix}-sh-${blockIndex++}`}
          className="text-sm font-bold text-slate-900 dark:text-white pt-2"
        >
          {trimmed}
        </h4>
      );
      i++;
      continue;
    }

    // 2. Standalone Input: / Output: / Explanation: lines
    const ioMatch = trimmed.match(LABELED_IO_RE);
    if (ioMatch) {
      const label = ioMatch[1];
      const rest = ioMatch[2].trim();
      const isExplanation = label.toLowerCase() === 'explanation';

      if (isExplanation) {
        elements.push(
          <div key={`${prefix}-io-${blockIndex++}`} className="text-sm leading-relaxed text-slate-700 dark:text-slate-300">
            <strong className="font-semibold text-slate-900 dark:text-white mr-1.5">
              {label}:
            </strong>
            {rest ? renderInlineTokens(rest, `${prefix}-exp-${blockIndex}`) : null}
          </div>
        );
      } else {
        const cleanedVal =
          rest.startsWith('`') && rest.endsWith('`') && rest.length >= 2
            ? rest.slice(1, -1)
            : rest;
        elements.push(
          <div key={`${prefix}-io-${blockIndex++}`} className="text-sm leading-relaxed flex flex-wrap items-baseline gap-1.5">
            <strong className="font-semibold text-slate-900 dark:text-white">
              {label}:
            </strong>
            {cleanedVal ? (
              <code className="px-2 py-0.5 rounded-md bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 font-mono text-[12.5px] text-slate-800 dark:text-slate-200 break-all">
                {cleanedVal}
              </code>
            ) : null}
          </div>
        );
      }
      i++;
      continue;
    }

    // 3. Unordered list items (-, *, •)
    if (UNORDERED_ITEM_RE.test(trimmed)) {
      const items: string[] = [];
      while (i < lines.length) {
        const m = lines[i].trim().match(UNORDERED_ITEM_RE);
        if (!m) break;
        items.push(m[1]);
        i++;
      }
      const listKey = `${prefix}-ul-${blockIndex++}`;
      elements.push(
        <ul key={listKey} className="list-disc pl-5 space-y-1.5 text-sm text-slate-700 dark:text-slate-300 leading-relaxed">
          {items.map((itemText, liIdx) => (
            <li key={`${listKey}-li-${liIdx}`}>
              {renderInlineTokens(itemText, `${listKey}-lt-${liIdx}`)}
            </li>
          ))}
        </ul>
      );
      continue;
    }

    // 4. Ordered list items (1., 2., ...)
    if (ORDERED_ITEM_RE.test(trimmed)) {
      const items: string[] = [];
      while (i < lines.length) {
        const m = lines[i].trim().match(ORDERED_ITEM_RE);
        if (!m) break;
        items.push(m[2]);
        i++;
      }
      const listKey = `${prefix}-ol-${blockIndex++}`;
      elements.push(
        <ol key={listKey} className="list-decimal pl-5 space-y-1.5 text-sm text-slate-700 dark:text-slate-300 leading-relaxed">
          {items.map((itemText, liIdx) => (
            <li key={`${listKey}-li-${liIdx}`}>
              {renderInlineTokens(itemText, `${listKey}-lt-${liIdx}`)}
            </li>
          ))}
        </ol>
      );
      continue;
    }

    // 5. Regular paragraph (collect consecutive normal prose lines)
    const paraLines: string[] = [];
    while (i < lines.length) {
      const cur = lines[i].trim();
      if (
        !cur ||
        HEADING_LINE_RE.test(cur) ||
        PLAIN_SECTION_HEADING_RE.test(cur) ||
        LABELED_IO_RE.test(cur) ||
        UNORDERED_ITEM_RE.test(cur) ||
        ORDERED_ITEM_RE.test(cur)
      ) {
        break;
      }
      paraLines.push(lines[i].trim());
      i++;
    }

    const pKey = `${prefix}-p-${blockIndex++}`;
    elements.push(
      <p key={pKey} className="text-sm text-slate-700 dark:text-slate-300 leading-relaxed">
        {paraLines.map((pl, idx) => (
          <React.Fragment key={`${pKey}-l-${idx}`}>
            {idx > 0 && ' '}
            {renderInlineTokens(pl, `${pKey}-lt-${idx}`)}
          </React.Fragment>
        ))}
      </p>
    );
  }

  return elements;
}

export default function ProblemDescriptionRenderer({
  content,
  className = ''
}: ProblemDescriptionRendererProps) {
  if (!content || !content.trim()) {
    return (
      <p className={`text-sm italic text-slate-400 ${className}`}>
        No problem description provided.
      </p>
    );
  }

  const normalized = hasRichHtmlTags(content) ? htmlToMarkdownDescription(content) : content;

  // Split by fenced code blocks ```...```
  const segments: Array<{ type: 'text' | 'code'; value: string }> = [];
  const fenceRe = /```[a-zA-Z0-9_-]*\n?([\s\S]*?)```/g;
  let lastIdx = 0;
  let match: RegExpExecArray | null;

  while ((match = fenceRe.exec(normalized)) !== null) {
    if (match.index > lastIdx) {
      segments.push({ type: 'text', value: normalized.slice(lastIdx, match.index) });
    }
    segments.push({ type: 'code', value: match[1].trim() });
    lastIdx = fenceRe.lastIndex;
  }

  if (lastIdx < normalized.length) {
    segments.push({ type: 'text', value: normalized.slice(lastIdx) });
  }

  return (
    <div className={`space-y-3 select-text ${className}`}>
      {segments.map((seg, idx) =>
        seg.type === 'code'
          ? renderCodeBlock(seg.value, `seg-code-${idx}`)
          : <React.Fragment key={`seg-txt-${idx}`}>{renderMarkdownBlocks(seg.value, `seg-${idx}`)}</React.Fragment>
      )}
    </div>
  );
}
