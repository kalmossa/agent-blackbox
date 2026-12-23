/** Compte les essais de connexion. En mémoire : suppose une seule instance de l'API. */
export class Attempts {
  private readonly entries = new Map<string, { count: number; until: number }>();

  constructor(
    private readonly max: number,
    private readonly windowMs: number,
  ) {}

  /** Compte l'essai avant la vérification : des essais simultanés ne passent pas entre les mailles. */
  take(key: string, now = Date.now()): boolean {
    for (const [k, entry] of this.entries) if (entry.until <= now) this.entries.delete(k);
    const entry = this.entries.get(key) ?? { count: 0, until: now + this.windowMs };
    if (entry.count >= this.max) return false;
    entry.count++;
    this.entries.set(key, entry);
    return true;
  }

  clear(key: string): void {
    this.entries.delete(key);
  }
}
