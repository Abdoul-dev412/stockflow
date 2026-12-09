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
                    <span x-show="pendingCount > 0" class="rounded-full bg-amber-500/20 px-2 py-1 text-amber-200"
                        x-text="pendingCount + ' à envoyer'"></span>
                    <span x-show="attentionCount > 0" class="rounded-full bg-red-500/20 px-2 py-1 text-red-200"
                        x-text="attentionCount + ' à traiter'"></span>
                    <span class="text-gray-300" x-text="lastSyncLabel"></span>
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
            <p>Le jeton de cet appareil a expiré. Tes données et tes opérations en attente sont conservées.</p>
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
                        <button type="button" data-testid="sync-button" @click="syncNow()" :disabled="syncing || ! online"
                            class="rounded-md bg-gray-800 px-3 py-1.5 text-white hover:bg-gray-700 disabled:opacity-50"
                            x-text="syncing ? 'Synchronisation…' : 'Synchroniser'"></button>
                        <button type="button" data-testid="clear-local" @click="clearLocal()"
                            class="rounded-md bg-gray-200 px-3 py-1.5 text-gray-800 hover:bg-gray-300">Effacer les données locales</button>
                    </div>
                </div>

                <nav class="flex gap-2 text-sm">
                    <button type="button" @click="tab = 'catalog'"
                        :class="tab === 'catalog' ? 'bg-gray-800 text-white' : 'bg-gray-200 text-gray-700'"
                        class="rounded-full px-3 py-1">Catalogue</button>
                    <button type="button" @click="tab = 'operations'"
                        :class="tab === 'operations' ? 'bg-gray-800 text-white' : 'bg-gray-200 text-gray-700'"
                        class="rounded-full px-3 py-1">
                        Opérations
                        <span x-show="pendingCount + attentionCount > 0" class="ml-1 rounded-full bg-amber-500 px-1.5 text-xs text-white"
                            x-text="pendingCount + attentionCount"></span>
                    </button>
                    <button type="button" @click="tab = 'alerts'"
                        :class="tab === 'alerts' ? 'bg-gray-800 text-white' : 'bg-gray-200 text-gray-700'"
                        class="rounded-full px-3 py-1">
                        Alertes
                        <span x-show="alertCount > 0" class="ml-1 rounded-full bg-red-500 px-1.5 text-xs text-white" x-text="alertCount"></span>
                    </button>
                </nav>

                {{-- Catalogue --}}
                <section x-show="tab === 'catalog'" data-testid="catalog" class="space-y-3">
                    <div class="flex gap-2">
                        <input type="search" x-model.debounce.200ms="query" placeholder="Nom, référence ou code-barres"
                            class="block w-full rounded-md border-gray-300 text-sm shadow-sm">
                        <button type="button" data-testid="open-scanner" @click="openScanner()"
                            class="shrink-0 rounded-md bg-gray-800 px-3 py-2 text-sm text-white hover:bg-gray-700">Scanner</button>
                    </div>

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
                                        <div class="font-semibold">
                                            <span x-text="product.quantity + ' ' + product.unit"></span>
                                            <span x-show="product.estimated" class="text-xs font-normal text-amber-700">estimé</span>
                                        </div>
                                        <span x-show="level(product) === 'out'"
                                            class="rounded-full bg-red-100 px-2 py-0.5 text-xs text-red-800">Rupture</span>
                                        <span x-show="level(product) === 'low'"
                                            class="rounded-full bg-amber-100 px-2 py-0.5 text-xs text-amber-800">Stock faible</span>
                                    </div>
                                </button>

                                <div x-show="expanded === product.id" class="mt-3 space-y-2 border-t border-gray-100 pt-3 text-sm text-gray-700">
                                    <div>Seuil minimal : <span x-text="product.minimum_stock"></span></div>
                                    <div x-show="product.barcode">Code-barres : <span x-text="product.barcode"></span></div>
                                    <div x-show="! product.is_active" class="text-red-700">Produit désactivé</div>
                                    <div x-show="product.estimated" class="text-amber-700">
                                        Stock estimé : dernier stock connu (<span x-text="product.server_quantity"></span>)
                                        modifié par les opérations en attente.
                                        <span x-show="product.estimate_risk">Une sortie dépasse le stock : conflit probable.</span>
                                    </div>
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

                                    <div class="flex flex-wrap gap-2 pt-1" x-show="product.is_active">
                                        <button type="button" @click="openForm('entry', product)"
                                            class="rounded-md bg-green-600 px-3 py-1.5 text-white hover:bg-green-700">Entrée</button>
                                        <button type="button" @click="openForm('exit', product)"
                                            class="rounded-md bg-orange-600 px-3 py-1.5 text-white hover:bg-orange-700">Sortie</button>
                                        <button type="button" @click="openForm('adjustment', product)"
                                            class="rounded-md bg-blue-600 px-3 py-1.5 text-white hover:bg-blue-700">Inventaire</button>
                                    </div>
                                    <p class="text-xs text-gray-500">Stock de la dernière synchronisation, ajusté des opérations en attente.</p>
                                </div>
                            </li>
                        </template>
                    </ul>

                    <p x-show="results.length === 0" class="text-sm text-gray-500">Aucun produit trouvé.</p>
                </section>

                {{-- Opérations --}}
                <section x-show="tab === 'operations'" data-testid="operations" class="space-y-3">
                    <p x-show="operations.length === 0" class="rounded-lg bg-white p-4 text-sm text-gray-600 shadow-sm">
                        Aucune opération. Ouvre un produit du catalogue pour enregistrer une entrée, une sortie ou un inventaire,
                        même sans réseau.
                    </p>

                    <ul class="space-y-2">
                        <template x-for="operation in operations" :key="operation.uuid">
                            <li data-testid="operation-row" class="space-y-2 rounded-lg bg-white p-4 shadow-sm">
                                <div class="flex flex-wrap items-center gap-2">
                                    <span class="rounded-full px-2 py-0.5 text-xs"
                                        :class="{
                                            'bg-amber-100 text-amber-800': operation.status === 'pending',
                                            'bg-green-100 text-green-800': operation.status === 'applied',
                                            'bg-red-100 text-red-800': operation.status === 'conflict',
                                            'bg-blue-100 text-blue-800': operation.status === 'pending_validation',
                                            'bg-gray-200 text-gray-700': operation.status === 'rejected',
                                        }" x-text="statusLabel(operation.status)"></span>
                                    <span class="text-sm font-medium" x-text="typeLabel(operation.type)"></span>
                                    <span class="text-sm" x-text="operation.product_name"></span>
                                    <span class="text-xs text-gray-500" x-text="operation.product_sku"></span>
                                </div>
                                <div class="text-sm text-gray-700" x-text="operationSummary(operation)"></div>
                                <div class="text-xs text-gray-500" x-text="'Saisie le ' + date(operation.occurred_at)"></div>
                                <p x-show="operation.reason" class="text-sm text-gray-600" x-text="operation.reason"></p>
                                <template x-for="note in operation.notes ?? []" :key="note">
                                    <p class="text-xs text-gray-500" x-text="note"></p>
                                </template>
                                <p x-show="operation.status === 'conflict'" class="text-xs text-red-700">
                                    Résous ce conflit dans l'application en ligne (écran Synchronisation), puis synchronise cet appareil.
                                </p>
                                <p x-show="operation.status === 'pending_validation'" class="text-xs text-blue-700">
                                    Un administrateur doit valider ton inventaire.
                                </p>
                                <p x-show="operation.lastError" class="text-xs text-amber-700" x-text="operation.lastError"></p>
                                <button type="button" x-show="canCancel(operation)" @click="cancelOperation(operation)"
                                    class="text-sm text-red-600 hover:underline">Annuler</button>
                            </li>
                        </template>
                    </ul>
                </section>

                {{-- Alertes calculées localement --}}
                <section x-show="tab === 'alerts'" data-testid="alerts" class="space-y-4">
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

        {{-- Formulaire de saisie --}}
        <template x-if="form">
            <div class="fixed inset-0 z-20 flex items-end justify-center bg-black/40 sm:items-center"
                @keydown.escape.window="closeForm()">
                <div class="max-h-full w-full max-w-md space-y-3 overflow-y-auto rounded-t-xl bg-white p-5 shadow-xl sm:rounded-xl">
                    <h2 class="font-medium text-gray-900">
                        <span x-text="typeLabel(form.type)"></span> :
                        <span x-text="form.product.name"></span>
                    </h2>
                    <p class="text-sm text-gray-600">
                        Stock <span x-text="form.product.estimated ? 'estimé' : 'actuel'"></span> :
                        <strong x-text="form.product.quantity + ' ' + form.product.unit"></strong>
                    </p>

                    {{-- Entrée et sortie --}}
                    <template x-if="form.type !== 'adjustment'">
                        <div class="space-y-3">
                            <template x-if="form.type === 'entry' && form.product.tracks_lots">
                                <div class="grid gap-3 sm:grid-cols-2">
                                    <div>
                                        <label class="text-sm text-gray-700">Numéro de lot</label>
                                        <input type="text" data-testid="form-lot-number" x-model="form.lotNumber" @input="syncKnownLot()"
                                            maxlength="64" list="known-lots"
                                            class="mt-1 block w-full rounded-md border-gray-300 text-sm uppercase shadow-sm">
                                        <datalist id="known-lots">
                                            <template x-for="lot in lotsOf(form.product)" :key="lot.id">
                                                <option :value="lot.lot_number"></option>
                                            </template>
                                        </datalist>
                                        <p x-show="knownLot" class="mt-1 text-xs text-gray-500">Ce lot existe déjà : l'entrée le complète.</p>
                                    </div>
                                    <div>
                                        <label class="text-sm text-gray-700"
                                            x-text="form.product.is_perishable ? 'Date de péremption' : 'Date de péremption (facultative)'"></label>
                                        <input type="date" data-testid="form-expires" x-model="form.expiresAt" :readonly="knownLot !== null"
                                            class="mt-1 block w-full rounded-md border-gray-300 text-sm shadow-sm">
                                    </div>
                                </div>
                            </template>

                            <div>
                                <label class="text-sm text-gray-700">Quantité</label>
                                <input type="number" data-testid="form-quantity" min="1" step="1" inputmode="numeric" x-model="form.quantity"
                                    class="mt-1 block w-full rounded-md border-gray-300 text-sm shadow-sm">
                            </div>

                            <div>
                                <label class="text-sm text-gray-700">Motif</label>
                                <select data-testid="form-reason" x-model="form.reasonCode"
                                    class="mt-1 block w-full rounded-md border-gray-300 text-sm shadow-sm">
                                    <template x-for="option in reasonOptions(form.type)" :key="option[0]">
                                        <option :value="option[0]" x-text="option[1]"></option>
                                    </template>
                                </select>
                            </div>

                            <template x-if="form.type === 'exit' && form.product.tracks_lots">
                                <div>
                                    <label class="text-sm text-gray-700">Lot (facultatif)</label>
                                    <select data-testid="form-lot" x-model="form.lotId"
                                        class="mt-1 block w-full rounded-md border-gray-300 text-sm shadow-sm">
                                        <option value="">Automatique : le lot qui expire en premier</option>
                                        <template x-for="lot in lotsOf(form.product)" :key="lot.id">
                                            <option :value="lot.id" x-text="lot.lot_number + ' (' + lot.quantity_remaining + ')'"></option>
                                        </template>
                                    </select>
                                </div>
                            </template>
                        </div>
                    </template>

                    {{-- Inventaire --}}
                    <template x-if="form.type === 'adjustment'">
                        <div class="space-y-3">
                            <template x-if="form.product.tracks_lots">
                                <div>
                                    <label class="text-sm text-gray-700">Lot compté</label>
                                    <select data-testid="form-adjust-lot" x-model="form.lotId"
                                        class="mt-1 block w-full rounded-md border-gray-300 text-sm shadow-sm">
                                        <option value="">Choisir un lot…</option>
                                        <template x-for="lot in lotsOf(form.product)" :key="lot.id">
                                            <option :value="lot.id" x-text="lot.lot_number + ' (' + lot.quantity_remaining + ' en stock)'"></option>
                                        </template>
                                    </select>
                                </div>
                            </template>
                            <div>
                                <label class="text-sm text-gray-700">Quantité constatée</label>
                                <input type="number" data-testid="form-counted" min="0" step="1" inputmode="numeric"
                                    x-model="form.countedQuantity"
                                    class="mt-1 block w-full rounded-md border-gray-300 text-sm shadow-sm">
                            </div>
                            <p class="text-xs text-blue-700">
                                Un inventaire n'est jamais appliqué automatiquement : un administrateur le valide après la synchronisation.
                            </p>
                        </div>
                    </template>

                    <div>
                        <label class="text-sm text-gray-700"
                            x-text="form.type === 'adjustment' ? 'Justification (obligatoire)' : 'Commentaire (obligatoire pour le motif « Autre »)'"></label>
                        <textarea data-testid="form-comment" x-model="form.comment" rows="2" maxlength="500"
                            class="mt-1 block w-full rounded-md border-gray-300 text-sm shadow-sm"></textarea>
                    </div>

                    <ul x-show="check.warnings.length > 0" class="space-y-1 rounded-md bg-amber-50 p-3 text-sm text-amber-900">
                        <template x-for="warning in check.warnings" :key="warning"><li x-text="warning"></li></template>
                    </ul>
                    <ul x-show="form.submitted && check.errors.length > 0" class="space-y-1 rounded-md bg-red-50 p-3 text-sm text-red-800">
                        <template x-for="error in check.errors" :key="error"><li x-text="error"></li></template>
                    </ul>

                    <div class="flex justify-end gap-2 pt-1">
                        <button type="button" data-testid="form-cancel" @click="closeForm()"
                            class="rounded-md bg-gray-200 px-4 py-2 text-sm text-gray-800 hover:bg-gray-300">Annuler</button>
                        <button type="button" data-testid="form-submit" @click="submitForm()"
                            class="rounded-md bg-gray-800 px-4 py-2 text-sm text-white hover:bg-gray-700">Enregistrer</button>
                    </div>
                </div>
            </div>
        </template>

        {{-- Scan d'un code-barres --}}
        <template x-if="scanner.open">
            <div data-testid="scan-modal" class="fixed inset-0 z-30 flex items-end justify-center bg-black/60 sm:items-center"
                @keydown.escape.window="closeScanner()">
                <div class="w-full max-w-md space-y-3 rounded-t-xl bg-white p-5 shadow-xl sm:rounded-xl">
                    <h2 class="font-medium text-gray-900">Scanner un code-barres</h2>

                    <video x-ref="scanVideo" data-testid="scan-video" playsinline muted autoplay
                        class="aspect-video w-full rounded-md bg-black object-cover"></video>

                    <p data-testid="scan-status" x-show="scanner.status" class="text-sm text-gray-600" x-text="scanner.status"></p>
                    <p data-testid="scan-error" x-show="scanner.error" class="rounded-md bg-red-50 p-3 text-sm text-red-800"
                        x-text="scanner.error"></p>

                    <div class="flex gap-2">
                        <input type="text" data-testid="scan-manual" x-model="scanner.manual" @keydown.enter.prevent="submitManualCode()"
                            placeholder="Ou saisis le code à la main"
                            class="block w-full rounded-md border-gray-300 text-sm shadow-sm">
                        <button type="button" data-testid="scan-manual-submit" @click="submitManualCode()"
                            class="shrink-0 rounded-md bg-gray-800 px-3 py-2 text-sm text-white hover:bg-gray-700">Rechercher</button>
                    </div>

                    <div class="text-right">
                        <button type="button" data-testid="scan-close" @click="closeScanner()"
                            class="rounded-md bg-gray-200 px-4 py-2 text-sm text-gray-800 hover:bg-gray-300">Fermer</button>
                    </div>
                </div>
            </div>
        </template>
    </div>
</x-offline-layout>