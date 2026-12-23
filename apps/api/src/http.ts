import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import type { NestExpressApplication } from '@nestjs/platform-express';
import type { NextFunction, Request, Response } from 'express';
import type { Config } from './config.js';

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

export function configureHttp(app: NestExpressApplication, config: Pick<Config, 'TRUST_PROXY' | 'COOKIE_SECURE'>): void {
  app.set('trust proxy', config.TRUST_PROXY);
  app.disable('x-powered-by');
  app.use((req: Request, res: Response, next: NextFunction) => {
    res.set(HEADERS);
    // Une fois venu en HTTPS, le navigateur n'accepte plus que HTTPS pendant un an.
    if (config.COOKIE_SECURE) res.set('strict-transport-security', 'max-age=31536000');
    // Les sessions sont privées : le navigateur n'en garde pas de copie sur le disque.
    if (req.path.startsWith('/v1/') || req.path === '/mcp') res.set('cache-control', 'no-store');
    next();
  });
  app.useBodyParser('json', { limit: '5mb' });
  app.useBodyParser('raw', { limit: '5mb', type: 'application/x-protobuf' });
  // L'interface compilée est servie par l'API : une seule adresse, donc pas de CORS à ouvrir.
  if (existsSync(WEB)) app.useStaticAssets(WEB);
}
