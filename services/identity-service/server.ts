import http from 'node:http';
import { DocumentStore, type BsonDoc } from '../../shared/documentStore.ts';
import { hashSecret, checkSecret, issueToken, parseToken } from '../../shared/authCrypto.ts';

// --- MVC: Model ---
export interface AccountDoc extends BsonDoc {
  email: string;
  displayName: string;
  department: string;
  passwordHash: string;
  createdAt: string;
}

export class AccountModel {
  private readonly store = new DocumentStore<AccountDoc>('identity_db', 'accounts');
  public findByEmail(email: string) {
    const norm = email.trim().toLowerCase();
    return this.store.findOne((a) => a.email === norm);
  }
  public findById(id: string) {
    return this.store.findOne((a) => a._id === id);
  }
  public create(data: Omit<AccountDoc, '_id' | 'createdAt'>) {
    return this.store.insert({ ...data, email: data.email.trim().toLowerCase(), createdAt: new Date().toISOString() });
  }
}

// --- MVC: View ---
export class AccountView {
  public static toDTO(doc: AccountDoc) {
    return {
      id: doc._id,
      email: doc.email,
      displayName: doc.displayName,
      department: doc.department,
      createdAt: doc.createdAt,
    };
  }
}

// --- MVC: Controller ---
export class IdentityController {
  private readonly model = new AccountModel();

  public async signUp(input: { email: string; password: string; displayName: string; department?: string }) {
    if (!input.email || input.password.length < 6) throw new Error('VALIDATION_ERROR: Некорректный email или пароль');
    if (await this.model.findByEmail(input.email)) throw new Error('CONFLICT: Учётная запись уже существует');
    const created = await this.model.create({
      email: input.email,
      displayName: input.displayName.trim(),
      department: input.department?.trim() || 'Проектный отдел',
      passwordHash: hashSecret(input.password),
    });
    return { token: issueToken(created._id, created.email, created.displayName), account: AccountView.toDTO(created) };
  }

  public async signIn(email: string, password: string) {
    const acc = await this.model.findByEmail(email);
    if (!acc || !checkSecret(password, acc.passwordHash)) throw new Error('UNAUTHORIZED: Неверные учётные данные');
    return { token: issueToken(acc._id, acc.email, acc.displayName), account: AccountView.toDTO(acc) };
  }

  public async current(authHeader?: string) {
    if (!authHeader?.startsWith('Bearer ')) throw new Error('UNAUTHORIZED: Токен отсутствует');
    const claims = parseToken(authHeader.slice(7).trim());
    if (!claims) throw new Error('UNAUTHORIZED: Недействительный JWT-токен');
    const acc = await this.model.findById(claims.sub);
    if (!acc) throw new Error('NOT_FOUND: Профиль не найден');
    return AccountView.toDTO(acc);
  }
}

export function startIdentityService(port = Number(process.env.PORT ?? 5001)): Promise<http.Server> {
  const ctrl = new IdentityController();
  const server = http.createServer(async (req, res) => {
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    if (req.method === 'GET' && req.url === '/health') {
      res.end(JSON.stringify({ status: 'ok', service: 'identity-service', db: 'mongodb://identity_db' }));
      return;
    }
    try {
      const buf: Buffer[] = [];
      for await (const c of req) buf.push(c as Buffer);
      const body = buf.length ? JSON.parse(Buffer.concat(buf).toString('utf8')) : {};
      if (req.method === 'POST' && req.url === '/internal/signup') {
        res.statusCode = 201;
        res.end(JSON.stringify(await ctrl.signUp(body)));
        return;
      }
      if (req.method === 'POST' && req.url === '/internal/signin') {
        res.end(JSON.stringify(await ctrl.signIn(body.email, body.password)));
        return;
      }
      if (req.method === 'GET' && req.url === '/internal/current') {
        res.end(JSON.stringify(await ctrl.current(req.headers.authorization)));
        return;
      }
      res.statusCode = 404; res.end(JSON.stringify({ error: 'Not Found' }));
    } catch (e: unknown) {
      const msg = e instanceof Error ? e.message : 'Error';
      res.statusCode = msg.startsWith('CONFLICT') ? 409 : msg.startsWith('UNAUTHORIZED') ? 401 : 400;
      res.end(JSON.stringify({ error: msg }));
    }
  });
  return new Promise((r) => server.listen(port, '127.0.0.1', () => {
    console.log(`[identity-service] MVC + MongoDB (identity_db) listening on http://127.0.0.1:${port}`);
    r(server);
  }));
}
