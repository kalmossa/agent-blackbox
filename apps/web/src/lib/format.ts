const clock = new Intl.DateTimeFormat('fr-FR', { timeStyle: 'medium' });
const day = new Intl.DateTimeFormat('fr-FR', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
const compact = new Intl.NumberFormat('fr-FR', { notation: 'compact', maximumFractionDigits: 1 });
const plain = new Intl.NumberFormat('fr-FR');

export const time = (iso: string) => clock.format(new Date(iso));
export const date = (iso: string) => day.format(new Date(iso));
export const short = (n: number) => compact.format(n);
export const count = (n: number, one: string, many = `${one}s`) => `${plain.format(n)} ${n > 1 ? many : one}`;
/** Où travaille l'agent : son dossier, ou son nom s'il n'en a pas (un agent qui ne touche pas à des fichiers). */
export const place = (session?: { cwd: string | null; agent: string }) =>
  session?.cwd?.split(/[\\/]/).filter(Boolean).at(-1) ?? session?.agent ?? 'une session';

export function duration(ms: number): string {
  if (ms < 1000) return `${ms} ms`;
  if (ms < 60_000) return `${(ms / 1000).toFixed(1).replace('.', ',')} s`;
  const minutes = Math.round(ms / 60_000);
  if (minutes < 60) return `${minutes} min`;
  return `${Math.floor(minutes / 60)} h ${String(minutes % 60).padStart(2, '0')}`;
}
