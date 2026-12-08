# DocMesh — Прототип веб-приложения для совместного редактирования и управления документами (MVP)

Курсовая работа по дисциплине **«Архитектура клиент-серверных приложений»**  
Студент: **Прилепин Лев Александрович**, группа **ИКБО-15-24**, РТУ МИРЭА (ИИТ, кафедра ИиППО).  
Руководитель: **ст. преподаватель Ермаков Сергей Романович**.

## Архитектура (4 MVC-микросервиса + GraphQL API Gateway + MongoDB 7)
- `docmesh-gateway` (`:5000`) — GraphQL API Gateway, схема `schema/docmesh.graphql`, редактор и GraphQL Inspector (`/graphql`).
- `identity-service` (`:5001`) — учётные записи, PBKDF2-SHA256, JWT (HS256), `identity_db`.
- `document-service` (`:5002`) — дерево документов, ACL (`OWNER`/`EDITOR`/`VIEWER`), оптимистическая блокировка CAS (`VERSION_CONFLICT`), `document_db`.
- `versioning-service` (`:5003`) — неизменяемые снимки версий и откат (`rollbackDocument`), `version_db`.
- `comment-service` (`:5004`) — треды комментариев (`OPEN`/`RESOLVED`), `comment_db`.

## Запуск локально (Node.js 22+)
```bash
node --no-warnings --experimental-strip-types startDocMesh.ts
```
Веб-редактор: `http://127.0.0.1:5000` | GraphQL Inspector: `http://127.0.0.1:5000/graphql`.

## Автотесты
```bash
node --no-warnings --experimental-strip-types --test tests/docmesh.test.ts
```
