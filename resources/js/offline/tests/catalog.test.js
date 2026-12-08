import assert from 'node:assert/strict';
import { test } from 'node:test';
import { computeAlerts, daysUntil, expiryLabel, normalize, searchProducts, stockLevel } from '../catalog.js';

const product = (overrides = {}) => ({
    id: 1, sku: 'ALI-001', barcode: null, name: 'Aliment', category_id: 1, supplier_id: null, unit: 'sac',
    quantity: 20, minimum_stock: 10, tracks_lots: false, is_perishable: false, target_cover_days: 30,
    is_active: true, deleted: false, ...overrides,
});

const lot = (overrides = {}) => ({
    id: 1, product_id: 1, lot_number: 'A', expires_at: '2026-11-20', quantity_remaining: 5, ...overrides,
});

const TODAY = new Date('2026-11-05T10:00:00Z');

test('normalize retire accents, majuscules et espaces', () => {
    assert.equal(normalize('  Vétérinaire '), 'veterinaire');
    assert.equal(normalize('ÉTÉ'), 'ete');
    assert.equal(normalize(null), '');
    assert.equal(normalize(undefined), '');
});

test('stockLevel suit les règles du serveur', () => {
    assert.equal(stockLevel(product({ quantity: 0, minimum_stock: 0 })), 'out');
    assert.equal(stockLevel(product({ quantity: 0, minimum_stock: 10 })), 'out');
    assert.equal(stockLevel(product({ quantity: 5, minimum_stock: 10 })), 'low');
    assert.equal(stockLevel(product({ quantity: 10, minimum_stock: 10 })), 'low');
    assert.equal(stockLevel(product({ quantity: 11, minimum_stock: 10 })), 'normal');
    assert.equal(stockLevel(product({ quantity: 5, minimum_stock: 0 })), 'normal');
});

test('searchProducts : sans requête, ordre alphabétique et limite', () => {
    const products = [
        product({ id: 1, name: 'Zèbre' }),
        product({ id: 2, name: 'abreuvoir' }),
        product({ id: 3, name: 'Mangeoire' }),
    ];

    assert.deepEqual(searchProducts(products, '').map((p) => p.name), ['abreuvoir', 'Mangeoire', 'Zèbre']);
    assert.equal(searchProducts(products, '', 2).length, 2);
});

test('searchProducts : insensible aux accents et à la casse, par nom, référence ou code-barres', () => {
    const products = [
        product({ id: 1, name: 'Vaccin Newcastle', sku: 'VAC-001', barcode: '6001234567890' }),
        product({ id: 2, name: 'Aliment ponte', sku: 'ALI-010' }),
    ];

    assert.deepEqual(searchProducts(products, 'VACCIN').map((p) => p.id), [1]);
    assert.deepEqual(searchProducts(products, 'ali-0').map((p) => p.id), [2]);
    assert.deepEqual(searchProducts(products, '12345').map((p) => p.id), [1]);
    assert.deepEqual(searchProducts([product({ name: 'Vétérinaire' })], 'veterinaire').length, 1);
    assert.deepEqual(searchProducts(products, 'introuvable'), []);
});

test('searchProducts : un code-barres exact passe avant les autres résultats, les produits supprimés sont ignorés', () => {
    const products = [
        product({ id: 1, name: 'Aaa', sku: 'X-1', barcode: '123456' }),
        product({ id: 2, name: 'Bbb', sku: 'X-2', barcode: '123' }),
        product({ id: 3, name: 'Ccc', sku: '123', barcode: null }),
        product({ id: 4, name: 'Ddd', sku: 'X-4', barcode: '123', deleted: true }),
    ];

    assert.deepEqual(searchProducts(products, '123').map((p) => p.id), [2, 3, 1]);
});

test('daysUntil compte en jours calendaires UTC, sans tenir compte de l\'heure', () => {
    assert.equal(daysUntil('2026-11-05', TODAY), 0);
    assert.equal(daysUntil('2026-11-06', TODAY), 1);
    assert.equal(daysUntil('2026-11-04', TODAY), -1);
    assert.equal(daysUntil('2026-12-05', TODAY), 30);
    assert.equal(daysUntil('2027-01-01', TODAY), 57);
    assert.equal(daysUntil('2026-11-05', new Date('2026-11-05T23:59:00Z')), 0);
    assert.equal(daysUntil('2026-11-05', new Date('2026-11-05T00:00:00Z')), 0);
});

test('expiryLabel est lisible', () => {
    assert.equal(expiryLabel(-3), 'Expiré depuis 3 j');
    assert.equal(expiryLabel(0), "Expire aujourd'hui");
    assert.equal(expiryLabel(5), 'Expire dans 5 j');
});

test('computeAlerts : ruptures et stocks faibles des produits actifs, triés', () => {
    const products = [
        product({ id: 1, name: 'B rupture', quantity: 0 }),
        product({ id: 2, name: 'A rupture', quantity: 0 }),
        product({ id: 3, name: 'Faible 8', quantity: 8, minimum_stock: 10 }),
        product({ id: 4, name: 'Faible 2', quantity: 2, minimum_stock: 10 }),
        product({ id: 5, name: 'Normal', quantity: 50 }),
        product({ id: 6, name: 'Inactif', quantity: 0, is_active: false }),
        product({ id: 7, name: 'Supprimé', quantity: 0, deleted: true }),
    ];

    const alerts = computeAlerts(products, [], { today: TODAY });

    assert.deepEqual(alerts.out.map((p) => p.name), ['A rupture', 'B rupture']);
    assert.deepEqual(alerts.low.map((p) => p.name), ['Faible 2', 'Faible 8']);
});

test('computeAlerts : lots expirés et lots proches de la péremption', () => {
    const products = [product({ id: 1 }), product({ id: 2, is_active: false })];
    const lots = [
        lot({ id: 1, expires_at: '2026-11-02' }),                      // expiré depuis 3 j
        lot({ id: 2, expires_at: '2026-11-05' }),                      // aujourd'hui
        lot({ id: 3, expires_at: '2026-11-20' }),                      // dans 15 j : inclus
        lot({ id: 4, expires_at: '2026-11-21' }),                      // dans 16 j : exclu
        lot({ id: 5, expires_at: null }),                              // sans date
        lot({ id: 6, expires_at: '2026-11-06', quantity_remaining: 0 }), // vide
        lot({ id: 7, expires_at: '2026-11-06', product_id: 2 }),       // produit inactif
    ];

    const alerts = computeAlerts(products, lots, { today: TODAY });

    assert.deepEqual(alerts.expired.map((l) => l.id), [1]);
    assert.deepEqual(alerts.expired.map((l) => l.days_left), [-3]);
    assert.deepEqual(alerts.expiring.map((l) => l.id), [2, 3]);
    assert.equal(alerts.expiring[0].product.id, 1);
});

test('computeAlerts : la durée d\'avertissement est configurable', () => {
    const lots = [lot({ id: 1, expires_at: '2026-11-08' }), lot({ id: 2, expires_at: '2026-11-20' })];

    assert.deepEqual(computeAlerts([product()], lots, { today: TODAY, warningDays: 5 }).expiring.map((l) => l.id), [1]);
    assert.deepEqual(computeAlerts([product()], lots, { today: TODAY, warningDays: 30 }).expiring.map((l) => l.id), [1, 2]);
});