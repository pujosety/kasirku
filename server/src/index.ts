import http from 'http';
import fs from 'fs';
import path from 'path';
import express from 'express';
import cors from 'cors';
import { AppStore } from './store';
import { createApiRouter } from './routes/api';

export interface ServerHandle {
  app: express.Express;
  server: http.Server;
  store: AppStore;
  port: number;
  close: () => Promise<void>;
}

export async function createAppServer(options?: {
  port?: number;
  dataDir?: string;
}): Promise<ServerHandle> {
  const requestedPort = options?.port ?? Number(process.env.PORT || 3000);
  const store = new AppStore(options?.dataDir);
  await store.init();

  const app = express();
  const server = http.createServer(app);

  app.use(cors());
  app.use(express.json({ limit: '5mb' }));

  app.use('/api', createApiRouter(store));

  const candidates = [
    path.resolve(__dirname, '../../../dist'),
    path.resolve(__dirname, '../../dist'),
    path.resolve(process.cwd(), 'dist'),
  ];
  const distDir = candidates.find((dir) => fs.existsSync(path.join(dir, 'index.html')));

  if (distDir) {
    app.use(express.static(distDir));
    app.get('*', (req, res, next) => {
      if (req.path.startsWith('/api')) {
        next();
        return;
      }
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.use(
    (
      err: Error,
      _req: express.Request,
      res: express.Response,
      _next: NextFunctionPlaceholder
    ) => {
      res.status(400).json({ error: err.message || 'Terjadi kesalahan pada server.' });
    }
  );

  return new Promise((resolve) => {
    server.listen(requestedPort, '0.0.0.0', () => {
      const addr = server.address();
      const actualPort =
        typeof addr === 'object' && addr ? addr.port : requestedPort;
      resolve({
        app,
        server,
        store,
        port: actualPort,
        close: () =>
          new Promise<void>((resClose, rejClose) => {
            server.close(async (err) => {
              await store.close();
              if (err) rejClose(err);
              else resClose();
            });
          }),
      });
    });
  });
}

type NextFunctionPlaceholder = express.NextFunction;

if (require.main === module) {
  createAppServer().then(({ port, store }) => {
    const status = store.getDbStatus();
    console.log(
      `KasirKu running on http://0.0.0.0:${port} (db: ${status.engine})`
    );
  });
}
