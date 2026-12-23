// Écrit un Secret Kubernetes aux valeurs aléatoires :  npm run -s k8s:secret | kubectl create -f -
// « create » et non « apply » : relancé par erreur, il échoue au lieu de changer le mot de passe de la base.
import { randomBytes } from 'node:crypto';

const random = () => randomBytes(24).toString('hex');
const password = random();
console.log(
  JSON.stringify({
    apiVersion: 'v1',
    kind: 'Secret',
    metadata: { name: 'blackbox', namespace: 'blackbox' },
    stringData: {
      POSTGRES_PASSWORD: password,
      DATABASE_URL: `postgresql://blackbox:${password}@postgres:5432/blackbox`,
      BLACKBOX_API_KEY: process.env.BLACKBOX_API_KEY ?? `bb_${random()}`,
      TOTP_KEY: random(),
    },
  }),
);
