import { daysUntil } from './catalog.js';

export const MAX_QUANTITY = 2_000_000_000;

/** Motifs autorisés par type, comme sur le serveur : [valeur, libellé]. */
export const REASONS = {
    entry: [
        ['reception', 'Réception de marchandises'],
        ['other', 'Autre (à justifier)'],
    ],
    exit: [
        ['sale', 'Vente'],
        ['internal_use', 'Consommation interne'],
        ['loss', 'Perte'],
        ['breakage', 'Casse'],
        ['expiry', 'Péremption'],
        ['theft', 'Vol constaté'],
        ['other', 'Autre (à justifier)'],
    ],
};

export function uuidv4(cryptoImpl = globalThis.crypto) {
    if (typeof cryptoImpl?.randomUUID === 'function') {
        return cryptoImpl.randomUUID();
    }

    const bytes = cryptoImpl.getRandomValues(new Uint8Array(16));
    bytes[6] = (bytes[6] & 0x0f) | 0x40;
    bytes[8] = (bytes[8] & 0x3f) | 0x80;

    const hex = [...bytes].map((byte) => byte.toString(16).padStart(2, '0')).join('');

    return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

/** Un entier, qu'il vienne d'un champ de formulaire (texte) ou d'un nombre ; null sinon. */
export function parseInteger(value) {
    if (typeof value === 'number') {
        return Number.isInteger(value) ? value : null;
    }

    const text = String(value ?? '').trim();

    return /^-?\d+$/.test(text) ? Number(text) : null;
}

function isRealDate(isoDate) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(isoDate)) {
        return false;
    }

    const [year, month, day] = isoDate.split('-').map(Number);
    const date = new Date(Date.UTC(year, month - 1, day));

    return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day;
}

/**
 * Mêmes contrôles que le serveur, pour répondre tout de suite à l'utilisateur.
 * Les erreurs empêchent l'enregistrement ; les avertissements l'autorisent (la marchandise est peut-être déjà partie).
 *
 * @returns {{errors: string[], warnings: string[]}}
 */
export function validateOperation(input, product, { today = new Date(), estimatedQuantity = null } = {}) {
    const errors = [];
    const warnings = [];
    const type = input.type;

    if (!['entry', 'exit', 'adjustment'].includes(type)) {
        return { errors: ["Type d'opération inconnu."], warnings };
    }

    if (!product || product.is_active === false) {
        return { errors: ['Produit désactivé : aucune opération possible.'], warnings };
    }

    const comment = String(input.comment ?? '').trim();

    if (comment.length > 500) {
        errors.push('Le commentaire ne doit pas dépasser 500 caractères.');
    }

    if (type === 'adjustment') {
        const counted = parseInteger(input.countedQuantity);

        if (counted === null || counted < 0 || counted > MAX_QUANTITY) {
            errors.push('La quantité constatée doit être un entier positif ou nul.');
        }

        if (comment === '') {
            errors.push('Un inventaire doit être justifié par un commentaire.');
        }

        if (product.tracks_lots && parseInteger(input.lotId) === null) {
            errors.push('Choisis le lot compté.');
        }

        return { errors, warnings };
    }

    const quantity = parseInteger(input.quantity);

    if (quantity === null || quantity < 1 || quantity > MAX_QUANTITY) {
        errors.push('La quantité doit être un entier strictement positif.');
    }

    if (!REASONS[type].some(([value]) => value === input.reasonCode)) {
        errors.push('Choisis un motif.');
    }

    if (input.reasonCode === 'other' && comment === '') {
        errors.push('Un commentaire est obligatoire pour le motif « Autre ».');
    }

    if (type === 'entry' && product.tracks_lots) {
        const lotNumber = String(input.lotNumber ?? '').trim();
        const expiresAt = String(input.expiresAt ?? '').trim();

        if (lotNumber === '' || lotNumber.length > 64) {
            errors.push('Le numéro de lot est obligatoire pour ce produit (64 caractères au maximum).');
        }

        if (expiresAt === '' && product.is_perishable) {
            errors.push('La date de péremption est obligatoire pour ce produit périssable.');
        } else if (expiresAt !== '') {
            if (!isRealDate(expiresAt)) {
                errors.push('La date de péremption est invalide.');
            } else if (daysUntil(expiresAt, today) < 0) {
                errors.push('La date de péremption est dépassée : une entrée de stock périmé ne peut pas être enregistrée.');
            }
        }
    }

    if (type === 'exit' && quantity !== null && estimatedQuantity !== null && quantity > estimatedQuantity) {
        warnings.push(
            `Stock estimé insuffisant (${estimatedQuantity}) : l'opération risque d'être en conflit à la synchronisation.`,
        );
    }

    return { errors, warnings };
}

/** Construit la ligne de file d'attente (sans numéro de séquence : il est attribué par le stockage). */
export function buildOperation(input, product, { uuid, now = new Date() }) {
    const type = input.type;
    const comment = String(input.comment ?? '').trim();
    const nowIso = now.toISOString();
    const base = {
        uuid,
        type,
        product_id: product.id,
        product_sku: product.sku,
        product_name: product.name,
        unit: product.unit,
        comment: comment === '' ? null : comment,
        occurred_at: nowIso,
        created_at: nowIso,
        status: 'pending',
        attempts: 0,
        reason: null,
        notes: [],
        movement_id: null,
        quantity_after: null,
        lastError: null,
        resolved_at: null,
        applied_at: null,
    };

    if (type === 'adjustment') {
        return {
            ...base,
            quantity: null,
            counted_quantity: parseInteger(input.countedQuantity),
            reason_code: null,
            lot_number: null,
            expires_at: null,
            lot_id: product.tracks_lots ? parseInteger(input.lotId) : null,
        };
    }

    const lotNumber = String(input.lotNumber ?? '').trim().toUpperCase();
    const expiresAt = String(input.expiresAt ?? '').trim();

    return {
        ...base,
        quantity: parseInteger(input.quantity),
        counted_quantity: null,
        reason_code: input.reasonCode,
        lot_number: type === 'entry' && product.tracks_lots && lotNumber !== '' ? lotNumber : null,
        expires_at: type === 'entry' && product.tracks_lots && expiresAt !== '' ? expiresAt : null,
        lot_id: type === 'exit' && product.tracks_lots ? parseInteger(input.lotId) : null,
    };
}

/** Ce que le serveur attend dans POST /sync/operations (voir tests/fixtures/sync-contract.json). */
export function toPayload(operation) {
    const payload = {
        uuid: operation.uuid,
        seq: operation.seq,
        type: operation.type,
        product_id: operation.product_id,
        occurred_at: operation.occurred_at,
    };

    if (operation.type === 'adjustment') {
        payload.counted_quantity = operation.counted_quantity;
        payload.comment = operation.comment;

        if (operation.lot_id) {
            payload.lot_id = operation.lot_id;
        }

        return payload;
    }

    payload.quantity = operation.quantity;
    payload.reason_code = operation.reason_code;

    if (operation.comment) {
        payload.comment = operation.comment;
    }

    if (operation.type === 'entry') {
        if (operation.lot_number) {
            payload.lot_number = operation.lot_number;
        }

        if (operation.expires_at) {
            payload.expires_at = operation.expires_at;
        }
    }

    if (operation.type === 'exit' && operation.lot_id) {
        payload.lot_id = operation.lot_id;
    }

    return payload;
}

const FINAL = ['applied', 'rejected'];
const KNOWN = ['applied', 'conflict', 'pending_validation', 'rejected'];

/**
 * Résultat d'une opération renvoyé par POST /sync/operations → modification de la ligne locale.
 * « duplicate » reprend le statut initial ; « error » (panne du serveur) laisse l'opération en attente.
 */
export function resultToPatch(result, nowIso) {
    const status = result.status === 'duplicate' ? result.initial_status : result.status;

    if (!KNOWN.includes(status)) {
        return { uuid: result.uuid, lastError: result.reason ?? 'Erreur du serveur : nouvel essai prévu.' };
    }

    return {
        uuid: result.uuid,
        status,
        reason: result.reason ?? null,
        notes: result.notes ?? [],
        movement_id: result.movement_id ?? null,
        quantity_after: result.quantity_after ?? null,
        resolved_at: FINAL.includes(status) ? nowIso : null,
        applied_at: status === 'applied' ? nowIso : null,
        lastError: null,
    };
}

/** Opération renvoyée par GET /sync/changes (résolue côté serveur, ou encore ouverte) → modification de la ligne locale. */
export function serverOperationToPatch(operation, nowIso) {
    return {
        uuid: operation.uuid,
        status: operation.status,
        reason: operation.reason ?? null,
        notes: operation.notes ?? [],
        movement_id: operation.movement_id ?? null,
        quantity_after: operation.quantity_after ?? null,
        resolved_at: FINAL.includes(operation.status) ? (operation.resolved_at ?? nowIso) : null,
        applied_at: operation.status === 'applied' ? nowIso : null,
        lastError: null,
    };
}