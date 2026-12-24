import assert from 'node:assert/strict';
import { test } from 'node:test';
import { sousTotal, total } from '../src/panier.mjs';

const panier = [{ prix: 2_500, quantite: 2 }, { prix: 1_000, quantite: 1 }];

test('additionne les articles', () => assert.equal(sousTotal(panier), 6_000));
test('ajoute la TVA', () => assert.equal(total(panier), 7_200));
test('la remise s’applique avant la TVA', () => assert.equal(total(panier, { remise: 0.1 }), 6_480));
test('un panier vide ne coûte rien', () => assert.equal(total([]), 0));
