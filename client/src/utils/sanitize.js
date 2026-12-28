import DOMPurify from 'dompurify';

let codeBlockCounter = 0;

const KEYWORDS =
  'const|let|var|function|return|if|else|for|while|switch|case|break|continue|import|from|export|default|async|await|try|catch|finally|throw|new|class|extends|true|false|null|undefined|def|print|fn|pub|struct|impl|use|mut|match|type|interface|enum|self|this';

// One pass over the escaped code, so a later rule never rewrites HTML that an
// earlier rule inserted (e.g. the "300" inside class="...-300").
const TOKEN_RE = new RegExp(
  [
    '(\\/\\/[^\\n]*|\\/\\*[\\s\\S]*?\\*\\/|#(?![0-9]+;)[^\\n]*)', // 1 comment
    '(&quot;(?:(?!&quot;)[^\\n])*&quot;|&#039;(?:(?!&#039;)[^\\n])*&#039;)', // 2 string
    '(&(?:#[0-9]+|[a-z]+);)', // 3 other entity: keep as is
    `\\b(${KEYWORDS})\\b`, // 4 keyword
    '\\b(\\d+(?:\\.\\d+)?)\\b', // 5 number
  ].join('|'),
  'g'
);

/**
 * Lightweight syntax highlighter for fenced code blocks.
 * Input must already be HTML-escaped.
 */
export function highlightCode(escapedCode) {
  return escapedCode.replace(TOKEN_RE, (m, comment, str, entity, keyword, num) => {
    if (comment) return `<span class="wc-tok-comment">${comment}</span>`;
    if (str) return `<span class="wc-tok-string">${str}</span>`;
    if (entity) return entity;
    if (keyword) return `<span class="wc-tok-keyword">${keyword}</span>`;
    if (num) return `<span class="wc-tok-number">${num}</span>`;
    return m;
  });
}

/**
 * Sanitizes and formats message text into safe HTML supporting:
 * - Fenced code blocks (```lang ... ```) with copy button & syntax highlighting
 * - Inline code (`...`)
 * - Bold (**...**), italics (*...* / _..._), strikethrough (~~...~~)
 * - Blockquotes (> ...), unordered lists (- / *), ordered lists (1.)
 * - Auto-linked URLs
 * - @username mention badges (with distinct highlight for currentUsername)
 */
export function formatAndSanitizeMessage(content, currentUsername = '') {
  if (!content) return '';

  // 1. Escape raw HTML characters first
  let text = content
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;');

  const codeBlocks = [];
  const inlineCodes = [];

  // 2. Extract fenced code blocks ```lang\ncode\n```
  text = text.replace(/```([a-zA-Z0-9_-]*)\n?([\s\S]*?)```/g, (_, lang, code) => {
    const id = `cb-${++codeBlockCounter}`;
    const trimmed = code.replace(/^\n+|\n+$/g, '');
    const highlighted = highlightCode(trimmed);
    const langLabel = lang ? lang.toLowerCase() : 'code';

    const html =
      `<div class="wc-codeblock">` +
      `<div class="wc-codeblock-head">` +
      `<span class="font-mono">${langLabel}</span>` +
      `<span class="relative inline-flex items-center gap-1.5">` +
      `<span role="status" class="wc-copy-status"></span>` +
      `<button type="button" data-copy-target="${id}" aria-label="Copy ${langLabel} code" class="wc-copy">Copy</button>` +
      `</span>` +
      `</div>` +
      `<pre><code id="${id}">${highlighted}</code></pre>` +
      `</div>`;

    const token = `@@CODEBLOCK_${codeBlocks.length}@@`;
    codeBlocks.push(html);
    return token;
  });

  // 3. Extract inline code `...`
  text = text.replace(/`([^`\n]+)`/g, (_, code) => {
    const html = `<code class="wc-inline-code">${code}</code>`;
    const token = `@@INLINECODE_${inlineCodes.length}@@`;
    inlineCodes.push(html);
    return token;
  });

  // 4. Line-level block elements (blockquotes, lists)
  const lines = text.split('\n');
  const processedLines = [];
  let listType = null; // 'ul' | 'ol' | null

  const closeList = () => {
    if (listType) {
      processedLines.push(`</${listType}>`);
      listType = null;
    }
  };

  for (const line of lines) {
    const bqMatch = line.match(/^&gt;\s?(.*)$/);
    const ulMatch = line.match(/^[-*]\s+(.*)$/);
    const olMatch = line.match(/^\d+\.\s+(.*)$/);

    if (bqMatch) {
      closeList();
      processedLines.push(
        `<blockquote class="wc-quote">${bqMatch[1]}</blockquote>`
      );
    } else if (ulMatch) {
      if (listType !== 'ul') {
        closeList();
        listType = 'ul';
        processedLines.push('<ul class="list-disc pl-5 my-1">');
      }
      processedLines.push(`<li>${ulMatch[1]}</li>`);
    } else if (olMatch) {
      if (listType !== 'ol') {
        closeList();
        listType = 'ol';
        processedLines.push('<ol class="list-decimal pl-5 my-1">');
      }
      processedLines.push(`<li>${olMatch[1]}</li>`);
    } else {
      closeList();
      processedLines.push(line);
    }
  }
  closeList();

  text = processedLines.join('<br />');
  // Clean up extra <br /> right around block elements
  text = text
    .replace(/<br \/>(<(?:blockquote|ul|ol|div)[^>]*>)/g, '$1')
    .replace(/(<\/(?:blockquote|ul|ol|div)>)<br \/>/g, '$1');

  // 5. Inline formatting: bold, italic, strikethrough
  text = text
    .replace(/\*\*([^*\n]+)\*\*/g, '<strong class="font-semibold">$1</strong>')
    .replace(/(^|[\s(])\*([^*\n]+)\*(?=[\s).,!?]|$)/g, '$1<em class="italic">$2</em>')
    .replace(/(^|[\s(])_([^_\n]+)_(?=[\s).,!?]|$)/g, '$1<em class="italic">$2</em>')
    .replace(/~~([^~\n]+)~~/g, '<del class="line-through opacity-75">$1</del>');

  // 6. Auto-link URLs safely
  const urlRegex = /(https?:\/\/[^\s<]+[^<.,:;"')\]\s])/g;
  text = text.replace(
    urlRegex,
    '<a href="$1" target="_blank" rel="noopener noreferrer" class="wc-link">$1</a>'
  );

  // 7. Highlight @username mentions
  const normalizedSelf = currentUsername?.toLowerCase();
  text = text.replace(/(^|[\s(])@([a-zA-Z0-9_.-]{2,32})\b/g, (match, prefix, uname) => {
    const isSelf = normalizedSelf && uname.toLowerCase() === normalizedSelf;
    const badgeClass = isSelf ? 'wc-mention wc-mention-self' : 'wc-mention';
    return `${prefix}<span class="${badgeClass}" data-mention="${uname}">@${uname}</span>`;
  });

  // 8. Restore inline code & fenced code blocks
  text = text.replace(/@@INLINECODE_(\d+)@@/g, (_, idx) => inlineCodes[Number(idx)] || '');
  text = text.replace(/@@CODEBLOCK_(\d+)@@/g, (_, idx) => codeBlocks[Number(idx)] || '');

  // 9. Final DOMPurify pass with strict whitelist
  return DOMPurify.sanitize(text, {
    ALLOWED_TAGS: [
      '#text',
      'a',
      'strong',
      'em',
      'del',
      'code',
      'pre',
      'blockquote',
      'ul',
      'ol',
      'li',
      'br',
      'div',
      'span',
      'button',
    ],
    ALLOWED_ATTR: [
      'href',
      'target',
      'rel',
      'class',
      'type',
      'aria-label',
      'data-copy-target',
      'data-mention',
      'role',
      'id',
    ],
    ALLOW_ARIA_ATTR: true,
    ALLOW_DATA_ATTR: true,
    KEEP_CONTENT: false,
  });
}

const copyTimers = new WeakMap();
let lastAnnouncement = '';

/**
 * Delegated click handler for code-block Copy buttons inside rendered messages.
 */
export async function handleFormattedMessageClick(event) {
  const button = event.target.closest('button[data-copy-target]');
  if (!button) return;

  const targetId = button.getAttribute('data-copy-target');
  const codeEl = targetId ? document.getElementById(targetId) : null;
  if (!codeEl) return;

  const textToCopy = codeEl.innerText;
  let ok = false;

  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(textToCopy);
      ok = true;
    }
  } catch {
    ok = false;
  }

  const statusEl = button.closest('.wc-codeblock-head')?.querySelector('.wc-copy-status');
  clearTimeout(copyTimers.get(button));
  let msg = ok ? 'Copied' : 'Copy failed';
  if (msg === lastAnnouncement) msg += '\u00A0';
  lastAnnouncement = msg;

  button.textContent = ok ? 'Copied' : 'Failed';
  if (statusEl) {
    statusEl.textContent = msg;
    statusEl.style.opacity = '1';
  }

  copyTimers.set(
    button,
    setTimeout(() => {
      button.textContent = 'Copy';
      if (statusEl) {
        statusEl.textContent = '';
        statusEl.style.opacity = '0';
      }
    }, 2000)
  );
}
