/** « à l'instant », « il y a 3 min », « il y a 2 h », « il y a 4 j ». */
export function relativeTime(isoString, now = Date.now()) {
    const seconds = Math.max(0, Math.round((now - new Date(isoString).getTime()) / 1000));

    if (seconds < 60) {
        return "à l'instant";
    }

    const minutes = Math.floor(seconds / 60);

    if (minutes < 60) {
        return `il y a ${minutes} min`;
    }

    const hours = Math.floor(minutes / 60);

    if (hours < 24) {
        return `il y a ${hours} h`;
    }

    return `il y a ${Math.floor(hours / 24)} j`;
}

/** « 05/11/2026 08:00 », en heure locale (ou en UTC pour les tests). */
export function formatDateTime(isoString, { utc = false } = {}) {
    const date = new Date(isoString);
    const pick = (local, universal) => (utc ? date[universal]() : date[local]());
    const pad = (value) => String(value).padStart(2, '0');

    return `${pad(pick('getDate', 'getUTCDate'))}/${pad(pick('getMonth', 'getUTCMonth') + 1)}/${pick('getFullYear', 'getUTCFullYear')} `
        + `${pad(pick('getHours', 'getUTCHours'))}:${pad(pick('getMinutes', 'getUTCMinutes'))}`;
}