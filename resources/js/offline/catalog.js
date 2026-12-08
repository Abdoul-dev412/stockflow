/** Sans accents ni majuscules : « Vétérinaire » se trouve en tapant « veterinaire ». */
export function normalize(text) {
    return String(text ?? '')
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .toLowerCase()
        .trim();
}

const byName = (a, b) => a.name.localeCompare(b.name, 'fr', { sensitivity: 'base' });

/** Mêmes règles que le serveur : rupture à zéro, stock faible au seuil ou en dessous. */
export function stockLevel(product) {
    if (product.quantity === 0) {
        return 'out';
    }

    return product.quantity <= product.minimum_stock ? 'low' : 'normal';
}

/** Recherche par nom, référence ou code-barres ; un code-barres exact arrive en premier. */
export function searchProducts(products, query, limit = 50) {
    const needle = normalize(query);
    const visible = products.filter((product) => !product.deleted);

    if (needle === '') {
        return [...visible].sort(byName).slice(0, limit);
    }

    const rank = (product) => {
        if (product.barcode && normalize(product.barcode) === needle) {
            return 0;
        }

        return normalize(product.sku) === needle ? 1 : 2;
    };

    return visible
        .filter((product) => normalize(product.name).includes(needle)
            || normalize(product.sku).includes(needle)
            || (product.barcode && normalize(product.barcode).includes(needle)))
        .sort((a, b) => rank(a) - rank(b) || byName(a, b))
        .slice(0, limit);
}

/** Jours entre aujourd'hui et une date « AAAA-MM-JJ » (négatif si elle est passée), en UTC comme le serveur. */
export function daysUntil(isoDate, today = new Date()) {
    const [year, month, day] = isoDate.split('-').map(Number);
    const target = Date.UTC(year, month - 1, day);
    const now = new Date(today);
    const current = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());

    return Math.round((target - current) / 86_400_000);
}

export function expiryLabel(daysLeft) {
    if (daysLeft < 0) {
        return `Expiré depuis ${Math.abs(daysLeft)} j`;
    }

    return daysLeft === 0 ? "Expire aujourd'hui" : `Expire dans ${daysLeft} j`;
}

/**
 * Alertes calculées sur l'appareil : ruptures, stocks faibles, lots expirés et lots proches de la péremption.
 * Seuls les produits actifs comptent, comme sur le serveur.
 */
export function computeAlerts(products, lots, { warningDays = 15, today = new Date() } = {}) {
    const active = products.filter((product) => product.is_active && !product.deleted);
    const byId = new Map(active.map((product) => [product.id, product]));

    const dated = lots
        .filter((lot) => lot.quantity_remaining > 0 && lot.expires_at && byId.has(lot.product_id))
        .map((lot) => ({ ...lot, product: byId.get(lot.product_id), days_left: daysUntil(lot.expires_at, today) }))
        .sort((a, b) => a.days_left - b.days_left || a.id - b.id);

    return {
        out: active.filter((product) => stockLevel(product) === 'out').sort(byName),
        low: active
            .filter((product) => stockLevel(product) === 'low')
            .sort((a, b) => a.quantity - b.quantity || byName(a, b)),
        expired: dated.filter((lot) => lot.days_left < 0),
        expiring: dated.filter((lot) => lot.days_left >= 0 && lot.days_left <= warningDays),
    };
}