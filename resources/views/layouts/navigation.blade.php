@php
    $user = Auth::user();

    $canAudit = $user->can('viewAny', App\Models\AuditLog::class);
    $canUsers = $user->can('viewAny', App\Models\User::class);
    $canAnomalies = $user->can('viewAny', App\Models\Anomaly::class);
    $canAnalysis = $user->can('view-analysis');

    $stockActive = request()->routeIs('products.*', 'categories.*', 'suppliers.*', 'movements.*');
    $watchActive = request()->routeIs('alerts.*', 'expiries.*', 'replenishment.*', 'anomalies.*');
    $offlineActive = request()->routeIs('sync-operations.*', 'devices.*');
    $adminActive = request()->routeIs('audit.*', 'users.*');

    // Page courante dans un menu déroulant : légèrement mise en valeur.
    $current = fn (string ...$patterns) => request()->routeIs(...$patterns) ? 'bg-gray-50 font-semibold text-gray-900' : '';
@endphp

<nav x-data="{ open: false }" class="bg-white border-b border-gray-100">
    <!-- Primary Navigation Menu -->
    <div class="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        <div class="flex justify-between h-16">
            <div class="flex">
                <!-- Logo -->
                <div class="shrink-0 flex items-center">
                    <a href="{{ route('dashboard') }}">
                        <x-application-logo class="block h-9 w-auto fill-current text-gray-800" />
                    </a>
                </div>

                <!-- Navigation Links -->
                <div class="hidden space-x-8 sm:-my-px sm:ms-10 sm:flex">
                    <x-nav-link :href="route('dashboard')" :active="request()->routeIs('dashboard')">
                        Tableau de bord
                    </x-nav-link>

                    <x-nav-dropdown label="Stock" :active="$stockActive">
                        <x-dropdown-link :href="route('products.index')" :class="$current('products.*')">Produits</x-dropdown-link>
                        <x-dropdown-link :href="route('categories.index')" :class="$current('categories.*')">Catégories</x-dropdown-link>
                        <x-dropdown-link :href="route('suppliers.index')" :class="$current('suppliers.*')">Fournisseurs</x-dropdown-link>
                        <x-dropdown-link :href="route('movements.index')" :class="$current('movements.*')">Mouvements</x-dropdown-link>
                    </x-nav-dropdown>

                    <x-nav-dropdown label="Surveillance" :active="$watchActive">
                        <x-dropdown-link :href="route('alerts.index')" :class="$current('alerts.*')">Alertes</x-dropdown-link>
                        <x-dropdown-link :href="route('expiries.index')" :class="$current('expiries.*')">Péremptions</x-dropdown-link>
                        <x-dropdown-link :href="route('replenishment.index')" :class="$current('replenishment.*')">Réapprovisionnement</x-dropdown-link>
                        @if ($canAnomalies)
                            <x-dropdown-link :href="route('anomalies.index')" :class="$current('anomalies.*')">Anomalies</x-dropdown-link>
                        @endif
                    </x-nav-dropdown>

                    <x-nav-dropdown label="Hors ligne" :active="$offlineActive">
                        <x-dropdown-link :href="route('offline.app')">Mode hors ligne</x-dropdown-link>
                        <x-dropdown-link :href="route('sync-operations.index')" :class="$current('sync-operations.*')">Synchronisation</x-dropdown-link>
                        <x-dropdown-link :href="route('devices.index')" :class="$current('devices.*')">Appareils</x-dropdown-link>
                    </x-nav-dropdown>

                    @if ($canAnalysis)
                        <x-nav-link :href="route('analysis.valuation')" :active="request()->routeIs('analysis.*')">
                            Analyse
                        </x-nav-link>
                    @endif

                    @if ($canAudit || $canUsers)
                        <x-nav-dropdown label="Administration" :active="$adminActive">
                            @if ($canUsers)
                                <x-dropdown-link :href="route('users.index')" :class="$current('users.*')">Utilisateurs</x-dropdown-link>
                            @endif
                            @if ($canAudit)
                                <x-dropdown-link :href="route('audit.index')" :class="$current('audit.*')">Audit</x-dropdown-link>
                            @endif
                        </x-nav-dropdown>
                    @endif
                </div>
            </div>

            <!-- Settings Dropdown -->
            <div class="hidden sm:flex sm:items-center sm:ms-6">
                <x-dropdown align="right" width="48">
                    <x-slot name="trigger">
                        <button class="inline-flex items-center px-3 py-2 border border-transparent text-sm leading-4 font-medium rounded-md text-gray-500 bg-white hover:text-gray-700 focus:outline-none transition ease-in-out duration-150">
                            <div>{{ $user->name }}</div>

                            <div class="ms-1">
                                <svg class="fill-current h-4 w-4" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 20 20">
                                    <path fill-rule="evenodd" d="M5.293 7.293a1 1 0 011.414 0L10 10.586l3.293-3.293a1 1 0 111.414 1.414l-4 4a1 1 0 01-1.414 0l-4-4a1 1 0 010-1.414z" clip-rule="evenodd" />
                                </svg>
                            </div>
                        </button>
                    </x-slot>

                    <x-slot name="content">
                        <x-dropdown-link :href="route('profile.edit')">
                            Profil
                        </x-dropdown-link>

                        <!-- Authentication -->
                        <form method="POST" action="{{ route('logout') }}">
                            @csrf

                            <x-dropdown-link :href="route('logout')"
                                    onclick="event.preventDefault();
                                                this.closest('form').submit();">
                                Se déconnecter
                            </x-dropdown-link>
                        </form>
                    </x-slot>
                </x-dropdown>
            </div>

            <!-- Hamburger -->
            <div class="-me-2 flex items-center sm:hidden">
                <button @click="open = ! open" class="inline-flex items-center justify-center p-2 rounded-md text-gray-400 hover:text-gray-500 hover:bg-gray-100 focus:outline-none focus:bg-gray-100 focus:text-gray-500 transition duration-150 ease-in-out">
                    <svg class="h-6 w-6" stroke="currentColor" fill="none" viewBox="0 0 24 24">
                        <path :class="{'hidden': open, 'inline-flex': ! open }" class="inline-flex" stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M4 6h16M4 12h16M4 18h16" />
                        <path :class="{'hidden': ! open, 'inline-flex': open }" class="hidden" stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M6 18L18 6M6 6l12 12" />
                    </svg>
                </button>
            </div>
        </div>
    </div>

    <!-- Responsive Navigation Menu -->
    <div :class="{'block': open, 'hidden': ! open}" class="hidden sm:hidden">
        <div class="pt-2 pb-2 space-y-1">
            <x-responsive-nav-link :href="route('dashboard')" :active="request()->routeIs('dashboard')">
                Tableau de bord
            </x-responsive-nav-link>
        </div>

        <div class="border-t border-gray-200 pt-2 pb-2 space-y-1">
            <div class="px-4 pb-1 text-xs font-semibold uppercase tracking-wide text-gray-400">Stock</div>
            <x-responsive-nav-link :href="route('products.index')" :active="request()->routeIs('products.*')">Produits</x-responsive-nav-link>
            <x-responsive-nav-link :href="route('categories.index')" :active="request()->routeIs('categories.*')">Catégories</x-responsive-nav-link>
            <x-responsive-nav-link :href="route('suppliers.index')" :active="request()->routeIs('suppliers.*')">Fournisseurs</x-responsive-nav-link>
            <x-responsive-nav-link :href="route('movements.index')" :active="request()->routeIs('movements.*')">Mouvements</x-responsive-nav-link>
        </div>

        <div class="border-t border-gray-200 pt-2 pb-2 space-y-1">
            <div class="px-4 pb-1 text-xs font-semibold uppercase tracking-wide text-gray-400">Surveillance</div>
            <x-responsive-nav-link :href="route('alerts.index')" :active="request()->routeIs('alerts.*')">Alertes</x-responsive-nav-link>
            <x-responsive-nav-link :href="route('expiries.index')" :active="request()->routeIs('expiries.*')">Péremptions</x-responsive-nav-link>
            <x-responsive-nav-link :href="route('replenishment.index')" :active="request()->routeIs('replenishment.*')">Réapprovisionnement</x-responsive-nav-link>
            @if ($canAnomalies)
                <x-responsive-nav-link :href="route('anomalies.index')" :active="request()->routeIs('anomalies.*')">Anomalies</x-responsive-nav-link>
            @endif
        </div>

        <div class="border-t border-gray-200 pt-2 pb-2 space-y-1">
            <div class="px-4 pb-1 text-xs font-semibold uppercase tracking-wide text-gray-400">Hors ligne</div>
            <x-responsive-nav-link :href="route('offline.app')">Mode hors ligne</x-responsive-nav-link>
            <x-responsive-nav-link :href="route('sync-operations.index')" :active="request()->routeIs('sync-operations.*')">Synchronisation</x-responsive-nav-link>
            <x-responsive-nav-link :href="route('devices.index')" :active="request()->routeIs('devices.*')">Appareils</x-responsive-nav-link>
        </div>

        @if ($canAnalysis || $canAudit || $canUsers)
            <div class="border-t border-gray-200 pt-2 pb-2 space-y-1">
                <div class="px-4 pb-1 text-xs font-semibold uppercase tracking-wide text-gray-400">Administration</div>
                @if ($canAnalysis)
                    <x-responsive-nav-link :href="route('analysis.valuation')" :active="request()->routeIs('analysis.*')">Analyse</x-responsive-nav-link>
                @endif
                @if ($canUsers)
                    <x-responsive-nav-link :href="route('users.index')" :active="request()->routeIs('users.*')">Utilisateurs</x-responsive-nav-link>
                @endif
                @if ($canAudit)
                    <x-responsive-nav-link :href="route('audit.index')" :active="request()->routeIs('audit.*')">Audit</x-responsive-nav-link>
                @endif
            </div>
        @endif

        <!-- Responsive Settings Options -->
        <div class="pt-4 pb-1 border-t border-gray-200">
            <div class="px-4">
                <div class="font-medium text-base text-gray-800">{{ $user->name }}</div>
                <div class="font-medium text-sm text-gray-500">{{ $user->email }}</div>
            </div>

            <div class="mt-3 space-y-1">
                <x-responsive-nav-link :href="route('profile.edit')">
                    Profil
                </x-responsive-nav-link>

                <!-- Authentication -->
                <form method="POST" action="{{ route('logout') }}">
                    @csrf

                    <x-responsive-nav-link :href="route('logout')"
                            onclick="event.preventDefault();
                                        this.closest('form').submit();">
                        Se déconnecter
                    </x-responsive-nav-link>
                </form>
            </div>
        </div>
    </div>
</nav>