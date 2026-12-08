import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createMemoryStore } from './memory-store.js';
import { planChanges, syncCatalog, SyncError } from '../sync.js';

const product = (id, overrides = {}) => ({
    id, sku: `SKU-${id}`, name: `Produit ${id}`, quantity: 10, minimum_stock: 5, is_active: true, deleted: false, ...overrides,
});

const fakeApi = (...responses) => {
    const calls = [];

    return {
        calls,
        fetchChanges: async (since) => {
            calls.push(since);
            const next = responses.shift();

            if (next instanceof Error) {
                throw next;
            }

            return next;
        },
    };
};

test('planChanges : une première synchronisation repart de zéro', () => {
    assert.equal(planChanges({ full: true }).clearFirst, true);
    assert.equal(planChanges({ full: false }).clearFirst, false);
    assert.equal(planChanges({}).clearFirst, false);
});

test('planChanges : sépare produits à ajouter et à retirer, et lots ouverts et vidés', () => {
    const plan = planChanges({
        products: [product(1), product(2, { deleted: true })],
        categories: [{ id: 1 }],
        suppliers: [{ id: 2 }],
        lots: [
            { id: 10, product_id: 1, quantity_remaining: 4 },
            { id: 11, product_id: 1, quantity_remaining: 0 },
        ],
        operations: [{ uuid: 'u1', status: 'conflict' }],
        settings: { dormancy_days: 90 },
    });

    assert.deepEqual(plan.upserts.products.map((p) => p.id), [1]);
    assert.deepEqual(plan.deletes.products, [2]);
    assert.deepEqual(plan.deletes.lotsOfProducts, [2]);
    assert.deepEqual(plan.upserts.lots.map((l) => l.id), [10]);
    assert.deepEqual(plan.deletes.lots, [11]);
    assert.deepEqual(plan.upserts.categories, [{ id: 1 }]);
    assert.deepEqual(plan.upserts.suppliers, [{ id: 2 }]);
    assert.deepEqual(plan.operations, [{ uuid: 'u1', status: 'conflict' }]);
    assert.deepEqual(plan.settings, { dormancy_days: 90 });
});

test('planChanges : tolère une réponse presque vide', () => {
    const plan = planChanges({});

    assert.deepEqual(plan.upserts.products, []);
    assert.deepEqual(plan.deletes.products, []);
    assert.deepEqual(plan.operations, []);
    assert.equal(plan.settings, null);
});

test('syncCatalog : première synchronisation sans curseur, puis avec le curseur reçu', async () => {
    const store = createMemoryStore();
    const api = fakeApi(
        { full: true, cursor: 'C1', products: [product(1), product(2)], categories: [], suppliers: [], lots: [], operations: [] },
        { full: false, cursor: 'C2', products: [], categories: [], suppliers: [], lots: [], operations: [] },
    );
    const now = () => new Date('2026-11-05T10:00:00Z');

    const first = await syncCatalog({ api, store, now });
    const second = await syncCatalog({ api, store, now });

    assert.deepEqual(api.calls, [null, 'C1']);
    assert.equal(first.full, true);
    assert.equal(first.updated, 2);
    assert.equal(second.full, false);
    assert.equal(await store.getMeta('cursor'), 'C2');
    assert.equal(await store.getMeta('lastSyncAt'), '2026-11-05T10:00:00.000Z');
});

test('syncCatalog : les changements suivants mettent à jour, ajoutent et retirent', async () => {
    const store = createMemoryStore();
    const api = fakeApi(
        {
            full: true, cursor: 'C1',
            products: [product(1), product(2), product(3)],
            lots: [{ id: 10, product_id: 2, quantity_remaining: 5 }, { id: 11, product_id: 1, quantity_remaining: 3 }],
        },
        {
            full: false, cursor: 'C2',
            products: [product(1, { quantity: 99 }), product(2, { deleted: true }), product(4)],
            lots: [{ id: 11, product_id: 1, quantity_remaining: 0 }],
        },
    );

    await syncCatalog({ api, store });
    await syncCatalog({ api, store });

    const products = await store.all('products');

    assert.deepEqual(products.map((p) => p.id).sort(), [1, 3, 4]);
    assert.equal(products.find((p) => p.id === 1).quantity, 99);
    assert.deepEqual(await store.all('lots'), []);   // lot du produit supprimé, et lot vidé : retirés
});

test('syncCatalog : une nouvelle synchronisation complète efface ce qui a disparu du serveur', async () => {
    const store = createMemoryStore();
    const api = fakeApi(
        { full: true, cursor: 'C1', products: [product(1), product(2)] },
        { full: true, cursor: 'C2', products: [product(2)] },
    );

    await syncCatalog({ api, store });
    await syncCatalog({ api, store });

    assert.deepEqual((await store.all('products')).map((p) => p.id), [2]);
});

test('syncCatalog : en cas d\'échec, le curseur et les données ne bougent pas', async () => {
    const store = createMemoryStore();
    const api = fakeApi(
        { full: true, cursor: 'C1', products: [product(1)] },
        new SyncError('offline', 'Réseau indisponible.'),
    );

    await syncCatalog({ api, store });

    await assert.rejects(() => syncCatalog({ api, store }), (error) => error instanceof SyncError && error.code === 'offline');

    assert.equal(await store.getMeta('cursor'), 'C1');
    assert.equal((await store.all('products')).length, 1);
});

test('syncCatalog : les opérations du serveur sont conservées, les ouvertes sont comptées', async () => {
    const store = createMemoryStore();
    const api = fakeApi(
        {
            full: true, cursor: 'C1', products: [],
            operations: [{ uuid: 'a', status: 'conflict' }, { uuid: 'b', status: 'pending_validation' }],
        },
        { full: false, cursor: 'C2', products: [], operations: [{ uuid: 'a', status: 'applied' }] },
    );

    await syncCatalog({ api, store });
    assert.equal((await store.openServerOperations()).length, 2);

    await syncCatalog({ api, store });
    assert.deepEqual((await store.openServerOperations()).map((o) => o.uuid), ['b']);
});

test('syncCatalog : les réglages du serveur sont conservés', async () => {
    const store = createMemoryStore();
    const api = fakeApi({ full: true, cursor: 'C1', products: [], settings: { expiry_warning_days: 15 } });

    await syncCatalog({ api, store });

    assert.deepEqual(await store.getMeta('settings'), { expiry_warning_days: 15 });
});