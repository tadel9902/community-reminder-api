import { buildApp } from './app.ts';

const app = await buildApp({ dataDir: '.demo-data', sampleProfiles: true });
try {
  const address = await app.listen({ host: '127.0.0.1', port: 3000 });
  console.log(`Reminder API running at ${address}`);
} catch (error) {
  await app.close();
  throw error;
}

for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.once(signal, () => {
    app.close().catch((error: unknown) => {
      console.error(error);
      process.exitCode = 1;
    });
  });
}
