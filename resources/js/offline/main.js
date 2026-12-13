import Alpine from 'alpinejs';
import { createApi } from './api.js';
import { computeAlerts, daysUntil, expiryLabel, searchProducts, stockLevel } from './catalog.js';
import { registerDevice, renewDevice } from './device.js';
import { createStore } from './dexie-store.js';
import { withEstimates } from './estimate.js';
import { formatDateTime, relativeTime } from './format.js';
import { REASONS, buildOperation, uuidv4, validateOperation } from './outbox.js';
import { describeScanError, findProductByCode, normalizeCode } from './scan.js';
import { createScanner } from './scanner.js';
import { SyncError, syncAll } from './sync.js';

const store = createStore();
const cameraScanner = createScanner();
let scanControls = null;

// Catalogue en mémoire, hors de la réactivité d'Alpine : des milliers de lignes ne doivent pas être proxifiées.
const catalog = {
    view: [],
    lots: [],
    lotsByProduct: new Map(),
    categories: new Map(),
    suppliers: new Map(),
    settings: null,
};

const api = createApi({ getToken: async () => (await store.getMeta('device'))?.token ?? null });

const STATUS_LABELS = {
    pending: "En attente d'envoi",
    applied: 'Appliquée',
    conflict: 'Conflit',
    pending_validation: 'Inventaire à valider',
    rejected: 'Rejetée',
};
const TYPE_LABELS = { entry: 'Entrée', exit: 'Sortie', adjustment: 'Inventaire' };
const REASON_LABELS = Object.fromEntries(Object.values(REASONS).flat());

Alpine.data('offlineApp', () => ({
    ready: false,
    online: navigator.onLine,
    tab: 'catalog',
    query: '',
    results: [],
    alerts: { out: [], low: [], expired: [], expiring: [] },
    operations: [],
    pendingCount: 0,
    attentionCount: 0,
    expanded: null,
    form: null,
    scanner: { open: false, status: '', error: null, manual: '' },
    device: null,
    deviceName: '',
    tokenState: 'ok', // ok | expired | revoked
    needsLogin: false,
    lastSyncAt: null,
    syncing: false,
    message: null,
    error: null,
    installPrompt: null,
    now: Date.now(),

    async init() {
        window.addEventListener('online', () => {
            this.online = true;
            this.syncNow({ quiet: true });
        });
        window.addEventListener('offline', () => {
            this.online = false;
        });
        window.addEventListener('beforeinstallprompt', (event) => {
            event.preventDefault();
            this.installPrompt = event;
        });

        setInterval(() => {
            this.now = Date.now();
        }, 30_000);

        // Nouvel essai chaque minute tant que des opérations attendent (réseau instable, serveur indisponible).
        setInterval(() => {
            if (this.online && this.device && this.pendingCount > 0 && this.tokenState === 'ok') {
                this.syncNow({ quiet: true });
            }
        }, 60_000);

        this.$watch('query', () => this.refreshResults());

        try {
            await this.loadLocal();
        } catch (error) {
            console.error(error);
            this.error = 'Le stockage local est indisponible (navigation privée ?). Le mode hors ligne ne fonctionnera pas.';
        }

        this.ready = true;

        if (this.device && this.online) {
            await this.syncNow({ quiet: true });
        }
    },

    async loadLocal() {
        const meta = await store.getMeta('device');
        this.device = meta ? { id: meta.id, name: meta.name, expires_at: meta.expires_at } : null;

        const [products, lots, categories, suppliers, operations] = await Promise.all([
            store.all('products'), store.all('lots'), store.all('categories'), store.all('suppliers'), store.allOperations(),
        ]);

        this.lastSyncAt = await store.getMeta('lastSyncAt');

        catalog.view = withEstimates(products, operations, this.lastSyncAt);
        catalog.lots = lots;
        catalog.categories = new Map(categories.map((category) => [category.id, category]));
        catalog.suppliers = new Map(suppliers.map((supplier) => [supplier.id, supplier]));
        catalog.settings = await store.getMeta('settings');
        catalog.lotsByProduct = new Map();

        for (const lot of lots) {
            catalog.lotsByProduct.set(lot.product_id, [...(catalog.lotsByProduct.get(lot.product_id) ?? []), lot]);
        }

        this.operations = operations;
        this.pendingCount = operations.filter((operation) => operation.status === 'pending').length;
        this.attentionCount = operations.filter((operation) => ['conflict', 'pending_validation'].includes(operation.status)).length;

        this.refreshResults();
        this.refreshAlerts();
    },

    refreshResults() {
        this.results = searchProducts(catalog.view, this.query);
    },

    refreshAlerts() {
        this.alerts = computeAlerts(catalog.view, catalog.lots, {
            warningDays: catalog.settings?.expiry_warning_days ?? 15,
        });
    },

    // ------------------------------------------------------------------ Synchronisation

    async syncNow({ quiet = false } = {}) {
        if (!this.device || this.syncing) {
            return;
        }

        this.syncing = true;
        this.error = null;

        try {
            const { push, catalog: pulled } = await syncAll({ api, store });

            await this.loadLocal();

            if (push.blocked === 'device_revoked') {
                this.tokenState = 'revoked';

                return;
            }

            if (push.blocked === 'user_inactive') {
                this.error = 'Compte désactivé : tes opérations ont été rejetées.';

                return;
            }

            this.tokenState = 'ok';

            if (!quiet || push.sent > 0) {
                this.message = this.summaryMessage(push, pulled);
            }
        } catch (error) {
            this.handleSyncError(error, quiet);
            await this.loadLocal().catch(() => {});
        } finally {
            this.syncing = false;
        }
    },

    summaryMessage(push, pulled) {
        const parts = [];

        if (push.applied > 0) {
            parts.push(`${push.applied} opération(s) appliquée(s)`);
        }

        if (push.conflict > 0) {
            parts.push(`${push.conflict} en conflit (à résoudre dans l'application en ligne, écran Synchronisation)`);
        }

        if (push.pending_validation > 0) {
            parts.push(`${push.pending_validation} inventaire(s) à valider par un administrateur`);
        }

        if (push.rejected > 0) {
            parts.push(`${push.rejected} rejetée(s)`);
        }

        if (push.retry > 0) {
            parts.push(`${push.retry} à renvoyer plus tard`);
        }

        if (parts.length > 0) {
            return parts.join(' ; ') + '.';
        }

        return pulled?.full ? 'Catalogue téléchargé.' : 'Synchronisation terminée.';
    },

    handleSyncError(error, quiet) {
        if (!(error instanceof SyncError)) {
            console.error(error);
            this.error = 'Erreur inattendue pendant la synchronisation.';

            return;
        }

        switch (error.code) {
            case 'offline':
                if (!quiet) {
                    this.error = this.pendingCount > 0
                        ? `Réseau indisponible : ${this.pendingCount} opération(s) restent en attente sur cet appareil.`
                        : 'Réseau indisponible : les données locales restent utilisables.';
                }
                break;
            case 'token_expired':
            case 'invalid_token':
                this.tokenState = 'expired';
                break;
            case 'too_many_requests':
                if (!quiet) {
                    this.error = error.message;
                }
                break;
            case 'device_revoked':
                this.tokenState = 'revoked';
                break;
            default:
                this.error = error.message;
        }
    },

    // ------------------------------------------------------------------ Appareil

    async register() {
        this.error = null;
        this.message = null;
        this.needsLogin = false;

        try {
            const { device, token } = await registerDevice({ name: this.deviceName.trim() });

            await store.setMeta('device', { id: device.id, name: device.name, expires_at: device.expires_at, token });
            await this.loadLocal();
            await this.syncNow();
        } catch (error) {
            if (error instanceof SyncError && error.code === 'login_required') {
                this.needsLogin = true;
            } else {
                this.error = error.message ?? 'Enregistrement impossible.';
            }
        }
    },

    async renew() {
        this.error = null;
        this.needsLogin = false;

        try {
            const { token, expires_at: expiresAt } = await renewDevice({ id: this.device.id });
            const meta = await store.getMeta('device');

            await store.setMeta('device', { ...meta, token, expires_at: expiresAt });
            this.tokenState = 'ok';
            await this.loadLocal();
            await this.syncNow();
        } catch (error) {
            if (error instanceof SyncError && error.code === 'login_required') {
                this.needsLogin = true;
            } else {
                this.error = error.message ?? 'Renouvellement impossible.';
            }
        }
    },

    /** Les opérations non envoyées seraient perdues : la confirmation le dit en toutes lettres. */
    async clearLocal() {
        const unsent = this.pendingCount;

        const confirmed = unsent > 0
            ? confirm(`ATTENTION : ${unsent} opération(s) n'ont pas encore été envoyées au serveur. `
                + 'Les effacer les PERD définitivement. Continuer quand même ?')
            : confirm('Effacer toutes les données locales de cet appareil ? Il faudra le réenregistrer.');

        if (!confirmed) {
            return;
        }

        await store.clearAll();
        this.tokenState = 'ok';
        this.message = 'Données locales effacées.';
        await this.loadLocal();
    },

    async install() {
        if (!this.installPrompt) {
            return;
        }

        this.installPrompt.prompt();
        await this.installPrompt.userChoice;
        this.installPrompt = null;
    },

    // ------------------------------------------------------------------ Scan de codes-barres

    async openScanner() {
        this.error = null;
        this.message = null;
        this.scanner = { open: true, status: 'Démarrage de la caméra…', error: null, manual: '' };

        await this.$nextTick();

        try {
            scanControls = await cameraScanner.start(this.$refs.scanVideo, (code) => this.handleScanned(code));

            // La fenêtre a pu être fermée pendant le démarrage : on libère aussitôt la caméra.
            if (!this.scanner.open) {
                scanControls.stop();
                scanControls = null;

                return;
            }

            this.scanner.status = 'Place le code-barres devant la caméra.';
        } catch (error) {
            this.scanner.status = '';
            this.scanner.error = describeScanError(error);
        }
    },

    closeScanner() {
        scanControls?.stop();
        scanControls = null;
        this.scanner.open = false;
    },

    handleScanned(code) {
        this.closeScanner();
        this.applyCode(code);
    },

    submitManualCode() {
        const code = normalizeCode(this.scanner.manual);

        if (code === '') {
            return;
        }

        this.closeScanner();
        this.applyCode(code);
    },

    /** Un code lu (ou saisi) lance la recherche et ouvre le produit s'il existe. */
    applyCode(raw) {
        const code = normalizeCode(raw);
        const product = findProductByCode(catalog.view, code);

        this.tab = 'catalog';
        this.query = code;
        this.refreshResults();

        if (product) {
            this.expanded = product.id;
            this.error = null;
            this.message = `Produit trouvé : ${product.name}`;
        } else {
            this.message = null;
            this.error = `Aucun produit ne correspond au code ${code}.`;
        }
    },

    // ------------------------------------------------------------------ Saisie hors ligne

    openForm(type, product) {
        this.form = {
            type,
            product,
            quantity: '',
            countedQuantity: '',
            reasonCode: type === 'entry' ? 'reception' : (type === 'exit' ? 'sale' : ''),
            comment: '',
            lotNumber: '',
            expiresAt: '',
            lotId: '',
            submitted: false,
        };
    },

    closeForm() {
        this.form = null;
    },

    get check() {
        if (!this.form) {
            return { errors: [], warnings: [] };
        }

        return validateOperation(this.form, this.form.product, {
            today: new Date(),
            estimatedQuantity: this.form.product.quantity,
        });
    },

    get knownLot() {
        if (!this.form || this.form.type !== 'entry') {
            return null;
        }

        const number = String(this.form.lotNumber).trim().toUpperCase();

        return number === '' ? null : (this.lotsOf(this.form.product).find((lot) => lot.lot_number === number) ?? null);
    },

    syncKnownLot() {
        if (this.knownLot) {
            this.form.expiresAt = this.knownLot.expires_at ?? '';
        }
    },

    async submitForm() {
        this.form.submitted = true;

        if (this.check.errors.length > 0) {
            return;
        }

        const operation = buildOperation(this.form, this.form.product, { uuid: uuidv4(), now: new Date() });

        await store.addOperation(operation);
        this.closeForm();
        await this.loadLocal();

        this.error = null;
        this.message = this.online
            ? 'Opération enregistrée sur l\'appareil : envoi en cours.'
            : 'Opération enregistrée sur l\'appareil. Elle sera envoyée dès le retour du réseau.';

        if (this.online && this.tokenState === 'ok') {
            this.syncNow({ quiet: true });
        }
    },

    /** Annulable seulement si elle n'a jamais été envoyée : sinon le serveur l'a peut-être déjà appliquée. */
    canCancel: (operation) => operation.status === 'pending' && (operation.attempts ?? 0) === 0,

    async cancelOperation(operation) {
        if (!this.canCancel(operation) || !confirm('Annuler cette opération ? Elle n\'a pas encore été envoyée.')) {
            return;
        }

        await store.deleteOperation(operation.uuid);
        await this.loadLocal();
        this.message = 'Opération annulée.';
    },

    // ------------------------------------------------------------------ Affichage

    toggle(id) {
        this.expanded = this.expanded === id ? null : id;
    },

    level: (product) => stockLevel(product),
    categoryName: (id) => catalog.categories.get(id)?.name ?? '',
    supplierName: (product) => catalog.suppliers.get(product.supplier_id)?.name ?? '',
    supplierPhone: (product) => catalog.suppliers.get(product.supplier_id)?.phone ?? '',
    lotsOf: (product) => [...(catalog.lotsByProduct.get(product.id) ?? [])]
        .sort((a, b) => (a.expires_at ?? '9999').localeCompare(b.expires_at ?? '9999')),
    lotExpiry: (lot) => expiryLabel(daysUntil(lot.expires_at)),
    expiryText: (daysLeft) => expiryLabel(daysLeft),
    reasonOptions: (type) => REASONS[type] ?? [],
    statusLabel: (status) => STATUS_LABELS[status] ?? status,
    typeLabel: (type) => TYPE_LABELS[type] ?? type,
    date: (iso) => formatDateTime(iso),

    operationSummary(operation) {
        if (operation.type === 'adjustment') {
            return `comptage : ${operation.counted_quantity} ${operation.unit ?? ''}`.trim();
        }

        const reason = REASON_LABELS[operation.reason_code] ?? '';

        return `${operation.quantity} ${operation.unit ?? ''} · ${reason}`.trim();
    },

    get alertCount() {
        return this.alerts.out.length + this.alerts.low.length + this.alerts.expired.length + this.alerts.expiring.length;
    },

    get lastSyncLabel() {
        return this.lastSyncAt ? `Synchronisé ${relativeTime(this.lastSyncAt, this.now)}` : 'Jamais synchronisé';
    },
}));

window.Alpine = Alpine;
Alpine.start();

// Le Service Worker n'est enregistré que sur la version compilée : jamais avec le serveur de développement.
if ('serviceWorker' in navigator && import.meta.env.PROD) {
    window.addEventListener('load', () => {
        navigator.serviceWorker.register('/sw.js').catch((error) => {
            console.warn('Service Worker non enregistré :', error);
        });
    });
}