import { createApp } from './app';

const PORT = process.env.PORT || 3000;
const { app } = createApp();

app.listen(PORT, () => {
  console.log(`[FinPilot] Financial Foundation server running at http://localhost:${PORT}`);
});
