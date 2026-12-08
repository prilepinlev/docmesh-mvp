import http from 'node:http';
import { DocumentStore, type BsonDoc } from '../../shared/documentStore.ts';

// --- MVC: Model ---
export interface RevisionDoc extends BsonDoc {
  documentId: string;
  version: number;
  title: string;
  content: string;
  authorName: string;
  changeNote: string;
  createdAt: string;
}

export class RevisionModel {
  private readonly store = new DocumentStore<RevisionDoc>('version_db', 'revisions');
  private seeded = false;

  public async ensureSeed() {
    if (this.seeded || (await this.store.query()).length > 0) return;
    this.seeded = true;
    await this.store.insert({
      _id: 'rev-001',
      documentId: 'doc-arch-01',
      version: 1,
      title: 'Спецификация API Gateway (черновик)',
      content: '1. Назначение шлюза\nПервоначальный черновик схемы GraphQL API Gateway для DocMesh.',
      authorName: 'Прилепин Л. А.',
      changeNote: 'Первичная публикация черновика',
      createdAt: '2026-11-28T10:15:00.000Z',
    });
    await this.store.insert({
      _id: 'rev-002',
      documentId: 'doc-arch-01',
      version: 2,
      title: 'Спецификация API Gateway (v2.1)',
      content:
        '1. Назначение шлюза\nЕдиная точка входа GraphQL API Gateway маршрутизирует операции Query и Mutation между четырьмя изолированными микросервисами DocMesh.\n\n' +
        '2. Конкурентное редактирование\nКаждое сохранение передаёт номер ожидаемой ревизии expectedVersion. При несовпадении версий возвращается ошибка VERSION_CONFLICT (оптимистическая блокировка CAS), предотвращая перезапись чужих правок.',
      authorName: 'Смирнова А. В.',
      changeNote: 'Добавлен раздел о CAS-блокировке версий',
      createdAt: '2026-12-02T14:40:00.000Z',
    });
  }

  public async listByDocument(documentId: string) {
    await this.ensureSeed();
    const rows = await this.store.query((r) => r.documentId === documentId);
    return rows.sort((a, b) => b.version - a.version);
  }

  public async findVersion(documentId: string, version: number) {
    await this.ensureSeed();
    return this.store.findOne((r) => r.documentId === documentId && r.version === version);
  }

  public async saveSnapshot(rec: Omit<RevisionDoc, '_id' | 'createdAt'>) {
    await this.ensureSeed();
    return this.store.insert({ ...rec, createdAt: new Date().toISOString() });
  }
}

// --- MVC: View ---
export class RevisionView {
  public static render(r: RevisionDoc) {
    return {
      id: r._id,
      documentId: r.documentId,
      version: r.version,
      title: r.title,
      content: r.content,
      authorName: r.authorName,
      changeNote: r.changeNote,
      createdAt: r.createdAt,
    };
  }
}

// --- MVC: Controller ---
export class VersioningController {
  private readonly model = new RevisionModel();
  public async list(documentId: string) {
    return (await this.model.listByDocument(documentId)).map(RevisionView.render);
  }
  public async record(input: Omit<RevisionDoc, '_id' | 'createdAt'>) {
    return RevisionView.render(await this.model.saveSnapshot(input));
  }
  public async getTarget(documentId: string, targetVersion: number) {
    const rev = await this.model.findVersion(documentId, targetVersion);
    if (!rev) throw new Error(`NOT_FOUND: Ревизия v${targetVersion} не найдена`);
    return RevisionView.render(rev);
  }
}

export function startVersioningService(port = Number(process.env.PORT ?? 5003)): Promise<http.Server> {
  const ctrl = new VersioningController();
  const server = http.createServer(async (req, res) => {
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    if (req.method === 'GET' && req.url === '/health') {
      res.end(JSON.stringify({ status: 'ok', service: 'versioning-service', db: 'mongodb://version_db' }));
      return;
    }
    try {
      const buf: Buffer[] = [];
      for await (const c of req) buf.push(c as Buffer);
      const body = buf.length ? JSON.parse(Buffer.concat(buf).toString('utf8')) : {};
      if (req.method === 'POST' && req.url === '/internal/revisions/list') {
        res.end(JSON.stringify(await ctrl.list(body.documentId))); return;
      }
      if (req.method === 'POST' && req.url === '/internal/revisions/record') {
        res.statusCode = 201; res.end(JSON.stringify(await ctrl.record(body))); return;
      }
      if (req.method === 'POST' && req.url === '/internal/revisions/get') {
        res.end(JSON.stringify(await ctrl.getTarget(body.documentId, body.targetVersion))); return;
      }
      res.statusCode = 404; res.end(JSON.stringify({ error: 'Not Found' }));
    } catch (e: unknown) {
      const msg = e instanceof Error ? e.message : 'Error';
      res.statusCode = msg.startsWith('NOT_FOUND') ? 404 : 400;
      res.end(JSON.stringify({ error: msg }));
    }
  });
  return new Promise((r) => server.listen(port, '127.0.0.1', () => {
    console.log(`[versioning-service] MVC + MongoDB (version_db) Snapshots listening on http://127.0.0.1:${port}`);
    r(server);
  }));
}
