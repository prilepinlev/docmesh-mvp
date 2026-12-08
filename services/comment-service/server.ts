import http from 'node:http';
import { DocumentStore, type BsonDoc } from '../../shared/documentStore.ts';

export type CommentState = 'OPEN' | 'RESOLVED';

// --- MVC: Model ---
export interface CommentDoc extends BsonDoc {
  documentId: string;
  authorName: string;
  body: string;
  state: CommentState;
  createdAt: string;
}

export class CommentModel {
  private readonly store = new DocumentStore<CommentDoc>('comment_db', 'comments');
  private seeded = false;

  public async ensureSeed() {
    if (this.seeded || (await this.store.query()).length > 0) return;
    this.seeded = true;
    await this.store.insert({
      _id: 'cmt-001',
      documentId: 'doc-arch-01',
      authorName: 'Смирнова А. В.',
      body: 'Уточнила формат ошибки VERSION_CONFLICT в разделе 2 — проверь перед релизом.',
      state: 'OPEN',
      createdAt: '2026-12-03T11:20:00.000Z',
    });
  }

  public async list(documentId: string) {
    await this.ensureSeed();
    return this.store.query((c) => c.documentId === documentId);
  }

  public async add(documentId: string, authorName: string, body: string) {
    await this.ensureSeed();
    return this.store.insert({ documentId, authorName, body: body.trim(), state: 'OPEN', createdAt: new Date().toISOString() });
  }

  public async resolve(commentId: string) {
    await this.ensureSeed();
    return this.store.mutateOne((c) => c._id === commentId, (c) => ({ ...c, state: 'RESOLVED' }));
  }
}

// --- MVC: View ---
export class CommentView {
  public static render(c: CommentDoc) {
    return { id: c._id, documentId: c.documentId, authorName: c.authorName, body: c.body, state: c.state, createdAt: c.createdAt };
  }
}

// --- MVC: Controller ---
export class CommentController {
  private readonly model = new CommentModel();
  public async list(documentId: string) { return (await this.model.list(documentId)).map(CommentView.render); }
  public async add(documentId: string, authorName: string, body: string) {
    if (!body.trim()) throw new Error('VALIDATION_ERROR: Текст комментария пуст');
    return CommentView.render(await this.model.add(documentId, authorName, body));
  }
  public async resolve(commentId: string) {
    const c = await this.model.resolve(commentId);
    if (!c) throw new Error('NOT_FOUND: Комментарий не найден');
    return CommentView.render(c);
  }
}

export function startCommentService(port = Number(process.env.PORT ?? 5004)): Promise<http.Server> {
  const ctrl = new CommentController();
  const server = http.createServer(async (req, res) => {
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    if (req.method === 'GET' && req.url === '/health') {
      res.end(JSON.stringify({ status: 'ok', service: 'comment-service', db: 'mongodb://comment_db' }));
      return;
    }
    try {
      const buf: Buffer[] = [];
      for await (const c of req) buf.push(c as Buffer);
      const body = buf.length ? JSON.parse(Buffer.concat(buf).toString('utf8')) : {};
      if (req.method === 'POST' && req.url === '/internal/comments/list') {
        res.end(JSON.stringify(await ctrl.list(body.documentId))); return;
      }
      if (req.method === 'POST' && req.url === '/internal/comments/add') {
        res.statusCode = 201; res.end(JSON.stringify(await ctrl.add(body.documentId, body.authorName, body.body))); return;
      }
      if (req.method === 'POST' && req.url === '/internal/comments/resolve') {
        res.end(JSON.stringify(await ctrl.resolve(body.commentId))); return;
      }
      res.statusCode = 404; res.end(JSON.stringify({ error: 'Not Found' }));
    } catch (e: unknown) {
      const msg = e instanceof Error ? e.message : 'Error';
      res.statusCode = msg.startsWith('NOT_FOUND') ? 404 : 400;
      res.end(JSON.stringify({ error: msg }));
    }
  });
  return new Promise((r) => server.listen(port, '127.0.0.1', () => {
    console.log(`[comment-service] MVC + MongoDB (comment_db) Threads listening on http://127.0.0.1:${port}`);
    r(server);
  }));
}
