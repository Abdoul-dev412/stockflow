import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createApi } from '../api.js';
import { SyncError } from '../sync.js';

const json = (status, body) => ({ ok: status >= 200 && status < 300, status, json: async () => body });

test('fetchChanges envoie le jeton et la demande JSON', async () => {
    let received;
    const api = createApi({
        getToken: async () => 'sf_abc',
        fetchImpl: async (path, options) => {
            received = { path, options };

            return json(200, { cursor: 'C1' });
        },
    });

    assert.deepEqual(await api.fetchChanges(null), { cursor: 'C1' });
    assert.equal(received.path, '/sync/changes');
    assert.equal(received.options.headers.Authorization, 'Bearer sf_abc');
    assert.equal(received.options.headers.Accept, 'application/json');
});

test('fetchChanges encode le curseur', async () => {
    let path;
    const api = createApi({
        getToken: async () => 'sf_abc',
        fetchImpl: async (requested) => {
            path = requested;

            return json(200, {});
        },
    });

    await api.fetchChanges('2026-11-05T10:00:00+00:00');

    assert.equal(path, '/sync/changes?since=2026-11-05T10%3A00%3A00%2B00%3A00');
});

test('sans jeton, aucune requête n\'est envoyée', async () => {
    let called = false;
    const api = createApi({
        getToken: async () => null,
        fetchImpl: async () => {
            called = true;

            return json(200, {});
        },
    });

    await assert.rejects(() => api.fetchChanges(null), (error) => error instanceof SyncError && error.code === 'no_token');
    assert.equal(called, false);
});

test('une panne réseau devient une erreur « offline »', async () => {
    const api = createApi({
        getToken: async () => 'sf_abc',
        fetchImpl: async () => {
            throw new TypeError('Failed to fetch');
        },
    });

    await assert.rejects(() => api.fetchChanges(null), (error) => error.code === 'offline');
});

test('les erreurs du serveur gardent leur code et leur message', async () => {
    const make = (status, body) => createApi({ getToken: async () => 'sf_abc', fetchImpl: async () => json(status, body) });

    await assert.rejects(
        () => make(401, { error: 'token_expired', message: 'Jeton expiré' }).fetchChanges(null),
        (error) => error.code === 'token_expired' && error.message === 'Jeton expiré' && error.status === 401,
    );

    await assert.rejects(
        () => make(403, { error: 'device_revoked', message: 'Révoqué' }).fetchChanges(null),
        (error) => error.code === 'device_revoked' && error.status === 403,
    );
});

test('une erreur sans corps JSON reçoit un code générique', async () => {
    const api = createApi({
        getToken: async () => 'sf_abc',
        fetchImpl: async () => ({ ok: false, status: 502, json: async () => { throw new Error('pas du JSON'); } }),
    });

    await assert.rejects(() => api.fetchChanges(null), (error) => error.code === 'http_502');
});

test('sendOperations envoie le lot en JSON avec le jeton', async () => {
    let received;
    const api = createApi({
        getToken: async () => 'sf_abc',
        fetchImpl: async (path, options) => {
            received = { path, options };

            return json(200, { results: [], blocked: null });
        },
    });

    await api.sendOperations([{ uuid: 'u', seq: 1 }]);

    assert.equal(received.path, '/sync/operations');
    assert.equal(received.options.method, 'POST');
    assert.equal(received.options.headers.Authorization, 'Bearer sf_abc');
    assert.equal(received.options.headers['Content-Type'], 'application/json');
    assert.equal(received.options.headers.Accept, 'application/json');
    assert.deepEqual(JSON.parse(received.options.body), { operations: [{ uuid: 'u', seq: 1 }] });
});

test('une limitation de débit (429) est signalée en français', async () => {
    const api = createApi({
        getToken: async () => 'sf_abc',
        fetchImpl: async () => json(429, { message: 'Too Many Attempts.' }),
    });

    await assert.rejects(
        () => api.fetchChanges(null),
        (error) => error.code === 'too_many_requests' && error.status === 429 && /Trop de requêtes/.test(error.message),
    );
});