const OFFERT_DES = 5_000;
const TARIF = 490;

/** Frais de port en centimes. Offerts à partir de 50 € hors taxe. */
export function fraisDePort(horsTaxe) {
  if (horsTaxe === 0) return 0;
  return horsTaxe >= OFFERT_DES ? 0 : TARIF;
}
