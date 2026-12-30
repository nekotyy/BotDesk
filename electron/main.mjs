import { app } from 'electron';

if (!app.requestSingleInstanceLock()) app.quit();
else app.whenReady().then(async () => {
  const { start } = await import('./backend.mjs');
  await start();
});
