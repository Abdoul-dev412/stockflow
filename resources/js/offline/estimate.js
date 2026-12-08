/**
 * Opérations dont l'effet n'est pas encore dans le catalogue local :
 * celles en attente d'envoi, et celles appliquées par le serveur après la dernière récupération du catalogue.
 */
export function unreflectedOperations(operations, lastSyncAt = null) {
    return operations.filter((operation) => operation.status === 'pending'
        || (operation.status === 'applied'
            && operation.applied_at
            && (lastSyncAt === null || operation.applied_at > lastSyncAt)));
}

/** Un inventaire n'est jamais appliqué automatiquement : il ne change pas l'estimation. */
export function operationDelta(operation) {
    if (operation.type === 'entry') {
        return operation.quantity;
    }

    return operation.type === 'exit' ? -operation.quantity : 0;
}

export function estimatedQuantity(product, operations, lastSyncAt = null) {
    return product.quantity + unreflectedOperations(operations, lastSyncAt)
        .filter((operation) => operation.product_id === product.id)
        .reduce((sum, operation) => sum + operationDelta(operation), 0);
}

/**
 * Produits avec leur stock estimé. Un produit sans opération en attente est renvoyé tel quel.
 * Le stock estimé n'est jamais négatif ; `estimate_risk` signale qu'il l'aurait été (conflit probable).
 */
export function withEstimates(products, operations, lastSyncAt = null) {
    const deltas = new Map();

    for (const operation of unreflectedOperations(operations, lastSyncAt)) {
        deltas.set(operation.product_id, (deltas.get(operation.product_id) ?? 0) + operationDelta(operation));
    }

    if (deltas.size === 0) {
        return products;
    }

    return products.map((product) => {
        if (!deltas.has(product.id)) {
            return product;
        }

        const raw = product.quantity + deltas.get(product.id);

        return {
            ...product,
            server_quantity: product.quantity,
            quantity: Math.max(0, raw),
            estimated: true,
            estimate_risk: raw < 0,
        };
    });
}