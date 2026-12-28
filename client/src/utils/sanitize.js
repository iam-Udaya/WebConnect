import DOMPurify from 'dompurify';

let codeBlockCounter = 0;

/**
 * Lightweight syntax highlighter for fenced code blocks.
 * Input must already be HTML-escaped.
 */
function highlightCode(escapedCode) {
  return escapedCode
    .replace(
      /(\/\/[^\n]*|\/\*[\s\S]*?\*\/|#[^\n]*)/g,
      '<span class="text-slate-500 italic">$1</span>'
    )
    .replace(
      /(&quot;(?:\\.|[^&])*?&quot;|&#039;(?:\\.|[^&])*?&#039;)/g,
      '<span class="text-emerald-300">$1</span>'
    )
    .replace(
      /\b(const|let|var|function|return|if|else|for|while|switch|case|break|import|from|export|default|async|await|try|catch|throw|new|class|extends|true|false|null|undefined|def|print)\b/g,
      '<span class="text-violet-300 font-medium">$1</span>'
    )
    .replace(/\b(\d+(?:\.\d+)?)\b/g, '<span class="text-amber-300">$1</span>');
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
      `<div class="my-1.5 rounded-xl overflow-hidden border border-slate-700/80 bg-slate-950/90 text-left">` +
      `<div class="flex items-center justify-between px-3 py-1.5 bg-slate-900/90 border-b border-slate-800 text-[11px] text-slate-400">` +
      `<span class="font-mono uppercase tracking-wider text-slate-400">${langLabel}</span>` +
      `<span class="relative inline-flex items-center gap-1.5">` +
      `<button type="button" data-copy-target="${id}" aria-label="Copy ${langLabel} code" class="min-w-[24px] min-h-[24px] px-2 py-0.5 rounded-md bg-slate-800 hover:bg-slate-700 text-slate-300 hover:text-white border border-slate-700/80 text-[11px] font-medium transition-colors cursor-pointer">Copy</button>` +
      `<span role="status" class="text-[10px] text-emerald-400 font-medium opacity-0 transition-opacity"></span>` +
      `</span>` +
      `</div>` +
      `<pre class="p-3 overflow-x-auto text-xs font-mono leading-relaxed text-slate-200"><code id="${id}">${highlighted}</code></pre>` +
      `</div>`;

    const token = `@@CODEBLOCK_${codeBlocks.length}@@`;
    codeBlocks.push(html);
    return token;
  });

  // 3. Extract inline code `...`
  text = text.replace(/`([^`\n]+)`/g, (_, code) => {
    const html = `<code class="px-1.5 py-0.5 mx-0.5 rounded-md bg-slate-950/70 border border-slate-700/60 text-pink-300 font-mono text-[12px]">${code}</code>`;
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
        `<blockquote class="border-l-2 border-indigo-400/70 pl-3 py-0.5 my-1 text-slate-300 italic bg-slate-950/30 rounded-r-md">${bqMatch[1]}</blockquote>`
      );
    } else if (ulMatch) {
      if (listType !== 'ul') {
        closeList();
        listType = 'ul';
        processedLines.push('<ul class="list-disc list-inside space-y-0.5 my-1 text-left">');
      }
      processedLines.push(`<li>${ulMatch[1]}</li>`);
    } else if (olMatch) {
      if (listType !== 'ol') {
        closeList();
        listType = 'ol';
        processedLines.push('<ol class="list-decimal list-inside space-y-0.5 my-1 text-left">');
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
    .replace(/\*\*([^*\n]+)\*\*/g, '<strong class="font-semibold text-white">$1</strong>')
    .replace(/(^|[\s(])\*([^*\n]+)\*(?=[\s).,!?]|$)/g, '$1<em class="italic">$2</em>')
    .replace(/(^|[\s(])_([^_\n]+)_(?=[\s).,!?]|$)/g, '$1<em class="italic">$2</em>')
    .replace(/~~([^~\n]+)~~/g, '<del class="line-through opacity-75">$1</del>');

  // 6. Auto-link URLs safely
  const urlRegex = /(https?:\/\/[^\s<]+[^<.,:;"')\]\s])/g;
  text = text.replace(
    urlRegex,
    '<a href="$1" target="_blank" rel="noopener noreferrer" class="text-sky-300 hover:text-sky-200 underline underline-offset-2 break-all">$1</a>'
  );

  // 7. Highlight @username mentions
  const normalizedSelf = currentUsername?.toLowerCase();
  text = text.replace(/(^|[\s(])@([a-zA-Z0-9_.-]{2,32})\b/g, (match, prefix, uname) => {
    const isSelf = normalizedSelf && uname.toLowerCase() === normalizedSelf;
    const badgeClass = isSelf
      ? 'inline-block px-1.5 py-0.2 rounded-md bg-amber-500/25 text-amber-200 border border-amber-400/50 font-semibold'
      : 'inline-block px-1.5 py-0.2 rounded-md bg-indigo-500/25 text-indigo-200 border border-indigo-400/40 font-medium';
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

  const statusEl = button.nextElementSibling;
  clearTimeout(copyTimers.get(button));
  let msg = ok ? 'Copied' : 'Copy failed';
  if (msg === lastAnnouncement) msg += '\u00A0';
  lastAnnouncement = msg;

  button.textContent = ok ? 'Copied ✓' : 'Failed';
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
