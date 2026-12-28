import { describe, it, expect } from 'vitest';
import { formatAndSanitizeMessage } from './sanitize';

describe('formatAndSanitizeMessage', () => {
  it('renders bold, italics, inline code, and links safely', () => {
    const html = formatAndSanitizeMessage(
      'Hello **world** and *friends* with `const x = 1` at https://example.com'
    );
    expect(html).toContain('<strong');
    expect(html).toContain('world</strong>');
    expect(html).toContain('<em');
    expect(html).toContain('friends</em>');
    expect(html).toContain('<code');
    expect(html).toContain('const x = 1</code>');
    expect(html).toContain('href="https://example.com"');
  });

  it('escapes malicious script tags and img event handlers (XSS protection)', () => {
    const html = formatAndSanitizeMessage('<script>alert("xss")</script><img src=x onerror=alert(1)>');
    expect(html).not.toContain('<script>');
    expect(html).not.toContain('<img');
    expect(html).toContain('&lt;script&gt;');
    expect(html).toContain('&lt;img');
  });

  it('renders fenced code blocks with copy button and highlights @mentions', () => {
    const html = formatAndSanitizeMessage(
      'Hey @alice check this:\n```js\nconst a = 42;\n```',
      'alice'
    );
    expect(html).toContain('data-mention="alice"');
    expect(html).toContain('wc-mention-self');
    expect(html).toContain('data-copy-target=');
    expect(html).toContain('Copy');
  });

  it('highlights code in one pass, so class names never leak into the text', () => {
    const html = formatAndSanitizeMessage("```rust\nlet (ws, _) = connect_async(url).await?; // 300 ms\nlet s = 'it''s'; x = 42;\n```");
    const text = new DOMParser().parseFromString(html, 'text/html').body.textContent;
    expect(text).toContain("let (ws, _) = connect_async(url).await?; // 300 ms");
    expect(text).not.toMatch(/font-medium|wc-tok|class=/);
    expect(html).toContain('<span class="wc-tok-keyword">let</span>');
    expect(html).toContain('<span class="wc-tok-number">42</span>');
    expect(html).toContain('<span class="wc-tok-comment">// 300 ms</span>');
  });

  it('keeps HTML entities intact inside code', () => {
    const html = formatAndSanitizeMessage("```\nif (a < 10 && b) { s = \"x\"; c = 'y' }\n```");
    const text = new DOMParser().parseFromString(html, 'text/html').body.textContent;
    expect(text).toContain(`if (a < 10 && b) { s = "x"; c = 'y' }`);
  });
});
