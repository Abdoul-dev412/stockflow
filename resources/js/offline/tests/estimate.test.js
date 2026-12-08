import assert from 'node:assert/strict';
import { test } from 'node:test';
import { estimatedQuantity, operationDelta, unreflectedOperations, withEstimates } from '../estimate.js';

const product = (id, quantity) => ({ id, name: `P${id}`, quantity, minimum_stock: 5, is_active: true });
const operation = (overrides) => ({ product_id: 1, type: 'exit', quantity: 3, status: 'pending', applied_at: null, ...overrides });

test('operationDelta : entrée en plus, sortie en moins, inventaire neutre', () => {
    assert.equal(operationDelta(operation({ type: 'entry', quantity: 5 })), 5);
    assert.equal(operationDelta(operation({ type: 'exit', quantity: 5 })), -5);
    assert.equal(operationDelta(operation({ type: 'adjustment', quantity: null, counted_quantity: 99 })), 0);
});

test('seules les opérations pas encore reflétées dans le catalogue comptent', () => {
    const operations = [
        operation({ status: 'pending' }),
        operation({ status: 'conflict' }),
        operation({ status: 'pending_validation', type: 'adjustment' }),
        operation({ status: 'rejected' }),
        operation({ status: 'applied', applied_at: '2026-11-05T10:00:00.000Z' }),   // appliquée après la dernière synchro
        operation({ status: 'applied', applied_at: '2026-11-05T08:00:00.000Z' }),   // déjà dans le catalogue
        operation({ status: 'applied', applied_at: null }),
    ];

    const kept = unreflectedOperations(operations, '2026-11-05T09:00:00.000Z');

    assert.deepEqual(kept.map((o) => o.status), ['pending', 'applied']);
    assert.equal(kept[1].applied_at, '2026-11-05T10:00:00.000Z');
});

test('sans synchronisation connue, une opération appliquée compte', () => {
    assert.equal(unreflectedOperations([operation({ status: 'applied', applied_at: '2026-11-05T10:00:00.000Z' })], null).length, 1);
});

test('estimatedQuantity ajoute les entrées et retire les sorties du produit concerné', () => {
    const operations = [
        operation({ type: 'entry', quantity: 10 }),
        operation({ type: 'exit', quantity: 4 }),
        operation({ type: 'exit', quantity: 100, product_id: 2 }),
    ];

    assert.equal(estimatedQuantity(product(1, 20), operations), 26);
    assert.equal(estimatedQuantity(product(2, 120), operations), 20);
    assert.equal(estimatedQuantity(product(3, 7), operations), 7);
});

test('withEstimates : un produit sans opération est renvoyé tel quel, les autres sont marqués estimés', () => {
    const products = [product(1, 20), product(2, 10)];
    const result = withEstimates(products, [operation({ type: 'exit', quantity: 4 })]);

    assert.equal(result[1], products[1]);                  // même objet : inchangé
    assert.equal(result[0].quantity, 16);
    assert.equal(result[0].server_quantity, 20);
    assert.equal(result[0].estimated, true);
    assert.equal(result[0].estimate_risk, false);
    assert.equal(products[0].quantity, 20);                // l'original n'est pas modifié
});

test('withEstimates : sans opération, la liste est renvoyée telle quelle', () => {
    const products = [product(1, 20)];

    assert.equal(withEstimates(products, []), products);
    assert.equal(withEstimates(products, [operation({ status: 'rejected' })]), products);
});

test('withEstimates : une sortie supérieure au stock donne zéro et signale le risque de conflit', () => {
    const [result] = withEstimates([product(1, 5)], [operation({ type: 'exit', quantity: 8 })]);

    assert.equal(result.quantity, 0);
    assert.equal(result.server_quantity, 5);
    assert.equal(result.estimate_risk, true);
});

test('withEstimates : un inventaire en attente ne change pas le stock estimé', () => {
    const products = [product(1, 20)];
    const operations = [operation({ type: 'adjustment', status: 'pending', quantity: null, counted_quantity: 3 })];

    assert.equal(withEstimates(products, operations)[0].quantity, 20);
});