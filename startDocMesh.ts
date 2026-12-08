import { startIdentityService } from './services/identity-service/server.ts';
import { startDocumentService } from './services/document-service/server.ts';
import { startVersioningService } from './services/versioning-service/server.ts';
import { startCommentService } from './services/comment-service/server.ts';
import { startDocMeshGateway } from './gateway/gateway.ts';

async function main() {
  console.log('======================================================================');
  console.log(' DocMesh MVP — Collaborative Documents (TypeScript + GraphQL + MongoDB)');
  console.log('======================================================================');
  await startIdentityService(5001);
  await startDocumentService(5002);
  await startVersioningService(5003);
  await startCommentService(5004);
  await startDocMeshGateway({
    port: 5000,
    identityUrl: 'http://127.0.0.1:5001',
    documentUrl: 'http://127.0.0.1:5002',
    versioningUrl: 'http://127.0.0.1:5003',
    commentUrl: 'http://127.0.0.1:5004',
  });
  console.log('[cluster] All 5 DocMesh services UP -> Editor: http://127.0.0.1:5000 | GraphQL: /graphql');
}

main().catch((err) => { console.error(err); process.exit(1); });
