import express, { Express, Request, Response } from 'express';
import cors from 'cors';
import helmet from 'helmet';
import { corsOptions } from './config/cors';
import { parseTrustProxyHops } from './config/env';
import { errorHandler, notFoundHandler } from './middleware/errorHandler';
import { createRateLimiters } from './middleware/rateLimiter';
import { createAnalyticsRouter } from './modules/analytics/analytics.routes';
import { createApprovalsRouter } from './modules/approvals/approvals.routes';
import { createAttendanceRouter } from './modules/attendance/attendance.routes';
import { createAuditRouter } from './modules/audit/audit.routes';
import { createAuthRouter } from './modules/auth/auth.routes';
import { createCalendarRouter } from './modules/calendar/calendar.routes';
import { createDepartmentsRouter } from './modules/departments/departments.routes';
import { createIssuesRouter } from './modules/issues/issues.routes';
import { createNotificationsRouter } from './modules/notifications/notifications.routes';
import { createProjectsRouter } from './modules/projects/projects.routes';
import { createSettingsRouter } from './modules/settings/settings.routes';
import { createTasksRouter } from './modules/tasks/tasks.routes';
import { createUsersRouter } from './modules/users/users.routes';
import { createWorkflowsRouter } from './modules/workflows/workflows.routes';

export function createApp(): Express {
  const app = express();
  const limiters = createRateLimiters();
  const trustProxyHops = parseTrustProxyHops();

  app.set('trust proxy', trustProxyHops > 0 ? trustProxyHops : false);
  app.use(helmet());
  app.use(cors(corsOptions));
  app.use(express.json({ limit: '1mb' }));

  app.get('/health', (_req: Request, res: Response) => {
    res.status(200).json({
      status: 'ok',
      service: 'workforce-mobile-api',
      timestamp: new Date().toISOString(),
    });
  });

  app.use('/api/v1', limiters.api);
  app.use('/api/v1/auth', createAuthRouter(limiters));
  app.use('/api/v1/users', createUsersRouter());
  app.use('/api/v1/departments', createDepartmentsRouter());
  app.use('/api/v1/projects', createProjectsRouter());
  app.use('/api/v1/workflows', createWorkflowsRouter());
  app.use('/api/v1/tasks', createTasksRouter());
  app.use('/api/v1/issues', createIssuesRouter());
  app.use('/api/v1/approvals', createApprovalsRouter());
  app.use('/api/v1/attendance', createAttendanceRouter());
  app.use('/api/v1/notifications', createNotificationsRouter());
  app.use('/api/v1/analytics', createAnalyticsRouter());
  app.use('/api/v1/calendar', createCalendarRouter());
  app.use('/api/v1/audit', createAuditRouter());
  app.use('/api/v1/settings', createSettingsRouter());

  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
}

export const app = createApp();
