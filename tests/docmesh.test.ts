import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import type http from 'node:http';

import { startIdentityService } from '../services/identity-service/server.ts';
import { startDocumentService } from '../services/document-service/server.ts';
import { startVersioningService } from '../services/versioning-service/server.ts';
import { startCommentService } from '../services/comment-service/server.ts';
import { startDocMeshGateway } from '../gateway/gateway.ts';

const URL = 'http://127.0.0.1:5100/graphql';
const running: http.Server[] = [];

async function gql(query: string, variables: Record<string, unknown> = {}, token?: string) {
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (token) headers['Authorization'] = `Bearer ${token}`;
  const res = await fetch(URL, { method: 'POST', headers, body: JSON.stringify({ query, variables }) });
  return (await res.json()) as { data: any; errors?: Array<{ message: string }> };
}

describe('DocMesh Collaborative Documents — Integration Test Suite (8 cases)', () => {
  let ownerId = '';
  let token = '';
  let docId = '';
  let commentId = '';

  before(async () => {
    running.push(await startIdentityService(5101));
    running.push(await startDocumentService(5102));
    running.push(await startVersioningService(5103));
    running.push(await startCommentService(5104));
    running.push(
      await startDocMeshGateway({
        port: 5100,
        identityUrl: 'http://127.0.0.1:5101',
        documentUrl: 'http://127.0.0.1:5102',
        versioningUrl: 'http://127.0.0.1:5103',
        commentUrl: 'http://127.0.0.1:5104',
      }),
    );
  });

  after(async () => {
    for (const s of running) await new Promise((r) => s.close(r));
  });

  it('T-01: Регистрация участника и выдача JWT (identity-service)', async () => {
    const r = await gql('mutation SignUp($input: SignUpInput!) { signUp(input: $input) { token account { id email displayName } } }', {
      input: { email: 'prilepin@docmesh.ru', password: 'SecurePassword123', displayName: 'Прилепин Лев Александрович', department: 'ИИТ ИиППО' },
    });
    assert.equal(r.errors, undefined);
    ownerId = r.data.signUp.account.id;
    token = r.data.signUp.token;
    assert.equal(token.split('.').length, 3);
  });

  it('T-02: Проверка текущей сессии по Bearer JWT (query currentAccount)', async () => {
    const r = await gql('query Current { currentAccount { id email displayName } }', {}, token);
    assert.equal(r.errors, undefined);
    assert.equal(r.data.currentAccount.email, 'prilepin@docmesh.ru');
  });

  it('T-03: Создание нового документа и первичной ревизии v1 (document + versioning)', async () => {
    const r = await gql('mutation Create($input: CreateDocInput!) { createDocument(input: $input) { id version title } }', {
      input: { folder: 'Проекты', title: 'Архитектура DocMesh', content: 'Черновик версии 1', ownerId, authorName: 'Прилепин Л. А.' },
    });
    assert.equal(r.errors, undefined);
    docId = r.data.createDocument.id;
    assert.equal(r.data.createDocument.version, 1);
  });

  it('T-04: Совместное обновление документа с проверкой expectedVersion (v1 -> v2)', async () => {
    const r = await gql('mutation Upd($input: UpdateDocInput!) { updateDocument(input: $input) { id version content } }', {
      input: { documentId: docId, expectedVersion: 1, title: 'Архитектура DocMesh', content: 'Обновлённый текст v2', authorName: 'Смирнова А. В.', changeNote: 'Дополнено описание GraphQL' },
    });
    assert.equal(r.errors, undefined);
    assert.equal(r.data.updateDocument.version, 2);
  });

  it('T-05: Защита от перезаписи чужих правок — оптимистическая блокировка VERSION_CONFLICT', async () => {
    const r = await gql('mutation Upd($input: UpdateDocInput!) { updateDocument(input: $input) { id version } }', {
      input: { documentId: docId, expectedVersion: 1, title: 'Архитектура DocMesh', content: 'Устаревшая правка', authorName: 'Кузнецов И. П.', changeNote: 'Конфликтная запись' },
    });
    assert.ok(r.errors && r.errors[0].message.includes('VERSION_CONFLICT'));
  });

  it('T-06: Просмотр истории ревизий и откат документа к версии v1 (rollbackDocument)', async () => {
    const revs = await gql('query Revs($documentId: ID!) { revisions(documentId: $documentId) { version authorName } }', { documentId: docId });
    assert.equal(revs.data.revisions.length, 2);

    const rb = await gql('mutation Rb($documentId: ID!, $targetVersion: Int!, $authorName: String!) { rollbackDocument(documentId: $documentId, targetVersion: $targetVersion, authorName: $authorName) { id version content } }', {
      documentId: docId, targetVersion: 1, authorName: 'Прилепин Л. А.',
    });
    assert.equal(rb.errors, undefined);
    assert.equal(rb.data.rollbackDocument.version, 3);
    assert.equal(rb.data.rollbackDocument.content, 'Черновик версии 1');
  });

  it('T-07: Предоставление прав доступа соавтору (ACL mutation shareDocument)', async () => {
    const r = await gql('mutation Share($input: ShareDocInput!) { shareDocument(input: $input) { id permissions { email role } } }', {
      input: { documentId: docId, email: 'editor@docmesh.ru', role: 'EDITOR' },
    });
    assert.equal(r.errors, undefined);
    assert.ok(r.data.shareDocument.permissions.some((p: { email: string; role: string }) => p.email === 'editor@docmesh.ru' && p.role === 'EDITOR'));
  });

  it('T-08: Создание и закрытие треда комментария (comment-service)', async () => {
    const add = await gql('mutation Add($input: AddCommentInput!) { addComment(input: $input) { id state body } }', {
      input: { documentId: docId, authorName: 'Смирнова А. В.', body: 'Проверить раздел отката версий' },
    });
    assert.equal(add.errors, undefined);
    commentId = add.data.addComment.id;
    assert.equal(add.data.addComment.state, 'OPEN');

    const res = await gql('mutation Res($commentId: ID!) { resolveComment(commentId: $commentId) { id state } }', { commentId });
    assert.equal(res.errors, undefined);
    assert.equal(res.data.resolveComment.state, 'RESOLVED');
  });
});
