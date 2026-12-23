import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import type { NestExpressApplication } from '@nestjs/platform-express';
import type { NextFunction, Request, Response } from 'express';

const WEB = fileURLToPath(new URL('../../web/dist/', import.meta.url));

const HEADERS = {
  // Seuls nos propres scripts s'exécutent : le contenu d'une session vient d'un agent, donc de n'importe où.
  'content-security-policy': [
    "default-src 'self'",
    "style-src 'self' 'unsafe-inline'",
    "font-src 'self' data:",
    "img-src 'self' data:",
    "object-src 'none'",
    "base-uri 'none'",
    "form-action 'self'",
    "frame-ancestors 'none'",
  ].join('; '),
  'x-content-type-options': 'nosniff',
  'x-frame-options': 'DENY',
  'referrer-policy': 'no-referrer',
  'cross-origin-resource-policy': 'same-origin',
  'cross-origin-opener-policy': 'same-origin',
};

export function configureHttp(app: NestExpressApplication): void {
  app.disable('x-powered-by');
  app.use((req: Request, res: Response, next: NextFunction) => {
    res.set(HEADERS);
    // Les sessions sont privées : le navigateur n'en garde pas de copie sur le disque.
    if (req.path.startsWith('/v1/')) res.set('cache-control', 'no-store');
    next();
  });
  app.useBodyParser('json', { limit: '5mb' });
  // L'interface compilée est servie par l'API : une seule adresse, donc pas de CORS à ouvrir.
  if (existsSync(WEB)) app.useStaticAssets(WEB);
}
