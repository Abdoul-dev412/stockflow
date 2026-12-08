import Alpine from 'alpinejs';
import { createApi } from './api.js';
import { computeAlerts, daysUntil, expiryLabel, searchProducts, stockLevel } from './catalog.js';
import { registerDevice, renewDevice } from './device.js';
import { relativeTime } from './format.js';
import { createStore } from './dexie-store.js';
import { SyncError, syncCatalog } from './sync.js';

const store = createStore();

// Catalogue en mémoire, hors de la réactivité d'Alpine : des milliers de lignes ne doivent pas être proxifiées.
const catalog = {
    products: [],
    lots: [],
    lotsByProduct: new Map(),
    categories: new Map(),
    suppliers: new Map(),
    settings: null,
};

const api = createApi({ getToken: async () => (await store.getMeta('device'))?.token ?? null });

Alpine.data('offlineApp', () => ({
    ready: false,
    online: navigator.onLine,
    tab: 'catalog',
    query: '',
    results: [],
    alerts: { out: [], low: [], expired: [], expiring: [] },
    expanded: null,
    device: null,
    deviceName: '',
    tokenState: 'ok', // ok | expired | revoked
    needsLogin: false,
    lastSyncAt: null,
    openOperations: 0,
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

        const [products, lots, categories, suppliers] = await Promise.all([
            store.all('products'), store.all('lots'), store.all('categories'), store.all('suppliers'),
        ]);

        catalog.products = products;
        catalog.lots = lots;
        catalog.categories = new Map(categories.map((category) => [category.id, category]));
        catalog.suppliers = new Map(suppliers.map((supplier) => [supplier.id, supplier]));
        catalog.settings = await store.getMeta('settings');
        catalog.lotsByProduct = new Map();

        for (const lot of lots) {
            catalog.lotsByProduct.set(lot.product_id, [...(catalog.lotsByProduct.get(lot.product_id) ?? []), lot]);
        }

        this.lastSyncAt = await store.getMeta('lastSyncAt');
        this.openOperations = (await store.openServerOperations()).length;

        this.refreshResults();
        this.refreshAlerts();
    },

    refreshResults() {
        this.results = searchProducts(catalog.products, this.query);
    },

    refreshAlerts() {
        this.alerts = computeAlerts(catalog.products, catalog.lots, {
            warningDays: catalog.settings?.expiry_warning_days ?? 15,
        });
    },

    async syncNow({ quiet = false } = {}) {
        if (!this.device || this.syncing) {
            return;
        }

        this.syncing = true;
        this.error = null;

        try {
            const result = await syncCatalog({ api, store });
            await this.loadLocal();
            this.tokenState = 'ok';

            if (!quiet) {
                this.message = result.full ? 'Catalogue téléchargé.' : 'Synchronisation terminée.';
            }
        } catch (error) {
            this.handleSyncError(error, quiet);
        } finally {
            this.syncing = false;
        }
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
                    this.error = 'Réseau indisponible : les données locales restent utilisables.';
                }
                break;
            case 'token_expired':
            case 'invalid_token':
                this.tokenState = 'expired';
                break;
            case 'device_revoked':
                this.tokenState = 'revoked';
                break;
            default:
                this.error = error.message;
        }
    },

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

    async clearLocal() {
        if (!confirm('Effacer toutes les données locales de cet appareil ? Il faudra le réenregistrer.')) {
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

    toggle(id) {
        this.expanded = this.expanded === id ? null : id;
    },

    level: (product) => stockLevel(product),
    categoryName: (id) => catalog.categories.get(id)?.name ?? '',
    supplierName: (product) => catalog.suppliers.get(product.supplier_id)?.name ?? '',
    supplierPhone: (product) => catalog.suppliers.get(product.supplier_id)?.phone ?? '',
    lotsOf: (product) => [...(catalog.lotsByProduct.get(product.id) ?? [])].sort((a, b) => (a.expires_at ?? '9999').localeCompare(b.expires_at ?? '9999')),
    lotExpiry: (lot) => expiryLabel(daysUntil(lot.expires_at)),
    expiryText: (daysLeft) => expiryLabel(daysLeft),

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