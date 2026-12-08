/**
 * Builds web/privacy.html from the notice in docs/privacy-notice-DRAFT.md (everything between the first "---" rule and "## For the owner").
 * The notice text is edited in the .md; run this to regenerate the page:   node scripts/build-privacy-page.mjs
 * unit/privacy-page.test.js fails if web/privacy.html is not exactly what this produces, so the two cannot drift apart.
 * Supports the small markdown subset the notice uses: "## " headings, "- " bullets, paragraphs, pipe tables, **bold**.
 */
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const SOURCE = path.join(ROOT, 'docs', 'privacy-notice-DRAFT.md');
export const TARGET = path.join(ROOT, 'web', 'privacy.html');

const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const inline = (s) => esc(s)
  .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
  .replace(/\b([\w.+-]+@[\w-]+(?:\.[\w-]+)+)\b/g, '<a href="mailto:$1">$1</a>');

/** The notice itself: after the first "---" line, before "## For the owner" (and without the closing rule). */
export function noticeMarkdown(md) {
  const afterRule = md.split(/^---\s*$/m).slice(1).join('---');
  return afterRule.split(/^## For the owner/m)[0].replace(/\n---\s*$/m, '').trim();
}

export function render(md) {
  const lines = noticeMarkdown(md).split('\n');
  const out = [];
  let i = 0;
  while (i < lines.length) {
    const line = lines[i];
    if (!line.trim()) { i++; continue; }
    if (line.startsWith('## ')) { out.push(`<h2>${inline(line.slice(3).trim())}</h2>`); i++; continue; }
    if (line.startsWith('- ')) {
      const items = [];
      while (i < lines.length && lines[i].startsWith('- ')) { items.push(`<li>${inline(lines[i].slice(2).trim())}</li>`); i++; }
      out.push(`<ul>\n${items.join('\n')}\n</ul>`);
      continue;
    }
    if (line.startsWith('|')) {
      const rows = [];
      while (i < lines.length && lines[i].startsWith('|')) { rows.push(lines[i]); i++; }
      const cells = (r) => r.trim().replace(/^\||\|$/g, '').split('|').map(c => c.trim());
      const [head, , ...body] = rows;
      out.push(`<div class="table-scroll" role="region" aria-label="Table, scrolls sideways if it is wider than the screen" tabindex="0">\n<table class="legal-table">\n<thead><tr>${cells(head).map(c => `<th scope="col">${inline(c)}</th>`).join('')}</tr></thead>\n<tbody>\n${body.map(r => `<tr>${cells(r).map(c => `<td>${inline(c)}</td>`).join('')}</tr>`).join('\n')}\n</tbody>\n</table>\n</div>`);
      continue;
    }
    const para = [];
    while (i < lines.length && lines[i].trim() && !/^(## |- |\|)/.test(lines[i])) { para.push(lines[i].trim()); i++; }
    out.push(`<p>${inline(para.join(' '))}</p>`);
  }
  return `<!DOCTYPE html>
<html lang="en-GB">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>Privacy notice - School Scanner</title>
  <meta name="description" content="How School Scanner uses your information: what is collected and why, who else sees it, and how long it is kept.">
  <link rel="canonical" href="https://schoolscanner.co.uk/privacy.html">
  <link rel="stylesheet" href="styles.css">
</head>
<body>
  <a class="skip-link" href="#main">Skip to content</a>
  <main id="main" class="page-shell">
    <article class="legal-page">
      <p class="legal-back"><a href="./">&larr; Back to School Scanner</a></p>
      <h1>Privacy notice</h1>
${out.join('\n').split('\n').map(l => '      ' + l).join('\n')}
    </article>
  </main>
</body>
</html>
`;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  fs.writeFileSync(TARGET, render(fs.readFileSync(SOURCE, 'utf8')));
  console.log('wrote', path.relative(ROOT, TARGET));
}
