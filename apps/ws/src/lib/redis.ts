import { createClient } from 'redis';

const redisUrl = process.env.REDIS_URL || 'redis://localhost:6379';

export const publisher = createClient({ url: redisUrl });
export const subscriber = publisher.duplicate();

publisher.on('error', (err) =>
  console.error('Publisher Redis Error:', err)
);

subscriber.on('error', (err) =>
  console.error('Subscriber Redis Error:', err)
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
