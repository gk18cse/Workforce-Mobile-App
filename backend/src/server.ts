import 'dotenv/config';
import { getEnv } from './config/env';
import { app } from './app';

const env = getEnv();

const server = app.listen(env.PORT, () => {
  console.log(`Workforce Mobile API listening on port ${env.PORT}`);
});

function shutdown(signal: string): void {
  console.log(`Received ${signal}. Shutting down gracefully...`);
  server.close(() => {
    process.exit(0);
  });
}

process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));
