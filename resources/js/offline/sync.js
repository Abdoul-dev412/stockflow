import { serverOperationToPatch, resultToPatch, toPayload } from './outbox.js';

export const MAX_BATCH = 100;
const RETENTION_DAYS = 7;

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
 * lot vidé = on le retire ; opération résolue côté serveur = on met à jour la file locale.
 */
export function planChanges(changes, at = new Date()) {
    const products = changes.products ?? [];
    const lots = changes.lots ?? [];
    const operations = changes.operations ?? [];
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
        operations,
        operationPatches: operations.map((operation) => serverOperationToPatch(operation, at.toISOString())),
        settings: changes.settings ?? null,
    };
}

/**
 * Télécharge les changements depuis le dernier curseur et les applique.
 * Le curseur n'avance qu'après l'application : en cas d'échec, la prochaine synchronisation repart du même point.
 */
export async function syncCatalog({ api, store, now = () => new Date() }) {
    const at = now();
    const cursor = await store.getMeta('cursor');
    const changes = await api.fetchChanges(cursor);
    const plan = planChanges(changes, at);

    await store.apply(plan);
    await store.setMeta('cursor', changes.cursor);
    await store.setMeta('lastSyncAt', at.toISOString());

    return {
        full: plan.clearFirst,
        updated: plan.upserts.products.length,
        removed: plan.deletes.products.length,
    };
}

/**
 * Envoie la file d'opérations, par lots, dans l'ordre de leur séquence.
 *
 * Sûreté : le compteur d'essais est incrémenté AVANT l'envoi. Dès lors l'opération ne peut plus être annulée :
 * le serveur l'a peut-être appliquée sans que la réponse nous parvienne, et le renvoi (même UUID) est sans danger.
 * Une panne (réseau, jeton) laisse tout en attente ; une erreur interne du serveur arrête l'envoi des lots suivants.
 */
export async function pushOperations({ api, store, now = () => new Date(), maxBatch = MAX_BATCH }) {
    const summary = { sent: 0, applied: 0, conflict: 0, pending_validation: 0, rejected: 0, retry: 0, blocked: null };
    const queue = await store.pendingOperations();

    for (let index = 0; index < queue.length; index += maxBatch) {
        const batch = queue.slice(index, index + maxBatch);

        await store.markAttempts(batch.map((operation) => operation.uuid));

        const response = await api.sendOperations(batch.map(toPayload));
        const at = now().toISOString();

        const patches = (response.results ?? [])
            .filter((result) => result.uuid)
            .map((result) => resultToPatch(result, at));

        await store.updateOperations(patches);

        summary.sent += batch.length;

        for (const patch of patches) {
            if (patch.status) {
                summary[patch.status] += 1;
            } else {
                summary.retry += 1;
            }
        }

        if (response.blocked) {
            summary.blocked = response.blocked;
            break;
        }

        if (summary.retry > 0) {
            break;
        }
    }

    return summary;
}

/** Une synchronisation complète : on envoie d'abord la file, puis on récupère le catalogue (qui inclut donc l'effet des envois). */
export async function syncAll({ api, store, now = () => new Date(), maxBatch }) {
    const push = await pushOperations({ api, store, now, maxBatch });

    if (push.blocked) {
        return { push, catalog: null };
    }

    const catalog = await syncCatalog({ api, store, now });

    // Les opérations terminées depuis plus d'une semaine n'ont plus d'intérêt local.
    const threshold = new Date(now().getTime() - RETENTION_DAYS * 86_400_000).toISOString();
    await store.pruneOperations(threshold);

    return { push, catalog };
}