import { loadEnv } from './config/env';
import { createApp } from './app';

loadEnv();

const PORT = Number(process.env.PORT || 3000);
const HOST = (process.env.HOST || '127.0.0.1').trim() || '127.0.0.1';
const { app } = createApp();

process.on('unhandledRejection', (reason) => {
  const errName = reason instanceof Error ? reason.name : 'UnhandledRejection';
  console.error(`[FinPilot] Unhandled promise rejection (${errName})`);
});

app.listen(PORT, HOST, () => {
  console.log(`[FinPilot] Financial Foundation server running at http://${HOST}:${PORT}`);
});
