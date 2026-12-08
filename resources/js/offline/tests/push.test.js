import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createMemoryStore } from './memory-store.js';
import { buildOperation } from '../outbox.js';
import { pushOperations, syncAll, SyncError } from '../sync.js';

const AT = new Date('2026-11-05T10:00:00.000Z');
const product = { id: 1, sku: 'ALI-001', name: 'Aliment', unit: 'sac', is_active: true, tracks_lots: false, is_perishable: false };

async function queue(store, count) {
    const rows = [];

    for (let i = 1; i <= count; i += 1) {
        rows.push(await store.addOperation(
            buildOperation({ type: 'exit', quantity: String(i), reasonCode: 'sale' }, product, { uuid: `op-${i}`, now: AT }),
        ));
    }

    return rows;
}

/** Fausse API : chaque réponse est un objet (ou une erreur levée), consommée dans l'ordre. */
const fakeApi = ({ sends = [], changes = [] } = {}) => {
    const log = [];

    return {
        log,
        sendOperations: async (operations) => {
            log.push({ call: 'send', uuids: operations.map((o) => o.uuid), seqs: operations.map((o) => o.seq) });
            const next = sends.shift();

            if (next instanceof Error) {
                throw next;
            }

            return typeof next === 'function' ? next(operations) : next;
        },
        fetchChanges: async (since) => {
            log.push({ call: 'changes', since });
            const next = changes.shift();

            if (next instanceof Error) {
                throw next;
            }

            return next ?? { full: false, cursor: 'C', products: [] };
        },
    };
};

const ok = (status = 'applied', extra = {}) => (operations) => ({
    results: operations.map((o) => ({ uuid: o.uuid, status, reason: null, notes: [], movement_id: 1, quantity_after: 1, ...extra })),
    blocked: null,
});

const now = () => AT;

test('les numéros de séquence sont attribués dans l\'ordre de saisie', async () => {
    const store = createMemoryStore();
    const rows = await queue(store, 3);

    assert.deepEqual(rows.map((row) => row.seq), [1, 2, 3]);
    assert.deepEqual((await store.pendingOperations()).map((row) => row.uuid), ['op-1', 'op-2', 'op-3']);
    assert.deepEqual((await store.allOperations()).map((row) => row.uuid), ['op-3', 'op-2', 'op-1']);
});

test('pushOperations envoie la file dans l\'ordre et applique chaque résultat', async () => {
    const store = createMemoryStore();
    await queue(store, 4);

    const api = fakeApi({
        sends: [(operations) => ({
            results: [
                { uuid: operations[0].uuid, status: 'applied', movement_id: 11, quantity_after: 9 },
                { uuid: operations[1].uuid, status: 'conflict', reason: 'Stock insuffisant' },
                { uuid: operations[2].uuid, status: 'pending_validation', reason: 'À valider' },
                { uuid: operations[3].uuid, status: 'rejected', reason: 'Produit introuvable.' },
            ],
            blocked: null,
        })],
    });

    const summary = await pushOperations({ api, store, now });

    assert.deepEqual(api.log[0].seqs, [1, 2, 3, 4]);
    assert.deepEqual({ ...summary }, { sent: 4, applied: 1, conflict: 1, pending_validation: 1, rejected: 1, retry: 0, blocked: null });

    const rows = Object.fromEntries((await store.allOperations()).map((row) => [row.uuid, row]));

    assert.equal(rows['op-1'].status, 'applied');
    assert.equal(rows['op-1'].movement_id, 11);
    assert.equal(rows['op-1'].applied_at, AT.toISOString());
    assert.equal(rows['op-2'].status, 'conflict');
    assert.equal(rows['op-2'].reason, 'Stock insuffisant');
    assert.equal(rows['op-3'].status, 'pending_validation');
    assert.equal(rows['op-4'].status, 'rejected');
    assert.equal((await store.pendingOperations()).length, 0);
});

test('un doublon reprend le statut initial de l\'opération', async () => {
    const store = createMemoryStore();
    await queue(store, 1);

    await pushOperations({
        api: fakeApi({ sends: [(operations) => ({ results: [{ uuid: operations[0].uuid, status: 'duplicate', initial_status: 'conflict', reason: 'Stock insuffisant' }] })] }),
        store,
        now,
    });

    assert.equal((await store.allOperations())[0].status, 'conflict');
});

test('le compteur d\'essais est incrémenté avant l\'envoi : l\'opération ne peut plus être annulée', async () => {
    const store = createMemoryStore();
    await queue(store, 2);

    let attemptsDuringSend;
    const api = {
        sendOperations: async (operations) => {
            attemptsDuringSend = (await store.allOperations()).map((row) => row.attempts);

            return ok()(operations);
        },
    };

    await pushOperations({ api, store, now });

    assert.deepEqual(attemptsDuringSend, [1, 1]);
});

test('une panne réseau laisse toutes les opérations en attente, essai compté', async () => {
    const store = createMemoryStore();
    await queue(store, 3);

    await assert.rejects(
        () => pushOperations({ api: fakeApi({ sends: [new SyncError('offline', 'Réseau indisponible.')] }), store, now }),
        (error) => error.code === 'offline',
    );

    const rows = await store.allOperations();

    assert.deepEqual(rows.map((row) => row.status), ['pending', 'pending', 'pending']);
    assert.deepEqual(rows.map((row) => row.attempts), [1, 1, 1]);
});

test('un jeton expiré laisse la file intacte', async () => {
    const store = createMemoryStore();
    await queue(store, 2);

    await assert.rejects(
        () => pushOperations({ api: fakeApi({ sends: [new SyncError('token_expired', 'Jeton expiré', 401)] }), store, now }),
        (error) => error.code === 'token_expired',
    );

    assert.equal((await store.pendingOperations()).length, 2);
});

test('un nouvel essai après une panne renvoie les mêmes identifiants (le serveur les dédoublonne)', async () => {
    const store = createMemoryStore();
    await queue(store, 2);

    const api = fakeApi({ sends: [new SyncError('offline', 'x'), ok()] });

    await assert.rejects(() => pushOperations({ api, store, now }));
    await pushOperations({ api, store, now });

    assert.deepEqual(api.log[0].uuids, api.log[1].uuids);
    assert.equal((await store.pendingOperations()).length, 0);
    assert.deepEqual((await store.allOperations()).map((row) => row.attempts), [2, 2]);
});

test('la file est envoyée par lots, dans l\'ordre', async () => {
    const store = createMemoryStore();
    await queue(store, 5);

    const api = fakeApi({ sends: [ok(), ok(), ok()] });
    const summary = await pushOperations({ api, store, now, maxBatch: 2 });

    assert.deepEqual(api.log.map((entry) => entry.seqs), [[1, 2], [3, 4], [5]]);
    assert.equal(summary.sent, 5);
    assert.equal(summary.applied, 5);
});

test('une erreur interne du serveur arrête l\'envoi des lots suivants et garde l\'opération en attente', async () => {
    const store = createMemoryStore();
    await queue(store, 4);

    const api = fakeApi({
        sends: [(operations) => ({
            results: [
                { uuid: operations[0].uuid, status: 'applied' },
                { uuid: operations[1].uuid, status: 'error', reason: 'Erreur interne : réessaie plus tard.' },
            ],
            blocked: null,
        })],
    });

    const summary = await pushOperations({ api, store, now, maxBatch: 2 });

    assert.equal(api.log.length, 1);                       // le second lot n'est pas parti : l'ordre est préservé
    assert.equal(summary.applied, 1);
    assert.equal(summary.retry, 1);

    const rows = Object.fromEntries((await store.allOperations()).map((row) => [row.uuid, row]));

    assert.equal(rows['op-2'].status, 'pending');
    assert.equal(rows['op-2'].lastError, 'Erreur interne : réessaie plus tard.');
    assert.deepEqual((await store.pendingOperations()).map((row) => row.uuid), ['op-2', 'op-3', 'op-4']);
});

test('un appareil bloqué arrête l\'envoi ; ses opérations sont rejetées', async () => {
    const store = createMemoryStore();
    await queue(store, 3);

    const api = fakeApi({
        sends: [(operations) => ({
            results: operations.map((o) => ({ uuid: o.uuid, status: 'rejected', reason: 'Appareil révoqué' })),
            blocked: 'device_revoked',
        })],
    });

    const summary = await pushOperations({ api, store, now, maxBatch: 2 });

    assert.equal(summary.blocked, 'device_revoked');
    assert.equal(api.log.length, 1);
    assert.equal(summary.rejected, 2);
});

test('une file vide n\'envoie rien', async () => {
    const api = fakeApi();
    const summary = await pushOperations({ api, store: createMemoryStore(), now });

    assert.equal(api.log.length, 0);
    assert.equal(summary.sent, 0);
});

test('un résultat sans identifiant est ignoré', async () => {
    const store = createMemoryStore();
    await queue(store, 1);

    await pushOperations({ api: fakeApi({ sends: [{ results: [{ uuid: null, status: 'rejected' }], blocked: null }] }), store, now });

    assert.equal((await store.pendingOperations()).length, 1);
});

// ------------------------------------------------------------------ Synchronisation complète

test('syncAll envoie d\'abord la file, puis récupère le catalogue', async () => {
    const store = createMemoryStore();
    await queue(store, 2);

    const api = fakeApi({ sends: [ok()], changes: [{ full: true, cursor: 'C1', products: [{ ...product, quantity: 7 }] }] });
    const result = await syncAll({ api, store, now });

    assert.deepEqual(api.log.map((entry) => entry.call), ['send', 'changes']);
    assert.equal(result.push.applied, 2);
    assert.equal(result.catalog.full, true);
    assert.equal(await store.getMeta('lastSyncAt'), AT.toISOString());
});

test('syncAll : un appareil bloqué ne récupère pas le catalogue', async () => {
    const store = createMemoryStore();
    await queue(store, 1);

    const api = fakeApi({ sends: [(ops) => ({ results: ops.map((o) => ({ uuid: o.uuid, status: 'rejected' })), blocked: 'user_inactive' })] });
    const result = await syncAll({ api, store, now });

    assert.equal(result.catalog, null);
    assert.deepEqual(api.log.map((entry) => entry.call), ['send']);
});

test('syncAll : si le catalogue ne peut pas être récupéré après l\'envoi, les opérations appliquées restent consignées', async () => {
    const store = createMemoryStore();
    await queue(store, 1);

    const api = fakeApi({ sends: [ok()], changes: [new SyncError('offline', 'Réseau indisponible.')] });

    await assert.rejects(() => syncAll({ api, store, now }), (error) => error.code === 'offline');

    const [row] = await store.allOperations();

    assert.equal(row.status, 'applied');
    assert.equal(row.applied_at, AT.toISOString());
    assert.equal(await store.getMeta('lastSyncAt'), null);   // le catalogue n'a pas été rafraîchi : l'estimation en tiendra compte
});

test('syncAll : le sort décidé côté serveur met à jour la file locale', async () => {
    const store = createMemoryStore();
    const [row] = await queue(store, 1);
    await store.updateOperations([{ uuid: row.uuid, status: 'conflict', reason: 'Stock insuffisant' }]);

    const api = fakeApi({
        changes: [{
            full: false, cursor: 'C2', products: [],
            operations: [{ uuid: row.uuid, status: 'applied', reason: null, notes: ['Quantité ajustée à la disponibilité : 3 sur 8 demandée(s).'], movement_id: 5, quantity_after: 0, resolved_at: '2026-11-05T09:30:00+00:00' }],
        }],
    });

    await syncAll({ api, store, now });

    const [updated] = await store.allOperations();

    assert.equal(updated.status, 'applied');
    assert.equal(updated.movement_id, 5);
    assert.deepEqual(updated.notes, ['Quantité ajustée à la disponibilité : 3 sur 8 demandée(s).']);
    assert.equal(updated.applied_at, AT.toISOString());
});

test('syncAll : les opérations du serveur sans équivalent local sont ignorées', async () => {
    const store = createMemoryStore();
    const api = fakeApi({ changes: [{ full: true, cursor: 'C1', products: [], operations: [{ uuid: 'inconnue', status: 'conflict' }] }] });

    await syncAll({ api, store, now });

    assert.equal((await store.allOperations()).length, 0);
});

test('syncAll : les opérations terminées depuis plus de sept jours sont purgées, pas les autres', async () => {
    const store = createMemoryStore();
    await queue(store, 4);

    const old = new Date(AT.getTime() - 8 * 86_400_000).toISOString();
    const recent = new Date(AT.getTime() - 2 * 86_400_000).toISOString();

    await store.updateOperations([
        { uuid: 'op-1', status: 'applied', resolved_at: old },
        { uuid: 'op-2', status: 'rejected', resolved_at: old },
        { uuid: 'op-3', status: 'applied', resolved_at: recent },
        { uuid: 'op-4', status: 'conflict', resolved_at: null },
    ]);

    await syncAll({ api: fakeApi({ changes: [{ full: false, cursor: 'C', products: [] }] }), store, now });

    assert.deepEqual((await store.allOperations()).map((row) => row.uuid).sort(), ['op-3', 'op-4']);
});

test('syncAll : une opération en attente d\'annulation reste annulable tant qu\'elle n\'a pas été envoyée', async () => {
    const store = createMemoryStore();
    await queue(store, 1);

    const [row] = await store.allOperations();

    assert.equal(row.attempts, 0);

    await store.deleteOperation(row.uuid);

    assert.equal((await store.allOperations()).length, 0);
});