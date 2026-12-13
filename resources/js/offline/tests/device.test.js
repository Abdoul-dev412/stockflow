import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readXsrfToken, registerDevice, renewDevice } from '../device.js';

const response = (status, body) => ({ ok: status >= 200 && status < 300, status, json: async () => body });

test('readXsrfToken lit et décode le cookie XSRF-TOKEN', () => {
    assert.equal(readXsrfToken('a=1; XSRF-TOKEN=abc%3D%3D; b=2'), 'abc==');
    assert.equal(readXsrfToken('a=1'), null);
    assert.equal(readXsrfToken(''), null);
});

test('registerDevice envoie le nom en JSON avec le jeton CSRF', async () => {
    let call;

    const data = await registerDevice({
        name: 'Tablette',
        cookie: 'XSRF-TOKEN=tok%2B1',
        fetchImpl: async (path, options) => {
            call = { path, options };

            return response(201, { device: { id: 3, name: 'Tablette', expires_at: 'x' }, token: 'sf_new' });
        },
    });

    assert.equal(call.path, '/devices');
    assert.equal(call.options.method, 'POST');
    assert.equal(call.options.credentials, 'same-origin');
    assert.equal(call.options.headers['X-XSRF-TOKEN'], 'tok+1');
    assert.equal(call.options.headers.Accept, 'application/json');
    assert.deepEqual(JSON.parse(call.options.body), { name: 'Tablette' });
    assert.equal(data.token, 'sf_new');
});

test('registerDevice sans cookie CSRF n\'envoie pas l\'en-tête', async () => {
    let headers;

    await registerDevice({
        name: 'T', cookie: '',
        fetchImpl: async (path, options) => {
            headers = options.headers;

            return response(201, {});
        },
    });

    assert.equal('X-XSRF-TOKEN' in headers, false);
});

test('une session absente ou un jeton CSRF périmé demandent une reconnexion', async () => {
    for (const status of [401, 419]) {
        await assert.rejects(
            () => registerDevice({ name: 'T', cookie: '', fetchImpl: async () => response(status, {}) }),
            (error) => error.code === 'login_required' && error.status === status,
        );
    }
});

test('les erreurs de validation remontent le message du serveur', async () => {
    await assert.rejects(
        () => registerDevice({ name: '', cookie: '', fetchImpl: async () => response(422, { errors: { name: ["Donne un nom à l'appareil."] } }) }),
        (error) => error.code === 'http_422' && error.message === "Donne un nom à l'appareil.",
    );

    await assert.rejects(
        () => registerDevice({ name: 'T', cookie: '', fetchImpl: async () => response(422, { message: 'Limite atteinte' }) }),
        (error) => error.message === 'Limite atteinte',
    );
});

test('une panne réseau est signalée comme telle', async () => {
    await assert.rejects(
        () => registerDevice({ name: 'T', cookie: '', fetchImpl: async () => { throw new TypeError('Failed to fetch'); } }),
        (error) => error.code === 'offline',
    );
});

test('renewDevice appelle la route de renouvellement de l\'appareil', async () => {
    let path;

    const data = await renewDevice({
        id: 7, cookie: 'XSRF-TOKEN=x',
        fetchImpl: async (requested) => {
            path = requested;

            return response(200, { token: 'sf_renewed', expires_at: 'y' });
        },
    });

    assert.equal(path, '/devices/7/token');
    assert.equal(data.token, 'sf_renewed');
});

test('un trop grand nombre de tentatives est signalé en français', async () => {
    await assert.rejects(
        () => registerDevice({ name: 'T', cookie: '', fetchImpl: async () => response(429, { message: 'Too Many Attempts.' }) }),
        (error) => error.code === 'too_many_requests' && error.status === 429 && /Trop de tentatives/.test(error.message),
    );
});