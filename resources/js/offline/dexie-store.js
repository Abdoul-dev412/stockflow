import Dexie from 'dexie';

/**
 * Stockage local (IndexedDB). Le schéma est versionné : la version 2 ajoute la file d'opérations (outbox)
 * sans perdre le catalogue des appareils déjà enregistrés.
 */
export function createStore(name = 'stockflow') {
    const db = new Dexie(name);

    db.version(1).stores({
        products: 'id, sku, barcode, name',
        categories: 'id',
        suppliers: 'id',
        lots: 'id, product_id',
        serverOperations: 'uuid, status',
        meta: 'key',
    });

    db.version(2).stores({
        outbox: 'uuid, seq, status, product_id',
    });

    return {
        db,

        async getMeta(key) {
            return (await db.meta.get(key))?.value ?? null;
        },

        async setMeta(key, value) {
            await db.meta.put({ key, value });
        },

        /** Applique un plan de planChanges() dans UNE transaction : tout ou rien. */
        async apply(plan) {
            await db.transaction(
                'rw',
                [db.products, db.categories, db.suppliers, db.lots, db.serverOperations, db.outbox, db.meta],
                async () => {
                    if (plan.clearFirst) {
                        await Promise.all([
                            db.products.clear(), db.categories.clear(), db.suppliers.clear(),
                            db.lots.clear(), db.serverOperations.clear(),
                        ]);
                    }

                    if (plan.deletes.products.length > 0) {
                        await db.products.bulkDelete(plan.deletes.products);
                        await db.lots.where('product_id').anyOf(plan.deletes.lotsOfProducts).delete();
                    }

                    if (plan.deletes.lots.length > 0) {
                        await db.lots.bulkDelete(plan.deletes.lots);
                    }

                    await db.products.bulkPut(plan.upserts.products);
                    await db.categories.bulkPut(plan.upserts.categories);
                    await db.suppliers.bulkPut(plan.upserts.suppliers);
                    await db.lots.bulkPut(plan.upserts.lots);
                    await db.serverOperations.bulkPut(plan.operations);

                    // Sort des opérations de cet appareil décidé côté serveur : on met à jour la file locale.
                    for (const { uuid, ...changes } of plan.operationPatches ?? []) {
                        await db.outbox.update(uuid, changes);
                    }

                    if (plan.settings) {
                        await db.meta.put({ key: 'settings', value: plan.settings });
                    }
                },
            );
        },

        all: (table) => db[table].toArray(),

        openServerOperations: () => db.serverOperations.where('status').anyOf('conflict', 'pending_validation').toArray(),

        // ---------------------------------------------------------------- File d'opérations

        /** Ajoute une opération en lui attribuant le numéro de séquence suivant, dans la même transaction. */
        addOperation(operation) {
            return db.transaction('rw', [db.outbox, db.meta], async () => {
                const seq = (await db.meta.get('nextSeq'))?.value ?? 1;

                await db.meta.put({ key: 'nextSeq', value: seq + 1 });

                const row = { ...operation, seq };
                await db.outbox.add(row);

                return row;
            });
        },

        pendingOperations: () => db.outbox.where('status').equals('pending').sortBy('seq'),

        async allOperations() {
            return (await db.outbox.toArray()).sort((a, b) => b.seq - a.seq);
        },

        async markAttempts(uuids) {
            await db.transaction('rw', db.outbox, async () => {
                for (const uuid of uuids) {
                    await db.outbox.where('uuid').equals(uuid).modify((row) => {
                        row.attempts = (row.attempts ?? 0) + 1;
                    });
                }
            });
        },

        async updateOperations(patches) {
            await db.transaction('rw', db.outbox, async () => {
                for (const { uuid, ...changes } of patches) {
                    await db.outbox.update(uuid, changes);
                }
            });
        },

        deleteOperation: (uuid) => db.outbox.delete(uuid),

        async pruneOperations(thresholdIso) {
            await db.outbox
                .filter((row) => ['applied', 'rejected'].includes(row.status) && row.resolved_at && row.resolved_at < thresholdIso)
                .delete();
        },

        async clearAll() {
            await Promise.all(db.tables.map((table) => table.clear()));
        },
    };
}