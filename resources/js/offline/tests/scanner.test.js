import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createScanner } from '../scanner.js';

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const sleep = () => wait(1);

function fakeEnvironment({ detector, getUserMedia } = {}) {
    const stopped = { tracks: 0 };
    const stream = { getTracks: () => [{ stop: () => { stopped.tracks += 1; } }] };
    const video = { srcObject: null, muted: false, attrs: {}, setAttribute(name, value) { this.attrs[name] = value; }, play: async () => {} };

    return {
        stopped,
        stream,
        video,
        nav: { mediaDevices: { getUserMedia: getUserMedia ?? (async () => stream) } },
        win: detector ? { BarcodeDetector: detector } : {},
    };
}

const detectorReturning = (codesFactory, formats = ['ean_13', 'qr_code']) => class {
    static async getSupportedFormats() { return formats; }
    constructor(options) { detectorReturning.lastOptions = options; }
    async detect() { return codesFactory(); }
};

test('sans caméra accessible (contexte non sécurisé), l\'erreur le dit', async () => {
    const scanner = createScanner({ nav: {}, win: {}, sleep });

    await assert.rejects(() => scanner.start({}, () => {}), (error) => error.name === 'InsecureContext');
});

test('un refus d\'accès à la caméra remonte tel quel', async () => {
    const env = fakeEnvironment({
        getUserMedia: async () => { throw Object.assign(new Error('refusé'), { name: 'NotAllowedError' }); },
    });

    await assert.rejects(() => createScanner({ ...env, sleep }).start(env.video, () => {}), (error) => error.name === 'NotAllowedError');
});

test('natif : le premier code lu est transmis, une seule fois, puis la caméra est libérée à l\'arrêt', async () => {
    let calls = 0;
    const env = fakeEnvironment({ detector: detectorReturning(() => (++calls < 3 ? [] : [{ rawValue: '6001234567890' }, { rawValue: 'autre' }])) });
    const codes = [];

    const controls = await createScanner({ ...env, sleep }).start(env.video, (code) => codes.push(code));
    await wait(60);

    assert.deepEqual(codes, ['6001234567890']);
    assert.equal(env.video.muted, true);
    assert.equal(env.video.attrs.playsinline, '');

    controls.stop();

    assert.equal(env.stopped.tracks, 1);
    assert.equal(env.video.srcObject, null);
});

test('natif : seuls les formats pris en charge par le navigateur sont demandés', async () => {
    const env = fakeEnvironment({ detector: detectorReturning(() => [], ['ean_13', 'qr_code', 'aztec', 'pdf417']) });

    const controls = await createScanner({ ...env, sleep }).start(env.video, () => {});
    controls.stop();

    assert.deepEqual(detectorReturning.lastOptions.formats, ['ean_13', 'qr_code']);
});

test('natif : une erreur de détection passagère ne bloque pas la lecture', async () => {
    let calls = 0;
    const env = fakeEnvironment({
        detector: detectorReturning(() => {
            calls += 1;
            if (calls < 3) {
                throw new Error('image pas prête');
            }

            return [{ rawValue: 'OK' }];
        }),
    });
    const codes = [];

    await createScanner({ ...env, sleep }).start(env.video, (code) => codes.push(code));
    await wait(60);

    assert.deepEqual(codes, ['OK']);
});

test('natif : après l\'arrêt, plus aucun code n\'est transmis', async () => {
    const env = fakeEnvironment({ detector: detectorReturning(() => []) });
    const codes = [];

    const controls = await createScanner({ ...env, sleep }).start(env.video, (code) => codes.push(code));
    controls.stop();
    await wait(30);

    assert.deepEqual(codes, []);
});

function fakeFallback() {
    const state = { hints: null, stopped: false, callback: null };

    class Reader {
        constructor(hints) { state.hints = hints; }
        async decodeFromStream(stream, video, callback) {
            state.callback = callback;

            return { stop() { state.stopped = true; } };
        }
    }

    return { state, loadFallback: async () => ({ BrowserMultiFormatReader: Reader, hints: new Map([['hint', 1]]) }) };
}

test('repli : sans BarcodeDetector, la bibliothèque lit le flux et transmet le premier code', async () => {
    const env = fakeEnvironment();
    const { state, loadFallback } = fakeFallback();
    const codes = [];

    const controls = await createScanner({ ...env, sleep, loadFallback }).start(env.video, (code) => codes.push(code));

    assert.equal(state.hints.get('hint'), 1);

    state.callback(undefined);                         // image sans code
    state.callback({ getText: () => '6009876543210' });
    state.callback({ getText: () => 'deuxième' });     // ignoré : le premier code a mis fin à la lecture

    assert.deepEqual(codes, ['6009876543210']);

    controls.stop();

    assert.equal(state.stopped, true);
    assert.equal(env.stopped.tracks, 1);
});

test('repli : un détecteur natif qui ne connaît aucun de nos formats laisse la main à la bibliothèque', async () => {
    const env = fakeEnvironment({ detector: detectorReturning(() => [], ['aztec']) });
    const { state, loadFallback } = fakeFallback();

    await createScanner({ ...env, sleep, loadFallback }).start(env.video, () => {});

    assert.equal(state.callback !== null, true);
});

test('un échec au démarrage libère la caméra', async () => {
    const env = fakeEnvironment();
    env.video.play = async () => { throw new Error('lecture impossible'); };

    await assert.rejects(() => createScanner({ ...env, sleep }).start(env.video, () => {}), /lecture impossible/);

    assert.equal(env.stopped.tracks, 1);
});

test('un échec du chargement de la bibliothèque libère la caméra', async () => {
    const env = fakeEnvironment();
    const loadFallback = async () => { throw new Error('module introuvable'); };

    await assert.rejects(() => createScanner({ ...env, sleep, loadFallback }).start(env.video, () => {}), /module introuvable/);

    assert.equal(env.stopped.tracks, 1);
});