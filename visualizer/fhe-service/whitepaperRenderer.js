/**
 * whitepaperRenderer.js — Server-Side Markdown + Full TeX/LaTeX-to-SVG Whitepaper Renderer.
 *
 * Pre-renders `docs/whitepaper.md` into semantic HTML + MathJax 3 vector `<svg>` equations
 * (with a shared global glyph `<defs>` cache and zero browser CDN dependencies). Protects all
 * `$...$` and `$$...$$` spans prior to Markdown table/emphasis parsing so `|x|`, `_`, and `*`
 * inside LaTeX expressions are never mangled.
 */

import { createRequire } from 'node:module';

function escHtml(str) {
  return String(str)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');
}

function createTeXEngine() {
  try {
    const req = createRequire(import.meta.url);
    const { mathjax } = req('mathjax-full/js/mathjax.js');
    const { TeX } = req('mathjax-full/js/input/tex.js');
    const { SVG } = req('mathjax-full/js/output/svg.js');
    const { liteAdaptor } = req('mathjax-full/js/adaptors/liteAdaptor.js');
    const { RegisterHTMLHandler } = req('mathjax-full/js/handlers/html.js');
    const { AllPackages } = req('mathjax-full/js/input/tex/AllPackages.js');

    const adaptor = liteAdaptor();
    RegisterHTMLHandler(adaptor);

    const tex = new TeX({
      packages: AllPackages,
      formatError: (_jax, err) => {
        throw new Error(`TeX error: ${err.message}`);
      }
    });
    const svg = new SVG({ fontCache: 'global', internalSpeechTitles: false });
    const doc = mathjax.document('', { InputJax: tex, OutputJax: svg });

    return {
      engine: 'mathjax-svg',
      render(latex, display) {
        const node = doc.convert(latex, { display });
        return adaptor.outerHTML(node);
      },
      finalize() {
        const cacheNode = svg.svg(
          'svg',
          {
            id: 'MJX-SVG-global-cache',
            width: '0',
            height: '0',
            style: 'position: absolute; width: 0; height: 0; overflow: hidden; pointer-events: none;',
            'aria-hidden': 'true'
          },
          [svg.fontCache.getCache()]
        );
        const defsSvg = adaptor.outerHTML(cacheNode);
        const css = adaptor.textContent(svg.styleSheet(doc));
        return { defsSvg, css };
      }
    };
  } catch {
    return {
      engine: 'code-fallback',
      render(latex, display) {
        return display
          ? `<pre class="wp-math-fallback"><code>${escHtml(latex)}</code></pre>`
          : `<code class="wp-math-inline-fallback">${escHtml(latex)}</code>`;
      },
      finalize() {
        return { defsSvg: '', css: '' };
      }
    };
  }
}

/**
 * Extracts inline code `` `...` `` and inline TeX `$...$` into placeholders before Markdown
 * emphasis (`**`, `*`) or table cell (`|`) splitting runs.
 */
function protectInlineSpans(line, texEngine, bucket) {
  let out = '';
  let i = 0;
  while (i < line.length) {
    // Inline code span `...`
    if (line[i] === '`') {
      const end = line.indexOf('`', i + 1);
      if (end !== -1) {
        const codeHtml = `<code>${escHtml(line.slice(i + 1, end))}</code>`;
        const tok = `\x00SPAN_${bucket.length}\x00`;
        bucket.push(codeHtml);
        out += tok;
        i = end + 1;
        continue;
      }
    }

    // Escaped dollar \$
    if (line[i] === '\\' && line[i + 1] === '$') {
      const tok = `\x00SPAN_${bucket.length}\x00`;
      bucket.push('$');
      out += tok;
      i += 2;
      continue;
    }

    // Inline math $...$ (not $$)
    if (line[i] === '$' && line[i + 1] !== '$') {
      let j = i + 1;
      let found = -1;
      while (j < line.length) {
        if (line[j] === '$' && line[j - 1] !== '\\') {
          found = j;
          break;
        }
        j++;
      }
      if (found !== -1 && found > i + 1) {
        const rawTex = line.slice(i + 1, found);
        const svgHtml = texEngine.render(rawTex, false);
        const tok = `\x00SPAN_${bucket.length}\x00`;
        bucket.push(svgHtml);
        out += tok;
        i = found + 1;
        continue;
      }
    }

    out += line[i];
    i++;
  }
  return out;
}

function formatProtectedInline(protectedText, bucket) {
  let s = escHtml(protectedText);
  s = s.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
  s = s.replace(/\*([^*]+)\*/g, '<em>$1</em>');
  // Restore placeholders (which may have been nested or untouched by escHtml since \x00SPAN_N\x00 has no HTML special chars)
  s = s.replace(/\x00SPAN_(\d+)\x00/g, (_m, idx) => bucket[Number(idx)]);
  return s;
}

export function renderWhitepaperToHtml(markdown) {
  const texEngine = createTeXEngine();
  const lines = markdown.split(/\r?\n/);
  const html = [];
  const toc = [];
  let i = 0;
  let listMode = null;

  const closeList = () => {
    if (listMode) {
      html.push(listMode === 'ol' ? '</ol>' : '</ul>');
      listMode = null;
    }
  };

  while (i < lines.length) {
    const rawLine = lines[i];
    const trimmed = rawLine.trim();

    // 1. Display math block $$ ... $$ (top-level or indented inside list items)
    if (trimmed.startsWith('$$')) {
      const buf = [];
      if (trimmed === '$$') {
        i++;
        while (i < lines.length && lines[i].trim() !== '$$') {
          buf.push(lines[i]);
          i++;
        }
        if (i < lines.length) i++;
      } else {
        buf.push(trimmed.replace(/^\$\$/, '').replace(/\$\$$/, ''));
        i++;
      }
      const renderedBlock = `<div class="wp-math-block">${texEngine.render(buf.join('\n'), true)}</div>`;
      if (listMode && html.length > 0 && html[html.length - 1].endsWith('</li>')) {
        // Attach display equation cleanly inside the active list item
        html[html.length - 1] = html[html.length - 1].slice(0, -5) + renderedBlock + '</li>';
      } else {
        closeList();
        html.push(renderedBlock);
      }
      continue;
    }

    // 2. Fenced code block
    if (trimmed.startsWith('```')) {
      closeList();
      i++;
      const buf = [];
      while (i < lines.length && !lines[i].trim().startsWith('```')) {
        buf.push(lines[i]);
        i++;
      }
      if (i < lines.length) i++;
      html.push(`<pre tabindex="0"><code>${escHtml(buf.join('\n'))}</code></pre>`);
      continue;
    }

    // 3. Markdown table (protect inline $...$ BEFORE splitting on |)
    if (trimmed.startsWith('|') && i + 1 < lines.length && lines[i + 1].trim().startsWith('|')) {
      closeList();
      const parseProtectedRow = (rowStr) => {
        const bucket = [];
        const prot = protectInlineSpans(rowStr.trim(), texEngine, bucket);
        return prot
          .replace(/^\||\|$/g, '')
          .split('|')
          .map((cell) => formatProtectedInline(cell.trim(), bucket));
      };
      const headers = parseProtectedRow(rawLine);
      i += 2; // skip alignment separator row
      const rows = [];
      while (i < lines.length && lines[i].trim().startsWith('|')) {
        rows.push(parseProtectedRow(lines[i]));
        i++;
      }
      html.push(
        `<div class="table-wrap" tabindex="0"><table class="spec-table"><thead><tr>${headers
          .map((h) => `<th scope="col">${h}</th>`)
          .join('')}</tr></thead><tbody>${rows
          .map((r) => `<tr>${r.map((c) => `<td>${c}</td>`).join('')}</tr>`)
          .join('')}</tbody></table></div>`
      );
      continue;
    }

    // 4. Headings
    const hMatch = /^(#{1,3})\s+(.+)$/.exec(rawLine);
    if (hMatch) {
      closeList();
      const lvl = hMatch[1].length;
      const rawTitle = hMatch[2].trim();
      const bucket = [];
      const prot = protectInlineSpans(rawTitle, texEngine, bucket);
      const renderedTitle = formatProtectedInline(prot, bucket);
      const id = `wp-sec-${toc.length + 1}`;
      if (lvl === 2) {
        toc.push({ id, lvl, titleHtml: renderedTitle });
      }
      const tag = lvl === 1 ? 'h2' : lvl === 2 ? 'h2' : 'h3';
      const cls = lvl === 1 ? ' class="wp-doc-title"' : '';
      html.push(`<${tag}${cls} id="${id}">${renderedTitle}</${tag}>`);
      i++;
      continue;
    }

    // 5. Unordered & ordered lists
    const ulMatch = /^\s*[-*]\s+(.+)$/.exec(rawLine);
    if (ulMatch) {
      if (listMode !== 'ul') {
        closeList();
        html.push('<ul>');
        listMode = 'ul';
      }
      const bucket = [];
      const prot = protectInlineSpans(ulMatch[1], texEngine, bucket);
      html.push(`<li>${formatProtectedInline(prot, bucket)}</li>`);
      i++;
      continue;
    }

    const olMatch = /^\s*\d+\.\s+(.+)$/.exec(rawLine);
    if (olMatch) {
      if (listMode !== 'ol') {
        closeList();
        html.push('<ol>');
        listMode = 'ol';
      }
      const bucket = [];
      const prot = protectInlineSpans(olMatch[1], texEngine, bucket);
      html.push(`<li>${formatProtectedInline(prot, bucket)}</li>`);
      i++;
      continue;
    }

    // 6. Horizontal rule / blank line
    if (trimmed === '' || trimmed === '---') {
      closeList();
      i++;
      continue;
    }

    // 7. Paragraph
    closeList();
    const bucket = [];
    const prot = protectInlineSpans(rawLine, texEngine, bucket);
    html.push(`<p>${formatProtectedInline(prot, bucket)}</p>`);
    i++;
  }
  closeList();

  const { defsSvg, css } = texEngine.finalize();
  const renderedHtml = defsSvg + html.join('\n');
  const tocHtml = toc.map((item) => `<li><a href="#${item.id}">${item.titleHtml}</a></li>`).join('');

  return Object.freeze({
    mathEngine: texEngine.engine,
    mathStylesheet: css,
    renderedHtml,
    tocHtml,
    sectionCount: toc.length
  });
}
