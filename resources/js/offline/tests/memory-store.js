/** Stockage en mémoire qui reproduit le comportement du stockage IndexedDB, pour tester la logique sans navigateur. */
export function createMemoryStore() {
    const tables = {
        products: new Map(),
        categories: new Map(),
        suppliers: new Map(),
        lots: new Map(),
        serverOperations: new Map(),
        outbox: new Map(),
    };
    const meta = new Map();

    const sortBySeq = (rows) => rows.sort((a, b) => a.seq - b.seq);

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
                ['products', 'categories', 'suppliers', 'lots', 'serverOperations'].forEach((name) => tables[name].clear());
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

            for (const { uuid, ...changes } of plan.operationPatches ?? []) {
                if (tables.outbox.has(uuid)) {
                    tables.outbox.set(uuid, { ...tables.outbox.get(uuid), ...changes });
                }
            }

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

        // ---------------------------------------------------------------- File d'opérations

        async addOperation(operation) {
            const seq = meta.get('nextSeq') ?? 1;
            meta.set('nextSeq', seq + 1);

            const row = { ...operation, seq };
            tables.outbox.set(row.uuid, row);

            return row;
        },

        async pendingOperations() {
            return sortBySeq([...tables.outbox.values()].filter((row) => row.status === 'pending'));
        },

        async allOperations() {
            return sortBySeq([...tables.outbox.values()]).reverse();
        },

        async markAttempts(uuids) {
            for (const uuid of uuids) {
                const row = tables.outbox.get(uuid);

                if (row) {
                    tables.outbox.set(uuid, { ...row, attempts: (row.attempts ?? 0) + 1 });
                }
            }
        },

        async updateOperations(patches) {
            for (const { uuid, ...changes } of patches) {
                if (tables.outbox.has(uuid)) {
                    tables.outbox.set(uuid, { ...tables.outbox.get(uuid), ...changes });
                }
            }
        },

        async deleteOperation(uuid) {
            tables.outbox.delete(uuid);
        },

        async pruneOperations(thresholdIso) {
            for (const [uuid, row] of tables.outbox) {
                if (['applied', 'rejected'].includes(row.status) && row.resolved_at && row.resolved_at < thresholdIso) {
                    tables.outbox.delete(uuid);
                }
            }
        },
    };
}