import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const SDL_TEXT = fs.readFileSync(path.join(ROOT, 'schema', 'docmesh.graphql'), 'utf8');

export interface DocMeshGatewayConfig {
  port: number;
  identityUrl: string;
  documentUrl: string;
  versioningUrl: string;
  commentUrl: string;
}

async function rpc(url: string, method: string, body?: unknown, auth?: string) {
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (auth) headers['Authorization'] = auth;
  const resp = await fetch(url, { method, headers, body: body !== undefined ? JSON.stringify(body) : undefined });
  const json = await resp.json();
  if (!resp.ok) throw new Error((json as { error?: string }).error ?? `HTTP ${resp.status}`);
  return json;
}

function detectOp(query: string): string {
  const ops = [
    'signUp', 'signIn', 'currentAccount', 'createDocument', 'updateDocument',
    'rollbackDocument', 'shareDocument', 'addComment', 'resolveComment',
    'documents', 'document', 'revisions', 'comments', 'status',
  ];
  for (const op of ops) {
    if (new RegExp(`\\b${op}\\b`).test(query)) return op;
  }
  return 'unknown';
}

// Минималистичная палитра: белый, чёрный и зелёный.
const BASE_CSS = `
:root {
  --paper: #ffffff;
  --sheet: #ffffff;
  --pine: #166534;
  --pine-hover: #14532d;
  --pine-soft: #ecfdf3;
  --ink: #111827;
  --muted: #4b5563;
  --line: #d1d5db;
}
* { box-sizing: border-box; }
body { margin: 0; background: var(--paper); color: var(--ink); font-family: "Segoe UI", Arial, sans-serif; font-size: 13.5px; }
.workspace { display: grid; grid-template-columns: 260px 1fr 310px; min-height: 100vh; }
.sidebar { background: var(--pine); color: #f5f5f4; padding: 20px 16px; display: flex; flex-direction: column; gap: 14px; }
.logo { font-family: Georgia, serif; font-size: 20px; font-weight: 700; letter-spacing: 0.02em; border-bottom: 1px solid rgba(255,255,255,0.16); padding-bottom: 12px; }
.logo small { display: block; font-family: "Segoe UI", sans-serif; font-size: 11px; font-weight: 400; opacity: 0.75; margin-top: 2px; }
.side-section { font-size: 11px; text-transform: uppercase; letter-spacing: 0.08em; opacity: 0.65; margin-top: 6px; }
.doc-item { padding: 9px 10px; border-radius: 3px; cursor: pointer; font-size: 13px; color: #e7e5e4; border: 1px solid transparent; }
.doc-item:hover { background: rgba(255,255,255,0.08); }
.doc-item.active { background: rgba(255,255,255,0.15); border-color: rgba(255,255,255,0.28); font-weight: 600; color: #fff; }
.doc-item .folder-tag { display: block; font-size: 11px; opacity: 0.7; margin-top: 2px; }
.side-btn { background: transparent; border: 1px solid rgba(255,255,255,0.35); color: #fff; padding: 8px 10px; border-radius: 3px; cursor: pointer; font-size: 12.5px; text-align: left; }
.side-btn:hover { background: rgba(255,255,255,0.12); }

.editor-pane { padding: 26px 34px; display: flex; flex-direction: column; gap: 14px; }
.toolbar { display: flex; justify-content: space-between; align-items: center; border-bottom: 1px solid var(--line); padding-bottom: 12px; }
.meta-pill { font-family: Consolas, monospace; font-size: 12px; padding: 4px 9px; background: var(--pine-soft); color: var(--pine); border: 1px solid #bbf7d0; border-radius: 2px; }
.sheet { background: var(--sheet); border: 1px solid var(--line); padding: 24px 28px; display: flex; flex-direction: column; gap: 12px; flex: 1; }
.title-input { width: 100%; border: none; border-bottom: 1px solid var(--line); padding: 6px 0 10px; font-family: Georgia, serif; font-size: 22px; font-weight: 700; color: var(--ink); outline: none; background: transparent; }
.body-area { width: 100%; flex: 1; min-height: 320px; border: none; resize: vertical; font-family: "Segoe UI", Arial, sans-serif; font-size: 14.5px; line-height: 1.6; color: var(--ink); outline: none; }
.save-bar { display: flex; gap: 10px; align-items: center; border-top: 1px solid var(--line); padding-top: 12px; }
.save-bar input { flex: 1; padding: 8px 10px; border: 1px solid var(--line); background: var(--paper); font-size: 13px; }
.btn-pine { background: var(--pine); color: #fff; border: 1px solid var(--pine); padding: 8px 16px; border-radius: 2px; cursor: pointer; font-size: 13px; font-weight: 600; }
.btn-pine:hover { background: var(--pine-hover); }
.btn-ghost { background: #fff; color: var(--pine); border: 1px solid var(--line); padding: 7px 12px; border-radius: 2px; cursor: pointer; font-size: 12.5px; }
.banner { padding: 9px 12px; background: var(--pine-soft); border-left: 3px solid var(--pine); color: var(--pine); font-size: 12.5px; }

.inspector { background: var(--paper); border-left: 1px solid var(--line); padding: 20px 18px; display: flex; flex-direction: column; gap: 18px; }
.panel-title { font-size: 12px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.06em; color: var(--pine); border-bottom: 1px solid var(--line); padding-bottom: 6px; margin: 0 0 10px; }
.rev-card, .cmt-card, .acl-row { background: var(--sheet); border: 1px solid var(--line); padding: 9px 11px; margin-bottom: 8px; font-size: 12.5px; }
.rev-head { display: flex; justify-content: space-between; align-items: center; font-family: Consolas, monospace; font-size: 12px; color: var(--pine); font-weight: 700; }
.muted { color: var(--muted); font-size: 11.5px; margin-top: 3px; }
`;

function renderEditorPage(): string {
  return `<!doctype html>
<html lang="ru">
<head>
  <meta charset="UTF-8" />
  <title>DocMesh — Совместное редактирование и управление документами</title>
  <style>${BASE_CSS}</style>
</head>
<body>
  <div class="workspace">
    <aside class="sidebar">
      <div class="logo">DocMesh<small>Collaborative Docs • GraphQL</small></div>
      <div class="side-section">Рабочее пространство</div>
      <div id="doc-list"></div>
      <div style="margin-top:auto;display:flex;flex-direction:column;gap:8px;">
        <button class="side-btn" onclick="location.href='/graphql'">Открыть GraphQL Inspector</button>
        <div style="font-size:11.5px;opacity:0.75;padding-top:6px;border-top:1px solid rgba(255,255,255,0.15);">
          Автор: Прилепин Л. А.<br/>Роль: OWNER • MongoDB 7
        </div>
      </div>
    </aside>

    <main class="editor-pane">
      <div class="toolbar">
        <div>
          <span class="meta-pill" id="doc-ver">v2 • CAS Lock Active</span>
          <span style="margin-left:10px;color:var(--muted);font-size:12.5px;" id="doc-updated">Обновлён: —</span>
        </div>
        <div style="display:flex;gap:8px;">
          <button class="btn-ghost" onclick="simulateConflict()">Проверить конфликт версий</button>
          <button class="btn-ghost" onclick="location.href='/graphql'">SDL / GraphQL</button>
        </div>
      </div>
      <div id="banner" class="banner" style="display:none;"></div>
      <div class="sheet">
        <input id="ed-title" class="title-input" value="" />
        <textarea id="ed-body" class="body-area"></textarea>
        <div class="save-bar">
          <input id="ed-note" value="Уточнена схема оптимистической блокировки" placeholder="Комментарий к новой ревизии..." />
          <button class="btn-pine" onclick="saveDoc()">Сохранить ревизию</button>
        </div>
      </div>
    </main>

    <aside class="inspector">
      <div>
        <h3 class="panel-title">Соавторы и права (ACL)</h3>
        <div id="acl-list"></div>
      </div>
      <div>
        <h3 class="panel-title">История ревизий (version_db)</h3>
        <div id="rev-list"></div>
      </div>
      <div>
        <h3 class="panel-title">Комментарии (comment_db)</h3>
        <div id="cmt-list"></div>
      </div>
    </aside>
  </div>
<script>
let docs = [], activeDoc = null;
function notify(m) { const b = document.getElementById('banner'); b.textContent = m; b.style.display = 'block'; }
async function gql(query, variables = {}) {
  const r = await fetch('/graphql', { method: 'POST', headers: {'Content-Type':'application/json'}, body: JSON.stringify({ query, variables }) });
  const j = await r.json();
  if (j.errors && j.errors.length) throw new Error(j.errors[0].message);
  return j.data;
}
async function loadWorkspace(selectId) {
  const d = await gql('query Docs { documents { id folder title content version updatedBy updatedAt permissions { email role } } }');
  docs = d.documents;
  const target = selectId ? docs.find(x => x.id === selectId) : docs[0];
  renderSidebar(target ? target.id : null);
  if (target) await selectDoc(target.id);
}
function renderSidebar(activeId) {
  document.getElementById('doc-list').innerHTML = docs.map(d =>
    '<div class="doc-item ' + (d.id === activeId ? 'active' : '') + '" onclick="selectDoc(\\'' + d.id + '\\')">' +
    d.title + '<span class="folder-tag">' + d.folder + ' • v' + d.version + '</span></div>'
  ).join('');
}
async function selectDoc(id) {
  activeDoc = docs.find(x => x.id === id);
  renderSidebar(id);
  document.getElementById('ed-title').value = activeDoc.title;
  document.getElementById('ed-body').value = activeDoc.content;
  document.getElementById('doc-ver').textContent = 'Ревизия v' + activeDoc.version + ' • CAS Lock';
  document.getElementById('doc-updated').textContent = 'Редактор: ' + activeDoc.updatedBy;
  document.getElementById('acl-list').innerHTML = activeDoc.permissions.map(p =>
    '<div class="acl-row"><strong>' + p.email + '</strong><div class="muted">Роль доступа: ' + p.role + '</div></div>'
  ).join('');
  const rv = await gql('query Revs($documentId: ID!) { revisions(documentId: $documentId) { version authorName changeNote createdAt } }', { documentId: id });
  document.getElementById('rev-list').innerHTML = rv.revisions.map(r =>
    '<div class="rev-card"><div class="rev-head"><span>v' + r.version + ' — ' + r.authorName + '</span><button class="btn-ghost" style="padding:2px 6px;font-size:11px;" onclick="rollback(' + r.version + ')">Откатить</button></div><div class="muted">' + r.changeNote + '</div></div>'
  ).join('') || '<div class="muted">Ревизий пока нет</div>';
  const cm = await gql('query Cmts($documentId: ID!) { comments(documentId: $documentId) { id authorName body state } }', { documentId: id });
  document.getElementById('cmt-list').innerHTML = cm.comments.map(c =>
    '<div class="cmt-card"><strong>' + c.authorName + '</strong> <span class="muted">[' + c.state + ']</span><div style="margin-top:4px;">' + c.body + '</div></div>'
  ).join('') || '<div class="muted">Комментариев нет</div>';
}
async function saveDoc() {
  try {
    const d = await gql('mutation Upd($input: UpdateDocInput!) { updateDocument(input: $input) { id version } }', {
      input: {
        documentId: activeDoc.id, expectedVersion: activeDoc.version,
        title: document.getElementById('ed-title').value, content: document.getElementById('ed-body').value,
        authorName: 'Прилепин Л. А.', changeNote: document.getElementById('ed-note').value || 'Правка документа'
      }
    });
    notify('Сохранена новая ревизия v' + d.updateDocument.version + ' в MongoDB (document_db + version_db)');
    await loadWorkspace(activeDoc.id);
  } catch (e) { notify(e.message); }
}
async function simulateConflict() {
  try {
    await gql('mutation Upd($input: UpdateDocInput!) { updateDocument(input: $input) { id } }', {
      input: { documentId: activeDoc.id, expectedVersion: activeDoc.version - 1, title: activeDoc.title, content: activeDoc.content, authorName: 'Смирнова А. В.', changeNote: 'Устаревшая правка' }
    });
  } catch (e) { notify('Перехвачен конфликт совместного редактирования: ' + e.message); }
}
async function rollback(ver) {
  await gql('mutation Rb($documentId: ID!, $targetVersion: Int!, $authorName: String!) { rollbackDocument(documentId: $documentId, targetVersion: $targetVersion, authorName: $authorName) { id version } }',
    { documentId: activeDoc.id, targetVersion: ver, authorName: 'Прилепин Л. А.' });
  notify('Выполнен откат содержимого к ревизии v' + ver);
  await loadWorkspace(activeDoc.id);
}
loadWorkspace();
</script>
</body>
</html>`;
}

function renderInspectorPage(): string {
  return `<!doctype html>
<html lang="ru">
<head>
  <meta charset="UTF-8" />
  <title>DocMesh — GraphQL API Gateway Inspector</title>
  <style>${BASE_CSS}
    .insp-shell { max-width: 1200px; margin: 0 auto; padding: 24px 28px; }
    .insp-top { display: flex; justify-content: space-between; align-items: center; border-bottom: 2px solid var(--pine); padding-bottom: 12px; margin-bottom: 18px; }
    .insp-grid { display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 1.2fr); gap: 18px; }
    .insp-grid > div { min-width: 0; }
    .mono-box { width: 100%; font-family: Consolas, monospace; font-size: 12.5px; padding: 12px; border: 1px solid var(--line); background: #fff; color: var(--ink); white-space: pre-wrap; word-break: break-word; }
  </style>
</head>
<body>
  <div class="insp-shell">
    <div class="insp-top">
      <div>
        <strong style="font-family:Georgia,serif;font-size:20px;color:var(--pine);">DocMesh — GraphQL API Gateway</strong>
        <div class="muted">Единый шлюз :5000 -> Identity (:5001) | Document (:5002) | Versioning (:5003) | Comment (:5004)</div>
      </div>
      <button class="btn-pine" onclick="location.href='/'">← Вернуться в редактор</button>
    </div>
    <div class="insp-grid">
      <div>
        <div class="panel-title">GraphQL Query (schema/docmesh.graphql)</div>
        <textarea id="q" class="mono-box" rows="12">query GetWorkspaceDocs {
  documents {
    id
    folder
    title
    version
    updatedBy
    permissions {
      email
      role
    }
  }
}</textarea>
        <div style="margin-top:10px;"><button class="btn-pine" onclick="execQ()">Выполнить запрос</button></div>
      </div>
      <div>
        <div class="panel-title">Ответ GraphQL Gateway (JSON)</div>
        <pre id="out" class="mono-box" style="margin:0;min-height:265px;">Выполнение...</pre>
      </div>
    </div>
    <div style="margin-top:18px;">
      <div class="panel-title">Спецификация GraphQL Schema Language (SDL)</div>
      <pre class="mono-box" style="max-height:200px;overflow:auto;background:var(--paper);">${SDL_TEXT.replaceAll('<', '&lt;')}</pre>
    </div>
  </div>
<script>
async function execQ() {
  const r = await fetch('/graphql', { method:'POST', headers:{'Content-Type':'application/json'}, body: JSON.stringify({ query: document.getElementById('q').value }) });
  document.getElementById('out').textContent = JSON.stringify(await r.json(), null, 2);
}
execQ();
</script>
</body>
</html>`;
}

export function startDocMeshGateway(cfg: DocMeshGatewayConfig): Promise<http.Server> {
  const server = http.createServer(async (req, res) => {
    if (req.method === 'GET' && req.url === '/health') {
      res.setHeader('Content-Type', 'application/json');
      res.end(JSON.stringify({ status: 'ok', service: 'docmesh-gateway', protocol: 'GraphQL' }));
      return;
    }
    if (req.method === 'GET' && req.url === '/') {
      res.setHeader('Content-Type', 'text/html; charset=utf-8');
      res.end(renderEditorPage());
      return;
    }
    if (req.method === 'GET' && req.url === '/graphql') {
      res.setHeader('Content-Type', 'text/html; charset=utf-8');
      res.end(renderInspectorPage());
      return;
    }
    if (req.method === 'POST' && req.url === '/graphql') {
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      try {
        const buf: Buffer[] = [];
        for await (const c of req) buf.push(c as Buffer);
        const { query = '', variables = {} } = JSON.parse(Buffer.concat(buf).toString('utf8'));
        const op = detectOp(query);
        console.log(`[docmesh-gateway] POST /graphql -> op=${op}`);
        let data: Record<string, unknown>;
        switch (op) {
          case 'status': data = { status: 'DocMesh GraphQL Gateway OK' }; break;
          case 'signUp': data = { signUp: await rpc(`${cfg.identityUrl}/internal/signup`, 'POST', variables.input) }; break;
          case 'signIn': data = { signIn: await rpc(`${cfg.identityUrl}/internal/signin`, 'POST', variables.input) }; break;
          case 'currentAccount': data = { currentAccount: await rpc(`${cfg.identityUrl}/internal/current`, 'GET', undefined, req.headers.authorization) }; break;
          case 'documents': data = { documents: await rpc(`${cfg.documentUrl}/internal/docs/list`, 'POST', variables) }; break;
          case 'document': data = { document: await rpc(`${cfg.documentUrl}/internal/docs/get`, 'POST', variables) }; break;
          case 'createDocument': {
            const created = await rpc(`${cfg.documentUrl}/internal/docs/create`, 'POST', variables.input) as any;
            await rpc(`${cfg.versioningUrl}/internal/revisions/record`, 'POST', {
              documentId: created.id, version: created.version, title: created.title,
              content: created.content, authorName: variables.input.authorName, changeNote: 'Создание документа',
            });
            data = { createDocument: created };
            break;
          }
          case 'updateDocument': {
            const updated = await rpc(`${cfg.documentUrl}/internal/docs/update`, 'POST', variables.input) as any;
            await rpc(`${cfg.versioningUrl}/internal/revisions/record`, 'POST', {
              documentId: updated.id, version: updated.version, title: updated.title,
              content: updated.content, authorName: variables.input.authorName, changeNote: variables.input.changeNote,
            });
            data = { updateDocument: updated };
            break;
          }
          case 'rollbackDocument': {
            const target = await rpc(`${cfg.versioningUrl}/internal/revisions/get`, 'POST', {
              documentId: variables.documentId, targetVersion: variables.targetVersion,
            }) as any;
            const rolled = await rpc(`${cfg.documentUrl}/internal/docs/rollback-apply`, 'POST', {
              documentId: variables.documentId, title: target.title, content: target.content, authorName: variables.authorName,
            }) as any;
            await rpc(`${cfg.versioningUrl}/internal/revisions/record`, 'POST', {
              documentId: rolled.id, version: rolled.version, title: rolled.title,
              content: rolled.content, authorName: variables.authorName, changeNote: `Откат к версии v${variables.targetVersion}`,
            });
            data = { rollbackDocument: rolled };
            break;
          }
          case 'shareDocument': data = { shareDocument: await rpc(`${cfg.documentUrl}/internal/docs/share`, 'POST', variables.input) }; break;
          case 'revisions': data = { revisions: await rpc(`${cfg.versioningUrl}/internal/revisions/list`, 'POST', variables) }; break;
          case 'comments': data = { comments: await rpc(`${cfg.commentUrl}/internal/comments/list`, 'POST', variables) }; break;
          case 'addComment': data = { addComment: await rpc(`${cfg.commentUrl}/internal/comments/add`, 'POST', variables.input) }; break;
          case 'resolveComment': data = { resolveComment: await rpc(`${cfg.commentUrl}/internal/comments/resolve`, 'POST', variables) }; break;
          default: throw new Error(`UNKNOWN_OP: ${op}`);
        }
        res.end(JSON.stringify({ data }));
      } catch (e: unknown) {
        const message = e instanceof Error ? e.message : 'Internal error';
        console.error(`[docmesh-gateway] GraphQL error: ${message}`);
        res.end(JSON.stringify({ data: null, errors: [{ message }] }));
      }
      return;
    }
    res.statusCode = 404; res.end('Not Found');
  });
  return new Promise((r) => server.listen(cfg.port, '127.0.0.1', () => {
    console.log(`[docmesh-gateway] GraphQL API Gateway listening on http://127.0.0.1:${cfg.port} (Inspector: /graphql)`);
    r(server);
  }));
}
