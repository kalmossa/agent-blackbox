import 'reflect-metadata';
import { parseArgs } from 'node:util';
import { AuditService } from '../audit/audit.service.js';
import { AuthService } from '../auth/auth.service.js';
import { MIN_PASSWORD_LENGTH } from '../auth/password.js';
import { loadConfig } from '../config.js';
import { PrismaService } from '../prisma.service.js';

const USAGE = `Usage : npm run user -- add <nom> [--reader]   crée un compte (--reader : lecture seule)
        npm run user -- passwd <nom>           change le mot de passe et déconnecte partout
        npm run user -- remove <nom>           supprime le compte
        npm run user -- reset-2fa <nom>        retire la double authentification
        npm run user -- list`;

/** Saisie masquée. Jamais en argument : il resterait dans l'historique du terminal. */
async function readPassword(label: string): Promise<string> {
  const { stdin, stdout } = process;
  if (!stdin.isTTY) {
    const chunks: Buffer[] = [];
    for await (const chunk of stdin) chunks.push(chunk as Buffer);
    return Buffer.concat(chunks).toString('utf8').replace(/\r?\n$/, '');
  }
  stdout.write(label);
  stdin.setRawMode(true).setEncoding('utf8').resume();
  let value = '';
  return new Promise((resolve, reject) => {
    const finish = (settle: () => void) => {
      stdin.off('data', onData).setRawMode(false).pause();
      stdout.write('\n');
      settle();
    };
    const onData = (data: string) => {
      for (const char of data) {
        if (char === '\r' || char === '\n') return finish(() => resolve(value));
        if (char === '\u0003') return finish(() => reject(new Error('Annulé.')));
        value = char === '\u007f' || char === '\b' ? value.slice(0, -1) : value + char;
      }
    };
    stdin.on('data', onData);
  });
}

async function newPassword(): Promise<string> {
  const password = await readPassword(`Mot de passe (${MIN_PASSWORD_LENGTH} caractères minimum, rien ne s'affiche) : `);
  if (password.length < MIN_PASSWORD_LENGTH) throw new Error(`Il faut au moins ${MIN_PASSWORD_LENGTH} caractères.`);
  if (process.stdin.isTTY && (await readPassword('Encore une fois : ')) !== password) {
    throw new Error('Les deux saisies sont différentes.');
  }
  return password;
}

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: { reader: { type: 'boolean', default: false }, tenant: { type: 'string', default: 'local' } },
});
const [command, name] = positionals;
const config = loadConfig();
const prisma = new PrismaService(config);
const auth = new AuthService(prisma, new AuditService(prisma), config);
try {
  if (command === 'add' && name) {
    await auth.createUser(values.tenant, name, await newPassword(), values.reader ? 'READER' : 'OPERATOR');
    console.log(`Compte « ${name} » créé.`);
  } else if (command === 'passwd' && name) {
    await auth.setPassword(name, await newPassword());
    console.log('Mot de passe changé.');
  } else if (command === 'reset-2fa' && name) {
    await auth.resetTotp(name);
    console.log('Double authentification retirée.');
  } else if (command === 'remove' && name) {
    await auth.removeUser(name);
    console.log(`Compte « ${name} » supprimé.`);
  } else if (command === 'list') {
    const users = await prisma.user.findMany({ orderBy: { name: 'asc' } });
    console.log(users.map((u) => `${u.name} (${u.role}${u.totpEnabled ? ', 2FA' : ''})`).join('\n') || 'Aucun compte.');
  } else {
    throw new Error(USAGE);
  }
} catch (error) {
  const { code } = error as { code?: string };
  const known: Record<string, string> = {
    P2002: 'Ce nom est déjà pris.',
    P2025: 'Ce compte n’existe pas.',
    P2003: 'Base pas encore préparée : lance npm run db:seed.',
  };
  console.error((code && known[code]) ?? (error instanceof Error ? error.message : error));
  process.exitCode = 1;
} finally {
  await prisma.$disconnect();
}
