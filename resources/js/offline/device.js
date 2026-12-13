import { SyncError } from './sync.js';

/** Laravel dépose le jeton CSRF dans le cookie XSRF-TOKEN ; on le renvoie dans l'en-tête X-XSRF-TOKEN. */
export function readXsrfToken(cookieString) {
    const entry = cookieString.split('; ').find((part) => part.startsWith('XSRF-TOKEN='));

    return entry ? decodeURIComponent(entry.slice('XSRF-TOKEN='.length)) : null;
}

async function post(path, body, { fetchImpl = (...args) => fetch(...args), cookie } = {}) {
    const cookies = cookie ?? (typeof document !== 'undefined' ? document.cookie : '');
    const xsrf = readXsrfToken(cookies);

    let response;

    try {
        response = await fetchImpl(path, {
            method: 'POST',
            credentials: 'same-origin',
            headers: {
                Accept: 'application/json',
                'Content-Type': 'application/json',
                'X-Requested-With': 'XMLHttpRequest',
                ...(xsrf ? { 'X-XSRF-TOKEN': xsrf } : {}),
            },
            body: JSON.stringify(body ?? {}),
        });
    } catch {
        throw new SyncError('offline', 'Réseau indisponible : réessaie une fois en ligne.');
    }

    // Session absente ou expirée (401), jeton CSRF périmé (419) : il faut se reconnecter.
    if (response.status === 401 || response.status === 419) {
        throw new SyncError('login_required', 'Connecte-toi pour continuer.', response.status);
    }

    if (response.status === 429) {
        throw new SyncError('too_many_requests', 'Trop de tentatives : patiente une minute, puis réessaie.', 429);
    }

    const data = await response.json().catch(() => ({}));

    if (!response.ok) {
        throw new SyncError(
            `http_${response.status}`,
            data.errors?.name?.[0] ?? data.message ?? 'Opération impossible.',
            response.status,
        );
    }

    return data;
}

/** @returns {Promise<{device: {id: number, name: string, expires_at: string}, token: string}>} */
export const registerDevice = ({ name, ...options }) => post('/devices', { name }, options);

/** @returns {Promise<{token: string, expires_at: string}>} */
export const renewDevice = ({ id, ...options }) => post(`/devices/${id}/token`, {}, options);