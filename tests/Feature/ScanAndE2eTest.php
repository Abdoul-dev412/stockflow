<?php

use App\Models\Product;
use App\Models\StockLot;
use App\Models\User;
use Database\Seeders\E2eSeeder;

test("l'enveloppe hors ligne propose le scan par caméra et la saisie manuelle du code", function () {
    $this->get('/app')
        ->assertOk()
        ->assertSee('openScanner()', false)
        ->assertSee('data-testid="open-scanner"', false)
        ->assertSee('data-testid="scan-manual"', false)
        ->assertSee('Scanner un code-barres');
});

test("la caméra n'est pas bloquée par la politique de permissions", function () {
    $policy = (string) $this->get('/app')->headers->get('Permissions-Policy');

    expect(str_contains($policy, 'camera=()'))->toBeFalse();
});

test('le Service Worker précharge aussi les modules chargés à la demande', function () {
    $worker = file_get_contents(public_path('sw.js'));

    expect($worker)
        ->toContain("const VERSION = 'v3'")
        ->toContain('/build/manifest.json')
        ->toContain('dynamicImports')
        ->toContain('resources/js/offline/main.js')
        // Les garde-fous du jour 22 sont toujours là.
        ->toContain("startsWith('/sync/')")
        ->toContain("request.method !== 'GET'")
        ->toContain("request.mode === 'navigate'");
});

test('les outils de scan et de tests de bout en bout sont déclarés dans le projet', function () {
    $package = json_decode(file_get_contents(base_path('package.json')), true, flags: JSON_THROW_ON_ERROR);

    expect($package['dependencies'] ?? [])->toHaveKey('@zxing/browser')->toHaveKey('@zxing/library')->toHaveKey('dexie')
        ->and($package['devDependencies'] ?? [])->toHaveKey('@playwright/test')
        ->and($package['scripts'])->toHaveKey('test:e2e')->toHaveKey('test:js');

    expect(file_exists(base_path('playwright.config.js')))->toBeTrue()
        ->and(glob(base_path('e2e/*.spec.js')))->not->toBeEmpty()
        ->and(file_exists(base_path('.github/workflows/e2e.yml')))->toBeTrue();
});

test('le jeu de données de bout en bout contient ce que les tests Playwright attendent', function () {
    (new E2eSeeder)->run();

    expect(User::where('email', 'admin@e2e.test')->firstOrFail()->isAdmin())->toBeTrue()
        ->and(User::where('email', 'gestionnaire@e2e.test')->firstOrFail()->isAdmin())->toBeFalse();

    $feed = Product::where('sku', 'ALI-001')->firstOrFail();
    $drinker = Product::where('sku', 'ABR-001')->firstOrFail();
    $vaccine = Product::where('sku', 'VAC-001')->firstOrFail();

    expect([$feed->name, $feed->barcode, $feed->quantity, $feed->unit])->toBe(['Aliment ponte', '6001234567890', 20, 'sac'])
        ->and([$drinker->name, $drinker->barcode, $drinker->quantity, $drinker->minimum_stock])->toBe(['Abreuvoir 5L', '6009876543210', 3, 10])
        ->and([$vaccine->name, $vaccine->barcode, $vaccine->quantity, $vaccine->tracks_lots])->toBe(['Vaccin Newcastle', '6005551234567', 12, true]);

    $lot = StockLot::firstOrFail();

    expect($lot->lot_number)->toBe('NDV-2611')->and($lot->quantity_remaining)->toBe(12);
});

test('le jeu de données de bout en bout ne tourne jamais en production', function () {
    $this->app->detectEnvironment(fn () => 'production');

    expect(fn () => (new E2eSeeder)->run())->toThrow(RuntimeException::class);
    expect(User::count())->toBe(0);
});
