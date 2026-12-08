import Dexie from 'dexie';

/**
 * Stockage local (IndexedDB). Le schéma est versionné : le jour 23 ajoutera la file d'opérations
 * par une version 2, sans perdre le catalogue déjà téléchargé.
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
                [db.products, db.categories, db.suppliers, db.lots, db.serverOperations, db.meta],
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

                    if (plan.settings) {
                        await db.meta.put({ key: 'settings', value: plan.settings });
                    }
                },
            );
        },

        all: (table) => db[table].toArray(),

        openServerOperations: () => db.serverOperations.where('status').anyOf('conflict', 'pending_validation').toArray(),

        async clearAll() {
            await Promise.all(db.tables.map((table) => table.clear()));
        },
    };
}