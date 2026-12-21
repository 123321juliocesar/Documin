import fs from 'node:fs';
import path from 'node:path';
import ts from 'typescript';

const root = path.resolve(import.meta.dirname, '..');
const es = JSON.parse(fs.readFileSync(path.join(root, 'src/i18n/es.json'), 'utf8'));
const qu = JSON.parse(fs.readFileSync(path.join(root, 'src/i18n/qu.json'), 'utf8'));
const normalize = text => text.trim().replace(/\s+/g, ' ').replace(/…/g, '...');
const known = new Set(Object.values(es).map(normalize));
const translated = new Set(Object.values(qu).map(normalize));
const neutral = /^(?:Documenta IA|MacIntel|Google|Google Gemini|Gemini|OpenAI|Español|Quechua|Arial|Calibri|Times New Roman|Georgia|Verdana|Tahoma|Courier New|Word|DOCX?|PDF|PNG|JPEG|JPG|TXT|JSON|UTC|DNI|C\.E\.|X|Y|B|I|U|S|A4|KB|GET|POST|PUT|PATCH|DELETE|NFD|Escape|Tab|AbortError|ApiError|InvalidStateError|RenderingCancelledException|Content-Type|Idempotency-Key|Authorization|no-store|no-speech)$/i;
const visibleAttributes = new Set(['title', 'text', 'description', 'placeholder', 'data-placeholder', 'alt', 'aria-label', 'aria-description', 'aria-placeholder', 'aria-valuetext', 'label']);
const ignoredProperties = /^(?:className|class|style|id|key|value|type|role|href|src|accept|htmlFor|color|background|backgroundColor|fontFamily|fontSize|display|gridTemplateColumns|alignItems|justifyContent|position|padding|margin|border|boxShadow|transition|animation|transform|width|height|overflow|selector|target)$/;
const records = new Map();
function add(text, file, line, explicit = false) {
  text = normalize(text);
  if (!/[A-Za-zÁÉÍÓÚÑáéíóúñ]/.test(text) || neutral.test(text) || /^https?:|^[.#/]\S|^(?:rgb|rgba|calc|translate|repeat|linear-gradient)\(/.test(text)) return;
  if (/^[A-Z][A-Z0-9_]+$|^Bearer\b|^DOC \/ \d|^\{value\d+\}(?: \{value\d+\})*$/.test(text)) return;
  if (!explicit && !/^[A-ZÁÉÍÓÚÑ¿¡]/.test(text) && !/\b(?:de|del|para|con|sin|por|se|el|la|los|las|en|no|un|una)\b/.test(text)) return;
  if (!explicit && text.length < 3) return;
  if (!records.has(text)) records.set(text, { text, file: path.relative(root, file).replaceAll('\\', '/'), line });
}
function scan(source, file, offset = 0, script = false) {
  const tree = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true, script || file.endsWith('.js') ? ts.ScriptKind.JS : ts.ScriptKind.TSX);
  function visit(node) {
    let attribute, ignored = false;
    for (let parent = node.parent; parent; parent = parent.parent) {
      if (ts.isImportDeclaration(parent) || ts.isExportDeclaration(parent)) { ignored = true; break; }
      if (ts.isJsxAttribute(parent)) { attribute = parent.name.getText(tree); ignored = !visibleAttributes.has(attribute); break; }
      if (ts.isCallExpression(parent) && /^console\./.test(parent.expression.getText(tree))) { ignored = true; break; }
      if (ts.isPropertyAssignment(parent) && ignoredProperties.test(parent.name.getText(tree).replace(/['"]/g, ''))) { ignored = true; break; }
    }
    const line = tree.getLineAndCharacterOfPosition(node.getStart(tree)).line + 1 + offset;
    if (!ignored) {
      if (ts.isJsxText(node)) add(node.getText(tree), file, line, true);
      else if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) add(node.text, file, line, Boolean(attribute));
      else if (ts.isTemplateExpression(node)) {
        const text = node.head.text + node.templateSpans.map((span, index) => `{value${index}}` + span.literal.text).join('');
        add(text, file, line, Boolean(attribute));
      }
    }
    ts.forEachChild(node, visit);
  }
  visit(tree);
}
function walk(directory) {
  for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
    const file = path.join(directory, entry.name);
    if (entry.isDirectory()) walk(file);
    else if (/\.(jsx|js|astro)$/.test(entry.name) && !/[\\/]lib[\\/](?:i18nCore|icons|motion|wordFormatting|templateEditing)\.js$/.test(file)) {
      const source = fs.readFileSync(file, 'utf8');
      if (entry.name.endsWith('.astro')) {
        const match = source.match(/^---\r?\n([\s\S]*?)\r?\n---/);
        const body = (match ? source.slice(match[0].length) : source).replace(/<script\b[^>]*\/>/g, '').replace(/<script\b[^>]*>([\s\S]*?)<\/script>/g, (full, code, at) => {
          scan(code, file, source.slice(0, (match?.[0].length || 0) + at).split('\n').length - 1, true);
          return '\n'.repeat(full.split('\n').length - 1);
        }).replace(/<!doctype[^>]+>/gi, '');
        if (match) { scan(match[1], file, 1); scan('<>' + body + '</>', file, source.slice(0, match[0].length).split('\n').length - 1); }
        else scan('<>' + source + '</>', file);
      } else scan(source, file);
    }
  }
}
walk(path.join(root, 'src/components'));
walk(path.join(root, 'src/pages'));
walk(path.join(root, 'src/layouts'));
walk(path.join(root, 'src/lib'));
// Server messages surfaced by api.js also belong to the UI dictionary.
function scanServer(directory) {
  for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
    const file = path.join(directory, entry.name);
    if (entry.isDirectory()) { scanServer(file); continue; }
    if (!entry.name.endsWith('.js')) continue;
    const source = fs.readFileSync(file, 'utf8');
    const tree = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true, ts.ScriptKind.JS);
    function visit(node) {
      let message;
      if (ts.isNewExpression(node) && node.expression.getText(tree) === 'HttpError') message = node.arguments?.[1];
      if (ts.isPropertyAssignment(node) && /^(?:mensaje|error)$/.test(node.name.getText(tree))) message = node.initializer;
      if (message) {
        const line = tree.getLineAndCharacterOfPosition(message.getStart(tree)).line + 1;
        if (ts.isStringLiteral(message) || ts.isNoSubstitutionTemplateLiteral(message)) add(message.text, file, line, true);
        else if (ts.isTemplateExpression(message)) add(message.head.text + message.templateSpans.map((span, index) => `{value${index}}` + span.literal.text).join(''), file, line, true);
        else scan(message.getText(tree), file, line - 1, true);
      }
      if (file.includes(path.sep + 'model' + path.sep)) {
        if (ts.isPropertyAssignment(node) && node.name.getText(tree) === 'message') scan(node.initializer.getText(tree), file, 0, true);
        if (ts.isCallExpression(node) && /\.(?:min|max|refine|regex)$/.test(node.expression.getText(tree)) && node.arguments[1] && ts.isStringLiteral(node.arguments[1])) add(node.arguments[1].text, file, tree.getLineAndCharacterOfPosition(node.getStart(tree)).line + 1, true);
      }
      ts.forEachChild(node, visit);
    }
    visit(tree);
  }
}
for (const folder of ['service', 'middleware', 'controller', 'utils', 'model']) scanServer(path.join(root, '../backend', folder));
const missing = [...records.values()].filter(item => !known.has(item.text) && !translated.has(item.text));
const missingKeys = Object.keys(es).filter(key => !qu[key]?.trim());
const report = { entries: Object.keys(es).length, candidates: records.size, missingKeys, missing };
fs.mkdirSync(path.join(root, '.cache'), { recursive: true });
fs.writeFileSync(path.join(root, '.cache/i18n-audit.json'), JSON.stringify(report, null, 2));
console.log(JSON.stringify({ entries: report.entries, candidates: report.candidates, missingKeys, missing: missing.length }, null, 2));
if (process.argv.includes('--list')) console.log(JSON.stringify(missing, null, 2));
if (missingKeys.length || (process.argv.includes('--strict') && missing.length)) process.exitCode = 1;
