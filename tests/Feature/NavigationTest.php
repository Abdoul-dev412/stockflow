<?php

use App\Models\User;

function everyoneNavigationRoutes(): array
{
    return [
        'products.index', 'categories.index', 'suppliers.index', 'movements.index',
        'alerts.index', 'expiries.index', 'replenishment.index',
        'sync-operations.index', 'devices.index', 'offline.app',
    ];
}

function adminNavigationRoutes(): array
{
    return ['anomalies.index', 'analysis.valuation', 'audit.index', 'users.index'];
}

test('un gestionnaire voit les menus communs et aucun lien réservé', function () {
    $response = $this->actingAs(User::factory()->create())->get(route('dashboard'))->assertOk();

    foreach (everyoneNavigationRoutes() as $name) {
        $response->assertSee('href="'.route($name).'"', false);
    }

    foreach (adminNavigationRoutes() as $name) {
        $response->assertDontSee('href="'.route($name).'"', false);
    }

    foreach (['Stock', 'Surveillance', 'Hors ligne'] as $group) {
        $response->assertSee('data-nav-group="'.$group.'"', false);
    }

    $response->assertDontSee('data-nav-group="Administration"', false);
});

test("un administrateur voit en plus l'analyse et le menu Administration", function () {
    $response = $this->actingAs(User::factory()->admin()->create())->get(route('dashboard'))->assertOk();

    foreach ([...everyoneNavigationRoutes(), ...adminNavigationRoutes()] as $name) {
        $response->assertSee('href="'.route($name).'"', false);
    }

    foreach (['Stock', 'Surveillance', 'Hors ligne', 'Administration'] as $group) {
        $response->assertSee('data-nav-group="'.$group.'"', false);
    }
});

test('un menu déroulant est mis en valeur quand une de ses pages est ouverte', function () {
    $this->blade('<x-nav-dropdown label="Stock" :active="true">contenu</x-nav-dropdown>')
        ->assertSee('border-indigo-400', false)
        ->assertSee('data-nav-group="Stock"', false);

    $this->blade('<x-nav-dropdown label="Stock" :active="false">contenu</x-nav-dropdown>')
        ->assertDontSee('border-indigo-400', false)
        ->assertSee('contenu');
});

test('la page ouverte met en valeur le menu qui la contient, et lui seul', function () {
    $html = $this->actingAs(User::factory()->create())
        ->get(route('products.index'))
        ->assertOk()
        ->getContent();

    expect($html)->toMatch('/data-nav-group="Stock"[^>]*border-indigo-400/')
        ->and($html)->not->toMatch('/data-nav-group="Surveillance"[^>]*border-indigo-400/')
        ->and($html)->not->toMatch('/data-nav-group="Hors ligne"[^>]*border-indigo-400/');
});

test("la navigation n'affiche plus les textes anglais de Breeze", function () {
    $this->actingAs(User::factory()->create())->get(route('dashboard'))
        ->assertSee('Tableau de bord')
        ->assertSee('Profil')
        ->assertSee('Se déconnecter')
        ->assertDontSee('Log Out')
        ->assertDontSee('>Profile<', false);
});
