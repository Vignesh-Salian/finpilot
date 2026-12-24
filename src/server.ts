import { loadEnv } from './config/env';
import { createApp } from './app';

loadEnv();

const PORT = process.env.PORT || 3000;
const { app } = createApp();

app.listen(PORT, () => {
  console.log(`[FinPilot] Financial Foundation server running at http://localhost:${PORT}`);
});
