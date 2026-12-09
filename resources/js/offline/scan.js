/** Formats de codes lus : codes-barres du commerce, codes industriels et QR (qui peut contenir une référence). */
export const SUPPORTED_FORMATS = ['ean_13', 'ean_8', 'upc_a', 'upc_e', 'code_128', 'code_39', 'qr_code'];

/** Retire les caractères de contrôle et les espaces : certains lecteurs ajoutent un retour chariot. */
export function normalizeCode(raw) {
    return String(raw ?? '').replace(/[\u0000-\u001f\u007f]/g, '').trim();
}

/**
 * Un UPC-A (12 chiffres) lu comme un EAN-13 porte un zéro devant : les deux désignent le même article.
 */
export function codeVariants(code) {
    const variants = new Set([code]);

    if (/^\d{12}$/.test(code)) {
        variants.add(`0${code}`);
    }

    if (/^0\d{13}$/.test(code) === false && /^0\d{12}$/.test(code)) {
        variants.add(code.slice(1));
    }

    return [...variants];
}

/** Retrouve un produit par code-barres exact (UPC/EAN équivalents compris), sinon par référence exacte. */
export function findProductByCode(products, raw) {
    const code = normalizeCode(raw);

    if (code === '') {
        return null;
    }

    const variants = codeVariants(code);
    const visible = products.filter((product) => !product.deleted);

    return visible.find((product) => product.barcode && variants.includes(product.barcode))
        ?? visible.find((product) => variants.some((variant) => variant.toLowerCase() === String(product.sku).toLowerCase()))
        ?? null;
}

/** Message en français pour chaque cause d'échec du démarrage de la caméra. */
export function describeScanError(error) {
    switch (error?.name) {
        case 'NotAllowedError':
        case 'SecurityError':
            return 'Accès à la caméra refusé : autorise-le dans les réglages du navigateur, ou saisis le code à la main.';
        case 'NotFoundError':
        case 'OverconstrainedError':
        case 'DevicesNotFoundError':
            return "Aucune caméra utilisable n'a été trouvée. Saisis le code à la main.";
        case 'NotReadableError':
        case 'TrackStartError':
            return 'La caméra est utilisée par une autre application. Ferme-la, ou saisis le code à la main.';
        case 'InsecureContext':
            return 'La caméra exige une connexion sécurisée (HTTPS). Saisis le code à la main.';
        default:
            return "La caméra n'a pas pu démarrer. Saisis le code à la main.";
    }
}