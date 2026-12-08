export class SyncError extends Error {
    constructor(code, message, status = 0) {
        super(message);
        this.name = 'SyncError';
        this.code = code;
        this.status = status;
    }
}

/**
 * Transforme la réponse de /sync/changes en un plan d'application, indépendant du moteur de stockage :
 * première synchronisation = on repart de zéro ; produit supprimé = on le retire avec ses lots ;
 * lot vidé = on le retire.
 */
export function planChanges(changes) {
    const products = changes.products ?? [];
    const lots = changes.lots ?? [];
    const deletedProducts = products.filter((product) => product.deleted).map((product) => product.id);

    return {
        clearFirst: Boolean(changes.full),
        upserts: {
            products: products.filter((product) => !product.deleted),
            categories: changes.categories ?? [],
            suppliers: changes.suppliers ?? [],
            lots: lots.filter((lot) => lot.quantity_remaining > 0),
        },
        deletes: {
            products: deletedProducts,
            lotsOfProducts: deletedProducts,
            lots: lots.filter((lot) => lot.quantity_remaining <= 0).map((lot) => lot.id),
        },
        operations: changes.operations ?? [],
        settings: changes.settings ?? null,
    };
}

/**
 * Télécharge les changements depuis le dernier curseur et les applique.
 * Le curseur n'avance qu'après l'application : en cas d'échec, la prochaine synchronisation repart du même point.
 */
export async function syncCatalog({ api, store, now = () => new Date() }) {
    const cursor = await store.getMeta('cursor');
    const changes = await api.fetchChanges(cursor);
    const plan = planChanges(changes);

    await store.apply(plan);
    await store.setMeta('cursor', changes.cursor);
    await store.setMeta('lastSyncAt', now().toISOString());

    return {
        full: plan.clearFirst,
        updated: plan.upserts.products.length,
        removed: plan.deletes.products.length,
    };
}