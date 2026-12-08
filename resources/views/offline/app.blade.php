<x-offline-layout>
    <div x-data="offlineApp()" x-cloak class="mx-auto max-w-3xl space-y-4 px-4 pb-10">
        {{-- Barre d'état --}}
        <header class="sticky top-0 z-10 -mx-4 bg-gray-800 px-4 pb-3 text-white"
            style="padding-top: max(0.75rem, env(safe-area-inset-top))">
            <div class="flex flex-wrap items-center justify-between gap-2">
                <h1 class="font-semibold">StockFlow</h1>
                <div class="flex flex-wrap items-center gap-2 text-xs">
                    <span class="rounded-full px-2 py-1"
                        :class="online ? 'bg-green-500/20 text-green-200' : 'bg-red-500/20 text-red-200'"
                        x-text="online ? 'En ligne' : 'Hors ligne'"></span>
                    <span class="text-gray-300" x-text="lastSyncLabel"></span>
                    <span x-show="openOperations > 0" class="rounded-full bg-amber-500/20 px-2 py-1 text-amber-200"
                        x-text="openOperations + ' opération(s) à traiter côté serveur'"></span>
                </div>
            </div>
        </header>

        <p x-show="! ready" class="text-sm text-gray-500">Chargement…</p>

        <div x-show="error" class="rounded-md bg-red-50 p-3 text-sm text-red-800" x-text="error"></div>
        <div x-show="message" class="rounded-md bg-green-50 p-3 text-sm text-green-800" x-text="message"></div>

        <div x-show="installPrompt" class="flex items-center justify-between rounded-md bg-white p-3 shadow-sm text-sm">
            <span>Installe StockFlow sur cet appareil pour l'ouvrir comme une application.</span>
            <button type="button" @click="install()"
                class="rounded-md bg-gray-800 px-3 py-1.5 text-white hover:bg-gray-700">Installer</button>
        </div>

        {{-- Appareil non enregistré --}}
        <template x-if="ready && ! device">
            <section class="space-y-3 rounded-lg bg-white p-5 shadow-sm">
                <h2 class="font-medium">Enregistrer cet appareil</h2>
                <p class="text-sm text-gray-600">
                    Une fois enregistré, cet appareil télécharge le catalogue et reste utilisable sans réseau.
                    Tu dois être connecté à ton compte pour l'enregistrer.
                </p>
                <input type="text" x-model="deviceName" maxlength="100" placeholder="Nom de l'appareil (ex. : Tablette du magasin)"
                    class="block w-full rounded-md border-gray-300 text-sm shadow-sm">
                <button type="button" @click="register()" :disabled="deviceName.trim() === ''"
                    class="rounded-md bg-gray-800 px-4 py-2 text-sm text-white hover:bg-gray-700 disabled:opacity-50">
                    Enregistrer et télécharger le catalogue
                </button>
                <p x-show="needsLogin" class="text-sm text-amber-700">
                    Tu n'es pas connecté.
                    <a href="/app/connect" class="font-medium underline">Se connecter</a>,
                    puis reviens ici.
                </p>
            </section>
        </template>

        {{-- Jeton expiré --}}
        <section x-show="device && tokenState === 'expired'" class="space-y-2 rounded-lg bg-amber-50 p-4 text-sm text-amber-900">
            <p>Le jeton de cet appareil a expiré. Tes données locales restent consultables.</p>
            <button type="button" @click="renew()"
                class="rounded-md bg-amber-600 px-3 py-1.5 text-white hover:bg-amber-700">Renouveler le jeton</button>
            <p x-show="needsLogin">
                Tu n'es pas connecté. <a href="/app/connect" class="font-medium underline">Se connecter</a>, puis reviens ici.
            </p>
        </section>

        {{-- Appareil révoqué --}}
        <section x-show="device && tokenState === 'revoked'" class="space-y-2 rounded-lg bg-red-50 p-4 text-sm text-red-900">
            <p>Cet appareil a été révoqué par un administrateur. Il ne peut plus se synchroniser.</p>
            <button type="button" @click="clearLocal()"
                class="rounded-md bg-red-600 px-3 py-1.5 text-white hover:bg-red-700">Effacer les données locales</button>
        </section>

        {{-- Application --}}
        <template x-if="ready && device">
            <div class="space-y-4">
                <div class="flex flex-wrap items-center justify-between gap-2">
                    <div class="text-sm text-gray-600">Appareil : <strong x-text="device.name"></strong></div>
                    <div class="flex gap-2 text-sm">
                        <button type="button" @click="syncNow()" :disabled="syncing || ! online"
                            class="rounded-md bg-gray-800 px-3 py-1.5 text-white hover:bg-gray-700 disabled:opacity-50"
                            x-text="syncing ? 'Synchronisation…' : 'Synchroniser'"></button>
                        <button type="button" @click="clearLocal()"
                            class="rounded-md bg-gray-200 px-3 py-1.5 text-gray-800 hover:bg-gray-300">Effacer les données locales</button>
                    </div>
                </div>

                <nav class="flex gap-2 text-sm">
                    <button type="button" @click="tab = 'catalog'"
                        :class="tab === 'catalog' ? 'bg-gray-800 text-white' : 'bg-gray-200 text-gray-700'"
                        class="rounded-full px-3 py-1">Catalogue</button>
                    <button type="button" @click="tab = 'alerts'"
                        :class="tab === 'alerts' ? 'bg-gray-800 text-white' : 'bg-gray-200 text-gray-700'"
                        class="rounded-full px-3 py-1">
                        Alertes
                        <span x-show="alertCount > 0" class="ml-1 rounded-full bg-red-500 px-1.5 text-xs text-white" x-text="alertCount"></span>
                    </button>
                </nav>

                {{-- Catalogue --}}
                <section x-show="tab === 'catalog'" class="space-y-3">
                    <input type="search" x-model.debounce.200ms="query" placeholder="Nom, référence ou code-barres"
                        class="block w-full rounded-md border-gray-300 text-sm shadow-sm">

                    <ul class="space-y-2">
                        <template x-for="product in results" :key="product.id">
                            <li class="rounded-lg bg-white p-4 shadow-sm">
                                <button type="button" class="flex w-full items-start justify-between gap-3 text-left"
                                    @click="toggle(product.id)">
                                    <div>
                                        <div class="font-medium text-gray-900" x-text="product.name"></div>
                                        <div class="text-xs text-gray-500">
                                            <span x-text="product.sku"></span> · <span x-text="categoryName(product.category_id)"></span>
                                        </div>
                                    </div>
                                    <div class="text-right">
                                        <div class="font-semibold" x-text="product.quantity + ' ' + product.unit"></div>
                                        <span x-show="level(product) === 'out'"
                                            class="rounded-full bg-red-100 px-2 py-0.5 text-xs text-red-800">Rupture</span>
                                        <span x-show="level(product) === 'low'"
                                            class="rounded-full bg-amber-100 px-2 py-0.5 text-xs text-amber-800">Stock faible</span>
                                    </div>
                                </button>

                                <div x-show="expanded === product.id" class="mt-3 space-y-1 border-t border-gray-100 pt-3 text-sm text-gray-700">
                                    <div>Seuil minimal : <span x-text="product.minimum_stock"></span></div>
                                    <div x-show="product.barcode">Code-barres : <span x-text="product.barcode"></span></div>
                                    <div x-show="! product.is_active" class="text-red-700">Produit désactivé</div>
                                    <div x-show="supplierName(product)">
                                        Fournisseur : <span x-text="supplierName(product)"></span>
                                        <span x-show="supplierPhone(product)">
                                            · <a :href="'tel:' + supplierPhone(product)" class="text-indigo-600 underline" x-text="supplierPhone(product)"></a>
                                        </span>
                                    </div>
                                    <template x-if="product.tracks_lots">
                                        <div>
                                            <div class="font-medium">Lots en stock</div>
                                            <p x-show="lotsOf(product).length === 0" class="text-gray-500">Aucun lot en stock.</p>
                                            <ul class="space-y-0.5">
                                                <template x-for="lot in lotsOf(product)" :key="lot.id">
                                                    <li>
                                                        <span x-text="lot.lot_number"></span> :
                                                        <span x-text="lot.quantity_remaining"></span>
                                                        <span x-show="lot.expires_at" class="text-gray-500"
                                                            x-text="'· ' + lotExpiry(lot)"></span>
                                                    </li>
                                                </template>
                                            </ul>
                                        </div>
                                    </template>
                                    <p class="text-xs text-gray-500">Stock de la dernière synchronisation.</p>
                                </div>
                            </li>
                        </template>
                    </ul>

                    <p x-show="results.length === 0" class="text-sm text-gray-500">Aucun produit trouvé.</p>
                </section>

                {{-- Alertes calculées localement --}}
                <section x-show="tab === 'alerts'" class="space-y-4">
                    <p x-show="alertCount === 0" class="rounded-lg bg-white p-4 text-sm text-gray-600 shadow-sm">
                        Aucune alerte : stocks et péremptions sont au vert.
                    </p>

                    <div x-show="alerts.out.length > 0" class="space-y-2 rounded-lg bg-white p-4 shadow-sm">
                        <h3 class="font-medium text-red-800">Ruptures</h3>
                        <ul class="space-y-1 text-sm">
                            <template x-for="product in alerts.out" :key="product.id">
                                <li><span x-text="product.name"></span> <span class="text-gray-500" x-text="'(' + product.sku + ')'"></span></li>
                            </template>
                        </ul>
                    </div>

                    <div x-show="alerts.low.length > 0" class="space-y-2 rounded-lg bg-white p-4 shadow-sm">
                        <h3 class="font-medium text-amber-800">Stock faible</h3>
                        <ul class="space-y-1 text-sm">
                            <template x-for="product in alerts.low" :key="product.id">
                                <li>
                                    <span x-text="product.name"></span>
                                    <span class="text-gray-500" x-text="': ' + product.quantity + ' / seuil ' + product.minimum_stock"></span>
                                </li>
                            </template>
                        </ul>
                    </div>

                    <div x-show="alerts.expired.length > 0" class="space-y-2 rounded-lg bg-white p-4 shadow-sm">
                        <h3 class="font-medium text-red-800">Lots expirés</h3>
                        <ul class="space-y-1 text-sm">
                            <template x-for="lot in alerts.expired" :key="lot.id">
                                <li>
                                    <span x-text="lot.product.name"></span>, lot <span x-text="lot.lot_number"></span> :
                                    <span x-text="lot.quantity_remaining"></span>
                                    <span class="text-gray-500" x-text="'· ' + expiryText(lot.days_left)"></span>
                                </li>
                            </template>
                        </ul>
                    </div>

                    <div x-show="alerts.expiring.length > 0" class="space-y-2 rounded-lg bg-white p-4 shadow-sm">
                        <h3 class="font-medium text-amber-800">Péremptions proches</h3>
                        <ul class="space-y-1 text-sm">
                            <template x-for="lot in alerts.expiring" :key="lot.id">
                                <li>
                                    <span x-text="lot.product.name"></span>, lot <span x-text="lot.lot_number"></span> :
                                    <span x-text="lot.quantity_remaining"></span>
                                    <span class="text-gray-500" x-text="'· ' + expiryText(lot.days_left)"></span>
                                </li>
                            </template>
                        </ul>
                    </div>
                </section>
            </div>
        </template>
    </div>
</x-offline-layout>