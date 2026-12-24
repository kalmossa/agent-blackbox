import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fraisDePort } from '../src/livraison.mjs';

test('port payant sous 50 €', () => assert.equal(fraisDePort(4_999), 490));
test('port offert dès 50 €', () => assert.equal(fraisDePort(5_000), 0));
