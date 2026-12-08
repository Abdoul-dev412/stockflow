import { SyncError } from './sync.js';

/**
 * Client des points d'accès de synchronisation.
 * Il transforme chaque échec en SyncError avec un code stable : offline, no_token, token_expired, device_revoked…
 */
export function createApi({ getToken, fetchImpl = (...args) => fetch(...args) }) {
    async function request(path) {
        const token = await getToken();

        if (!token) {
            throw new SyncError('no_token', 'Appareil non enregistré.');
        }

        let response;

        try {
            response = await fetchImpl(path, {
                headers: { Accept: 'application/json', Authorization: `Bearer ${token}` },
            });
        } catch {
            throw new SyncError('offline', 'Réseau indisponible.');
        }

        if (!response.ok) {
            const body = await response.json().catch(() => ({}));

            throw new SyncError(
                body.error ?? `http_${response.status}`,
                body.message ?? 'Erreur de synchronisation.',
                response.status,
            );
        }

        return response.json();
    }

    return {
        fetchChanges: (since) => request(`/sync/changes${since ? `?since=${encodeURIComponent(since)}` : ''}`),
    };
}