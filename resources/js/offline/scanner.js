import { SUPPORTED_FORMATS } from './scan.js';

const defaultSleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/** Chargé seulement quand le navigateur n'a pas BarcodeDetector : le Service Worker met ce morceau en cache. */
async function defaultLoadFallback() {
    const [{ BrowserMultiFormatReader }, { BarcodeFormat, DecodeHintType }] = await Promise.all([
        import('@zxing/browser'),
        import('@zxing/library'),
    ]);

    const formats = [
        BarcodeFormat.EAN_13, BarcodeFormat.EAN_8, BarcodeFormat.UPC_A, BarcodeFormat.UPC_E,
        BarcodeFormat.CODE_128, BarcodeFormat.CODE_39, BarcodeFormat.QR_CODE,
    ];

    return { BrowserMultiFormatReader, hints: new Map([[DecodeHintType.POSSIBLE_FORMATS, formats]]) };
}

/**
 * Lecteur de codes par la caméra. Les dépendances du navigateur sont injectables, pour être testées sans navigateur.
 * start() retourne { stop() } ; onCode reçoit le texte du premier code lu.
 */
export function createScanner({
    nav = globalThis.navigator,
    win = globalThis.window,
    sleep = defaultSleep,
    loadFallback = defaultLoadFallback,
} = {}) {
    async function startNative(video, onCode, stopStream) {
        const supported = await win.BarcodeDetector.getSupportedFormats();
        const formats = SUPPORTED_FORMATS.filter((format) => supported.includes(format));

        if (formats.length === 0) {
            return null;
        }

        const detector = new win.BarcodeDetector({ formats });
        let active = true;

        (async () => {
            while (active) {
                try {
                    const codes = await detector.detect(video);

                    if (active && codes.length > 0) {
                        active = false;
                        onCode(codes[0].rawValue);

                        return;
                    }
                } catch {
                    // L'image n'est pas encore prête : on réessaie.
                }

                await sleep(150);
            }
        })();

        return {
            stop() {
                active = false;
                stopStream();
                video.srcObject = null;
            },
        };
    }

    async function startFallback(video, stream, onCode, stopStream) {
        const { BrowserMultiFormatReader, hints } = await loadFallback();
        const reader = new BrowserMultiFormatReader(hints);
        let done = false;

        const controls = await reader.decodeFromStream(stream, video, (result) => {
            if (result && !done) {
                done = true;
                onCode(result.getText());
            }
        });

        return {
            stop() {
                done = true;
                controls.stop();
                stopStream();
                video.srcObject = null;
            },
        };
    }

    return {
        async start(video, onCode) {
            if (!nav?.mediaDevices?.getUserMedia) {
                const error = new Error('Contexte non sécurisé');
                error.name = 'InsecureContext';

                throw error;
            }

            const stream = await nav.mediaDevices.getUserMedia({
                video: { facingMode: { ideal: 'environment' } },
                audio: false,
            });
            const stopStream = () => stream.getTracks().forEach((track) => track.stop());

            try {
                video.srcObject = stream;
                video.muted = true;
                video.setAttribute('playsinline', '');
                await video.play();

                const native = typeof win?.BarcodeDetector === 'function'
                    ? await startNative(video, onCode, stopStream)
                    : null;

                return native ?? await startFallback(video, stream, onCode, stopStream);
            } catch (error) {
                stopStream();

                throw error;
            }
        },
    };
}