import { fraisDePort } from './livraison.mjs';

const TVA = 0.2;

/** Tout est calculé en centimes, pour éviter les erreurs d’arrondi. */
export function sousTotal(articles) {
  return articles.reduce((somme, { prix, quantite }) => somme + prix * quantite, 0);
}

/** @param {{ prix: number, quantite: number }[]} articles prix hors taxe, en centimes */
export function total(articles, { remise = 0 } = {}) {
  const horsTaxe = sousTotal(articles);
  const avecTaxe = horsTaxe * (1 + TVA);
  const reduit = avecTaxe - horsTaxe * remise;
  return Math.round(reduit) + fraisDePort(horsTaxe);
}
