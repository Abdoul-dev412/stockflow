/** Stockage en mémoire qui applique un plan de planChanges() comme le fait le stockage IndexedDB. */
export function createMemoryStore() {
    const tables = {
        products: new Map(),
        categories: new Map(),
        suppliers: new Map(),
        lots: new Map(),
        serverOperations: new Map(),
    };
    const meta = new Map();

    return {
        tables,
        meta,

        async getMeta(key) {
            return meta.has(key) ? meta.get(key) : null;
        },

        async setMeta(key, value) {
            meta.set(key, value);
        },

        async apply(plan) {
            if (plan.clearFirst) {
                Object.values(tables).forEach((table) => table.clear());
            }

            plan.deletes.products.forEach((id) => tables.products.delete(id));

            for (const [id, lot] of tables.lots) {
                if (plan.deletes.lotsOfProducts.includes(lot.product_id)) {
                    tables.lots.delete(id);
                }
            }

            plan.deletes.lots.forEach((id) => tables.lots.delete(id));

            plan.upserts.products.forEach((row) => tables.products.set(row.id, row));
            plan.upserts.categories.forEach((row) => tables.categories.set(row.id, row));
            plan.upserts.suppliers.forEach((row) => tables.suppliers.set(row.id, row));
            plan.upserts.lots.forEach((row) => tables.lots.set(row.id, row));
            plan.operations.forEach((row) => tables.serverOperations.set(row.uuid, row));

            if (plan.settings) {
                meta.set('settings', plan.settings);
            }
        },

        async all(table) {
            return [...tables[table].values()];
        },

        async openServerOperations() {
            return [...tables.serverOperations.values()]
                .filter((operation) => ['conflict', 'pending_validation'].includes(operation.status));
        },
    };
}