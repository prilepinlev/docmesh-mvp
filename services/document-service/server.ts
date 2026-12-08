import http from 'node:http';
import { DocumentStore, type BsonDoc } from '../../shared/documentStore.ts';

export type AccessRole = 'OWNER' | 'EDITOR' | 'VIEWER';

export interface PermissionEntry {
  accountId: string;
  email: string;
  role: AccessRole;
}

// --- MVC: Model ---
export interface DocumentRecord extends BsonDoc {
  folder: string;
  title: string;
  content: string;
  version: number;
  ownerId: string;
  updatedBy: string;
  updatedAt: string;
  permissions: PermissionEntry[];
}

export class DocumentModel {
  private readonly store = new DocumentStore<DocumentRecord>('document_db', 'documents');
  private seeded = false;

  public async seed(): Promise<void> {
    if (this.seeded || (await this.store.query()).length > 0) return;
    this.seeded = true;
    const now = new Date().toISOString();
    await this.store.insert({
      _id: 'doc-arch-01',
      folder: 'Архитектура',
      title: 'Спецификация API Gateway (v2.1)',
      content:
        '1. Назначение шлюза\nЕдиная точка входа GraphQL API Gateway маршрутизирует операции Query и Mutation между четырьмя изолированными микросервисами DocMesh.\n\n' +
        '2. Конкурентное редактирование\nКаждое сохранение передаёт номер ожидаемой ревизии expectedVersion. При несовпадении версий возвращается ошибка VERSION_CONFLICT (оптимистическая блокировка CAS), предотвращая перезапись чужих правок.\n\n' +
        '3. Контроль доступа\nРоли OWNER, EDITOR и VIEWER хранятся в ACL-списке документа и проверяются контроллером до записи в MongoDB.',
      version: 2,
      ownerId: 'acc-01',
      updatedBy: 'Прилепин Л. А.',
      updatedAt: now,
      permissions: [
        { accountId: 'acc-01', email: 'prilepin@docmesh.ru', role: 'OWNER' },
        { accountId: 'acc-02', email: 'smirnova@docmesh.ru', role: 'EDITOR' },
        { accountId: 'acc-03', email: 'kuznetsov@docmesh.ru', role: 'VIEWER' },
      ],
    });
    await this.store.insert({
      _id: 'doc-spec-02',
      folder: 'Требования',
      title: 'Регламент версионирования и отката документов',
      content:
        'Неизменяемые снимки (snapshots) каждой редакции сохраняются в отдельном микросервисе versioning-service (MongoDB version_db). Откат к целевой версии формирует новую инкрементальную ревизию без удаления истории.',
      version: 1,
      ownerId: 'acc-01',
      updatedBy: 'Прилепин Л. А.',
      updatedAt: now,
      permissions: [
        { accountId: 'acc-01', email: 'prilepin@docmesh.ru', role: 'OWNER' },
        { accountId: 'acc-02', email: 'smirnova@docmesh.ru', role: 'EDITOR' },
      ],
    });
    await this.store.insert({
      _id: 'doc-ops-03',
      folder: 'Эксплуатация',
      title: 'Инструкция развёртывания в кластере Kubernetes',
      content:
        'Сборка образов Docker и выкатка манифестов k8s/ выполняются декларативным конвейером Jenkinsfile. Для баз MongoDB применяются StatefulSet с томами PersistentVolumeClaim.',
      version: 1,
      ownerId: 'acc-01',
      updatedBy: 'Смирнова А. В.',
      updatedAt: now,
      permissions: [{ accountId: 'acc-01', email: 'prilepin@docmesh.ru', role: 'OWNER' }],
    });
  }

  public async list(folder?: string, search?: string) {
    await this.seed();
    return this.store.query((d) => {
      if (folder && d.folder !== folder) return false;
      if (search) {
        const s = search.toLowerCase();
        if (!d.title.toLowerCase().includes(s) && !d.content.toLowerCase().includes(s)) return false;
      }
      return true;
    });
  }

  public async get(id: string) {
    await this.seed();
    return this.store.findOne((d) => d._id === id);
  }

  public async create(rec: Omit<DocumentRecord, '_id'>) {
    await this.seed();
    return this.store.insert(rec);
  }

  public async update(id: string, fn: (d: DocumentRecord) => DocumentRecord) {
    await this.seed();
    return this.store.mutateOne((d) => d._id === id, fn);
  }
}

// --- MVC: View ---
export class DocumentView {
  public static render(d: DocumentRecord) {
    return {
      id: d._id,
      folder: d.folder,
      title: d.title,
      content: d.content,
      version: d.version,
      ownerId: d.ownerId,
      updatedBy: d.updatedBy,
      updatedAt: d.updatedAt,
      permissions: d.permissions,
    };
  }
}

// --- MVC: Controller ---
export class DocumentController {
  private readonly model = new DocumentModel();

  public async list(folder?: string, search?: string) {
    const items = await this.model.list(folder, search);
    return items.map((d) => DocumentView.render(d));
  }

  public async get(id: string) {
    const doc = await this.model.get(id);
    if (!doc) throw new Error('NOT_FOUND: Документ не найден');
    return DocumentView.render(doc);
  }

  public async create(input: { folder: string; title: string; content: string; ownerId: string; authorName: string }) {
    if (!input.title.trim()) throw new Error('VALIDATION_ERROR: Заголовок документа не может быть пустым');
    const created = await this.model.create({
      folder: input.folder || 'Общие',
      title: input.title.trim(),
      content: input.content ?? '',
      version: 1,
      ownerId: input.ownerId,
      updatedBy: input.authorName,
      updatedAt: new Date().toISOString(),
      permissions: [{ accountId: input.ownerId, email: 'owner@docmesh.ru', role: 'OWNER' }],
    });
    return DocumentView.render(created);
  }

  public async update(input: {
    documentId: string;
    expectedVersion: number;
    title: string;
    content: string;
    authorName: string;
  }) {
    const current = await this.model.get(input.documentId);
    if (!current) throw new Error('NOT_FOUND: Документ не найден');
    if (current.version !== input.expectedVersion) {
      throw new Error(
        `VERSION_CONFLICT: Документ уже изменён другим соавтором (текущая v${current.version}, передана v${input.expectedVersion})`,
      );
    }
    const updated = await this.model.update(input.documentId, (d) => ({
      ...d,
      title: input.title.trim(),
      content: input.content,
      version: d.version + 1,
      updatedBy: input.authorName,
      updatedAt: new Date().toISOString(),
    }));
    if (!updated) throw new Error('NOT_FOUND: Ошибка обновления');
    return DocumentView.render(updated);
  }

  public async forceApplyVersion(documentId: string, title: string, content: string, authorName: string) {
    const updated = await this.model.update(documentId, (d) => ({
      ...d,
      title,
      content,
      version: d.version + 1,
      updatedBy: authorName,
      updatedAt: new Date().toISOString(),
    }));
    if (!updated) throw new Error('NOT_FOUND: Документ не найден');
    return DocumentView.render(updated);
  }

  public async share(documentId: string, email: string, role: AccessRole) {
    const updated = await this.model.update(documentId, (d) => {
      const idx = d.permissions.findIndex((p) => p.email.toLowerCase() === email.toLowerCase());
      const entry: PermissionEntry = { accountId: `acc-${d.permissions.length + 1}`, email: email.toLowerCase(), role };
      if (idx >= 0) d.permissions[idx] = entry;
      else d.permissions.push(entry);
      return d;
    });
    if (!updated) throw new Error('NOT_FOUND: Документ не найден');
    return DocumentView.render(updated);
  }
}

export function startDocumentService(port = Number(process.env.PORT ?? 5002)): Promise<http.Server> {
  const ctrl = new DocumentController();
  const server = http.createServer(async (req, res) => {
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    if (req.method === 'GET' && req.url === '/health') {
      res.end(JSON.stringify({ status: 'ok', service: 'document-service', db: 'mongodb://document_db' }));
      return;
    }
    try {
      const buf: Buffer[] = [];
      for await (const c of req) buf.push(c as Buffer);
      const body = buf.length ? JSON.parse(Buffer.concat(buf).toString('utf8')) : {};
      if (req.method === 'POST' && req.url === '/internal/docs/list') {
        res.end(JSON.stringify(await ctrl.list(body.folder, body.search))); return;
      }
      if (req.method === 'POST' && req.url === '/internal/docs/get') {
        res.end(JSON.stringify(await ctrl.get(body.id))); return;
      }
      if (req.method === 'POST' && req.url === '/internal/docs/create') {
        res.statusCode = 201; res.end(JSON.stringify(await ctrl.create(body))); return;
      }
      if (req.method === 'POST' && req.url === '/internal/docs/update') {
        res.end(JSON.stringify(await ctrl.update(body))); return;
      }
      if (req.method === 'POST' && req.url === '/internal/docs/rollback-apply') {
        res.end(JSON.stringify(await ctrl.forceApplyVersion(body.documentId, body.title, body.content, body.authorName))); return;
      }
      if (req.method === 'POST' && req.url === '/internal/docs/share') {
        res.end(JSON.stringify(await ctrl.share(body.documentId, body.email, body.role))); return;
      }
      res.statusCode = 404; res.end(JSON.stringify({ error: 'Not Found' }));
    } catch (e: unknown) {
      const msg = e instanceof Error ? e.message : 'Error';
      res.statusCode = msg.startsWith('VERSION_CONFLICT') ? 409 : msg.startsWith('NOT_FOUND') ? 404 : 400;
      res.end(JSON.stringify({ error: msg }));
    }
  });
  return new Promise((r) => server.listen(port, '127.0.0.1', () => {
    console.log(`[document-service] MVC + MongoDB (document_db) + CAS Locking listening on http://127.0.0.1:${port}`);
    r(server);
  }));
}
