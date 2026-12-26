import { AuditEntry, AuditVerification } from '@siaga/shared';
import { z } from 'zod';
import { verifyAudit } from '../lib/audit.ts';
import { allow } from '../lib/auth.ts';
import { rows } from '../lib/db.ts';
import type { App, Context } from './types.ts';

export function auditRoutes(app: App, { pool }: Context) {
  const preHandler = allow(pool, 'ADMIN', 'KOORDINATOR');

  app.get(
    '/audit',
    {
      schema: {
        tags: ['Audit'],
        querystring: z.object({ before: z.coerce.number().int().positive().optional() }),
        response: { 200: z.array(AuditEntry) },
      },
      preHandler,
    },
    (request) =>
      rows<AuditEntry>(
        pool,
        `SELECT a.id, u.name AS "actorName", a.action, a.entity, a.entity_id AS "entityId",
                a.detail, a.created_at AS "createdAt", a.hash
         FROM audit_log a JOIN users u ON u.id = a.actor_id
         WHERE $1::int IS NULL OR a.id < $1 ORDER BY a.id DESC LIMIT 100`,
        [request.query.before ?? null],
      ),
  );

  app.get(
    '/audit/verify',
    { schema: { tags: ['Audit'], response: { 200: AuditVerification } }, preHandler },
    () => verifyAudit(pool),
  );
}
