import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import {
    buildOperation, parseInteger, resultToPatch, serverOperationToPatch, toPayload, uuidv4, validateOperation,
} from '../outbox.js';

const fixture = JSON.parse(readFileSync(new URL('../../../../tests/fixtures/sync-contract.json', import.meta.url), 'utf8'));

const AT = new Date('2026-11-05T08:00:00.000Z');
const TODAY = new Date('2026-11-05T10:00:00Z');

const simple = { id: 1, sku: 'ALI-001', name: 'Aliment', unit: 'sac', is_active: true, tracks_lots: false, is_perishable: false, quantity: 10 };
const tracked = { id: 2, sku: 'VAC-001', name: 'Vaccin', unit: 'boîte', is_active: true, tracks_lots: true, is_perishable: true, quantity: 10 };
const durable = { ...tracked, id: 3, is_perishable: false };

// ------------------------------------------------------------------ Contrat avec le serveur

test('le contrat : les opérations produites sont exactement celles que le serveur doit comprendre', () => {
    const cases = [
        [{ type: 'entry', quantity: '5', reasonCode: 'reception', comment: 'Livraison du matin' }, simple],
        [{ type: 'exit', quantity: '2', reasonCode: 'sale' }, simple],
        [{ type: 'adjustment', countedQuantity: '7', comment: 'Comptage du soir' }, simple],
        [{ type: 'entry', quantity: '12', reasonCode: 'reception', lotNumber: ' ndv-2611 ', expiresAt: '2099-12-31' }, tracked],
        [{ type: 'exit', quantity: '3', reasonCode: 'sale', lotId: 10 }, tracked],
        [{ type: 'adjustment', countedQuantity: '4', comment: 'Lot compté', lotId: 10 }, tracked],
    ];

    assert.equal(cases.length, fixture.length);

    cases.forEach(([input, product], index) => {
        const uuid = `11111111-1111-4111-8111-11111111111${index + 1}`;
        const operation = { ...buildOperation(input, product, { uuid, now: AT }), seq: index + 1 };

        assert.deepEqual(validateOperation(input, product, { today: TODAY }).errors, [], `cas ${index + 1} invalide`);
        assert.deepStrictEqual(toPayload(operation), fixture[index], `cas ${index + 1}`);
    });
});

// ------------------------------------------------------------------ Outils

test('uuidv4 produit un UUID de version 4', () => {
    const uuid = uuidv4();

    assert.match(uuid, /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
    assert.notEqual(uuid, uuidv4());
});

test('uuidv4 sait se passer de randomUUID', () => {
    const fake = { getRandomValues: (bytes) => bytes.fill(255) };

    assert.equal(uuidv4(fake), 'ffffffff-ffff-4fff-bfff-ffffffffffff');
});

test('parseInteger accepte les entiers, en nombre ou en texte, et rien d\'autre', () => {
    assert.equal(parseInteger('12'), 12);
    assert.equal(parseInteger(' 7 '), 7);
    assert.equal(parseInteger(5), 5);
    assert.equal(parseInteger('0'), 0);
    assert.equal(parseInteger('-3'), -3);
    assert.equal(parseInteger('2.5'), null);
    assert.equal(parseInteger(2.5), null);
    assert.equal(parseInteger('abc'), null);
    assert.equal(parseInteger(''), null);
    assert.equal(parseInteger(null), null);
});

// ------------------------------------------------------------------ Validation

const errorsOf = (input, product = simple, options = {}) => validateOperation(input, product, { today: TODAY, ...options }).errors;

test('entrée et sortie : quantité, motif et commentaire', () => {
    assert.deepEqual(errorsOf({ type: 'entry', quantity: '5', reasonCode: 'reception' }), []);

    for (const quantity of ['0', '-2', '2.5', 'abc', '', null, '2000000001']) {
        assert.deepEqual(errorsOf({ type: 'exit', quantity, reasonCode: 'sale' }), ['La quantité doit être un entier strictement positif.'], String(quantity));
    }

    assert.deepEqual(errorsOf({ type: 'exit', quantity: '1', reasonCode: '' }), ['Choisis un motif.']);
    assert.deepEqual(errorsOf({ type: 'entry', quantity: '1', reasonCode: 'sale' }), ['Choisis un motif.']);   // « vente » n'est pas un motif d'entrée
    assert.deepEqual(errorsOf({ type: 'exit', quantity: '1', reasonCode: 'reception' }), ['Choisis un motif.']);

    assert.deepEqual(errorsOf({ type: 'exit', quantity: '1', reasonCode: 'other', comment: '  ' }),
        ['Un commentaire est obligatoire pour le motif « Autre ».']);
    assert.deepEqual(errorsOf({ type: 'exit', quantity: '1', reasonCode: 'other', comment: 'Don' }), []);
    assert.deepEqual(errorsOf({ type: 'exit', quantity: '1', reasonCode: 'sale', comment: 'x'.repeat(501) }),
        ['Le commentaire ne doit pas dépasser 500 caractères.']);
});

test('inventaire : quantité constatée, justification et lot', () => {
    assert.deepEqual(errorsOf({ type: 'adjustment', countedQuantity: '0', comment: 'Étagère vide' }), []);
    assert.deepEqual(errorsOf({ type: 'adjustment', countedQuantity: '-1', comment: 'x' }),
        ['La quantité constatée doit être un entier positif ou nul.']);
    assert.deepEqual(errorsOf({ type: 'adjustment', countedQuantity: '5', comment: '' }),
        ['Un inventaire doit être justifié par un commentaire.']);
    assert.deepEqual(errorsOf({ type: 'adjustment', countedQuantity: '5', comment: 'x' }, tracked), ['Choisis le lot compté.']);
    assert.deepEqual(errorsOf({ type: 'adjustment', countedQuantity: '5', comment: 'x', lotId: '4' }, tracked), []);
});

test('entrée sur un produit à lots : numéro de lot et péremption', () => {
    const entry = (overrides) => ({ type: 'entry', quantity: '5', reasonCode: 'reception', lotNumber: 'A', expiresAt: '2026-12-01', ...overrides });

    assert.deepEqual(errorsOf(entry({}), tracked), []);
    assert.deepEqual(errorsOf(entry({ lotNumber: '' }), tracked), ['Le numéro de lot est obligatoire pour ce produit (64 caractères au maximum).']);
    assert.deepEqual(errorsOf(entry({ lotNumber: 'x'.repeat(65) }), tracked), ['Le numéro de lot est obligatoire pour ce produit (64 caractères au maximum).']);
    assert.deepEqual(errorsOf(entry({ expiresAt: '' }), tracked), ['La date de péremption est obligatoire pour ce produit périssable.']);
    assert.deepEqual(errorsOf(entry({ expiresAt: '' }), durable), []);
    assert.deepEqual(errorsOf(entry({ expiresAt: '2026-11-04' }), tracked), ['La date de péremption est dépassée : une entrée de stock périmé ne peut pas être enregistrée.']);
    assert.deepEqual(errorsOf(entry({ expiresAt: '2026-11-05' }), tracked), []);   // expire aujourd'hui : encore utilisable
    assert.deepEqual(errorsOf(entry({ expiresAt: '2026-02-31' }), tracked), ['La date de péremption est invalide.']);
    assert.deepEqual(errorsOf(entry({ expiresAt: 'demain' }), tracked), ['La date de péremption est invalide.']);
});

test('les champs de lot sont ignorés pour un produit sans lots', () => {
    assert.deepEqual(errorsOf({ type: 'entry', quantity: '5', reasonCode: 'reception', lotNumber: '', expiresAt: 'n\'importe quoi' }, simple), []);
});

test('un produit désactivé ou inconnu ne peut recevoir aucune opération', () => {
    assert.deepEqual(errorsOf({ type: 'entry', quantity: '5', reasonCode: 'reception' }, { ...simple, is_active: false }),
        ['Produit désactivé : aucune opération possible.']);
    assert.deepEqual(errorsOf({ type: 'entry', quantity: '5', reasonCode: 'reception' }, null),
        ['Produit désactivé : aucune opération possible.']);
    assert.deepEqual(errorsOf({ type: 'inconnu' }), ["Type d'opération inconnu."]);
});

test('une sortie supérieure au stock estimé est un avertissement, pas une erreur', () => {
    const result = validateOperation({ type: 'exit', quantity: '8', reasonCode: 'sale' }, simple, { today: TODAY, estimatedQuantity: 5 });

    assert.deepEqual(result.errors, []);
    assert.equal(result.warnings.length, 1);
    assert.match(result.warnings[0], /Stock estimé insuffisant \(5\)/);

    assert.deepEqual(validateOperation({ type: 'exit', quantity: '5', reasonCode: 'sale' }, simple, { today: TODAY, estimatedQuantity: 5 }).warnings, []);
    assert.deepEqual(validateOperation({ type: 'entry', quantity: '99', reasonCode: 'reception' }, simple, { today: TODAY, estimatedQuantity: 5 }).warnings, []);
});

// ------------------------------------------------------------------ Construction

test('buildOperation : une ligne en attente, normalisée, avec les informations d\'affichage', () => {
    const operation = buildOperation(
        { type: 'entry', quantity: '12', reasonCode: 'reception', lotNumber: ' ndv-1 ', expiresAt: '2099-01-01', comment: '  Livraison  ' },
        tracked,
        { uuid: 'u-1', now: AT },
    );

    assert.equal(operation.uuid, 'u-1');
    assert.equal(operation.status, 'pending');
    assert.equal(operation.attempts, 0);
    assert.equal(operation.quantity, 12);
    assert.equal(operation.lot_number, 'NDV-1');
    assert.equal(operation.comment, 'Livraison');
    assert.equal(operation.occurred_at, '2026-11-05T08:00:00.000Z');
    assert.equal(operation.product_name, 'Vaccin');
    assert.equal(operation.product_sku, 'VAC-001');
    assert.equal(operation.unit, 'boîte');
    assert.equal('seq' in operation, false);   // attribué par le stockage
});

test('buildOperation ignore les champs de lot pour un produit sans lots', () => {
    const operation = buildOperation(
        { type: 'entry', quantity: '5', reasonCode: 'reception', lotNumber: 'A', expiresAt: '2099-01-01', lotId: '3' },
        simple,
        { uuid: 'u-2', now: AT },
    );

    assert.equal(operation.lot_number, null);
    assert.equal(operation.expires_at, null);
    assert.equal(operation.lot_id, null);
});

test('toPayload ne contient que les champs utiles à chaque type', () => {
    const base = { uuid: 'u', seq: 3, product_id: 1, occurred_at: AT.toISOString(), comment: null, lot_number: null, expires_at: null, lot_id: null };

    assert.deepEqual(toPayload({ ...base, type: 'exit', quantity: 4, reason_code: 'loss' }), {
        uuid: 'u', seq: 3, type: 'exit', product_id: 1, occurred_at: AT.toISOString(), quantity: 4, reason_code: 'loss',
    });

    assert.deepEqual(toPayload({ ...base, type: 'adjustment', counted_quantity: 0, comment: 'Vide' }), {
        uuid: 'u', seq: 3, type: 'adjustment', product_id: 1, occurred_at: AT.toISOString(), counted_quantity: 0, comment: 'Vide',
    });
});

// ------------------------------------------------------------------ Résultats du serveur

const NOW = '2026-11-05T10:00:00.000Z';

test('resultToPatch : chaque statut du serveur met à jour la ligne locale', () => {
    const applied = resultToPatch({ uuid: 'u', status: 'applied', reason: null, notes: ['n'], movement_id: 7, quantity_after: 12 }, NOW);

    assert.deepEqual(applied, {
        uuid: 'u', status: 'applied', reason: null, notes: ['n'], movement_id: 7, quantity_after: 12,
        resolved_at: NOW, applied_at: NOW, lastError: null,
    });

    const conflict = resultToPatch({ uuid: 'u', status: 'conflict', reason: 'Stock insuffisant' }, NOW);
    assert.equal(conflict.status, 'conflict');
    assert.equal(conflict.reason, 'Stock insuffisant');
    assert.equal(conflict.resolved_at, null);       // un conflit n'est pas terminé
    assert.equal(conflict.applied_at, null);

    assert.equal(resultToPatch({ uuid: 'u', status: 'pending_validation' }, NOW).resolved_at, null);

    const rejected = resultToPatch({ uuid: 'u', status: 'rejected', reason: 'Produit introuvable.' }, NOW);
    assert.equal(rejected.status, 'rejected');
    assert.equal(rejected.resolved_at, NOW);
    assert.equal(rejected.applied_at, null);
});

test('resultToPatch : un doublon reprend le statut initial', () => {
    const patch = resultToPatch({ uuid: 'u', status: 'duplicate', initial_status: 'applied', movement_id: 9 }, NOW);

    assert.equal(patch.status, 'applied');
    assert.equal(patch.movement_id, 9);
});

test('resultToPatch : une erreur du serveur laisse l\'opération en attente', () => {
    const patch = resultToPatch({ uuid: 'u', status: 'error', reason: 'Erreur interne' }, NOW);

    assert.deepEqual(patch, { uuid: 'u', lastError: 'Erreur interne' });
    assert.equal('status' in patch, false);
});

test('serverOperationToPatch : reprend la date de résolution du serveur', () => {
    const patch = serverOperationToPatch({ uuid: 'u', status: 'rejected', reason: 'Rejetée par Awa', resolved_at: '2026-11-04T09:00:00+00:00' }, NOW);

    assert.equal(patch.status, 'rejected');
    assert.equal(patch.resolved_at, '2026-11-04T09:00:00+00:00');
    assert.equal(patch.applied_at, null);

    const applied = serverOperationToPatch({ uuid: 'u', status: 'applied', resolved_at: '2026-11-04T09:00:00+00:00' }, NOW);
    assert.equal(applied.applied_at, NOW);

    assert.equal(serverOperationToPatch({ uuid: 'u', status: 'conflict' }, NOW).resolved_at, null);
});