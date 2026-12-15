import { Prisma } from '@prisma/client';

function isTransientDeadlockError(error: unknown): boolean {
  if (error instanceof Prisma.PrismaClientKnownRequestError) {
    if (error.code === 'P2034') {
      return true;
    }
  }

  if (error instanceof Error) {
    const msg = error.message.toLowerCase();
    return (
      msg.includes('deadlock found') ||
      msg.includes('lock wait timeout') ||
      msg.includes('try restarting transaction')
    );
  }

  return false;
}

export async function runWithDeadlockRetry<T>(
  operation: () => Promise<T>,
  maxAttempts: number = 3
): Promise<T> {
  let attempt = 0;

  while (true) {
    attempt += 1;
    try {
      return await operation();
    } catch (error) {
      if (attempt >= maxAttempts || !isTransientDeadlockError(error)) {
        throw error;
      }
    }
  }
}
