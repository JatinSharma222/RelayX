import { createClient } from 'redis';
import { logger } from '../observability';

const redisUrl = process.env.REDIS_URL || 'redis://localhost:6379';

export const publisher = createClient({ url: redisUrl });
export const subscriber = publisher.duplicate();

publisher.on('error', (err) =>
  logger.error({ err, client: 'publisher' }, 'Redis error')
);

subscriber.on('error', (err) =>
  logger.error({ err, client: 'subscriber' }, 'Redis error')
);

export async function connectRedis(): Promise<void> {
  try {
    await Promise.all([
      publisher.connect(),
      subscriber.connect(),
    ]);
  } catch (error) {
    await Promise.allSettled([
      publisher.isOpen ? publisher.close() : Promise.resolve(),
      subscriber.isOpen ? subscriber.close() : Promise.resolve(),
    ]);

    throw error;
  }
}

export async function disconnectRedis(): Promise<void> {
  await Promise.all([
    publisher.isOpen ? publisher.close() : Promise.resolve(),
    subscriber.isOpen ? subscriber.close() : Promise.resolve(),
  ]);
}
