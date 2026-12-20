<?php

use App\Models\AuditLog;
use App\Models\Device;
use App\Models\User;
use Illuminate\Support\Carbon;
use Illuminate\Support\Str;

/** @return array{0: int, 1: int} largeur et hauteur lues dans l'en-tête d'un fichier PNG */
function pngSize(string $path): array
{
    $data = file_get_contents($path);

    expect(substr($data, 0, 8))->toBe("\x89PNG\r\n\x1a\n");

    $size = unpack('N2', substr($data, 16, 8));

    return [$size[1], $size[2]];
}

test("l'enveloppe de l'application hors ligne est publique", function () {
    $this->get('/app')
        ->assertOk()
        ->assertSee('offlineApp()', false)
        ->assertSee('<link rel="manifest" href="/manifest.json">', false)
        ->assertHeader('X-Content-Type-Options', 'nosniff');
});

test("l'enveloppe ne contient aucune donnée personnelle, même pour un utilisateur connecté", function () {
    $user = User::factory()->create(['name' => 'Awa Secrète', 'email' => 'awa.secrete@exemple.test']);

    $this->actingAs($user)->get('/app')
        ->assertOk()
        ->assertDontSee('Awa Secrète')
        ->assertDontSee('awa.secrete@exemple.test')
        ->assertDontSee('csrf-token', false);
});

test("la connexion à l'application hors ligne passe par l'authentification", function () {
    $this->get('/app/connect')->assertRedirect(route('login'));

    $this->actingAs(User::factory()->create())->get('/app/connect')->assertRedirect(route('offline.app'));
});

test('le manifeste décrit une application installable', function () {
    $manifest = json_decode(file_get_contents(public_path('manifest.json')), true, flags: JSON_THROW_ON_ERROR);

    expect($manifest['name'])->toBe('StockFlow')
        ->and($manifest['start_url'])->toBe('/app')
        ->and($manifest['scope'])->toBe('/')
        ->and($manifest['display'])->toBe('standalone')
        ->and($manifest['lang'])->toBe('fr')
        ->and($manifest['theme_color'])->toStartWith('#')
        ->and($manifest['background_color'])->toStartWith('#');

    $purposes = collect($manifest['icons'])->map(fn ($icon) => $icon['sizes'].':'.$icon['purpose'])->all();

    expect($purposes)->toContain('192x192:any')->toContain('512x512:any')->toContain('512x512:maskable');
});

test('chaque icône du manifeste est un PNG aux dimensions annoncées', function () {
    $manifest = json_decode(file_get_contents(public_path('manifest.json')), true, flags: JSON_THROW_ON_ERROR);

    foreach ($manifest['icons'] as $icon) {
        $path = public_path(ltrim($icon['src'], '/'));

        expect(file_exists($path))->toBeTrue("icône absente : {$icon['src']}");

        [$width, $height] = pngSize($path);
        [$expectedWidth, $expectedHeight] = array_map('intval', explode('x', $icon['sizes']));

        expect([$width, $height])->toBe([$expectedWidth, $expectedHeight]);
    }

    expect(pngSize(public_path('icons/apple-touch-icon.png')))->toBe([180, 180]);
});

test('les pages classiques annoncent le manifeste', function () {
    $this->get(route('login'))
        ->assertSee('<link rel="manifest" href="/manifest.json">', false)
        ->assertSee('rel="apple-touch-icon"', false);

    $this->actingAs(User::factory()->create())->get(route('dashboard'))
        ->assertSee('<link rel="manifest" href="/manifest.json">', false);
});

test('le mode hors ligne est accessible depuis la navigation', function () {
    $this->actingAs(User::factory()->create())
        ->get(route('profile.edit'))
        ->assertSee(route('offline.app'), false);
});

test("le Service Worker limite son champ d'action", function () {
    $worker = file_get_contents(public_path('sw.js'));

    expect($worker)
        ->toContain("const SHELL = '/app'")
        ->toContain("startsWith('/sync/')")           // jamais d'interception des API de synchronisation
        ->toContain("request.method !== 'GET'")        // jamais d'interception des écritures
        ->toContain("request.mode === 'navigate'");
});

test('les outils du mode hors ligne sont déclarés dans le projet', function () {
    $package = json_decode(file_get_contents(base_path('package.json')), true, flags: JSON_THROW_ON_ERROR);

    expect($package['dependencies'] ?? [])->toHaveKey('dexie')
        ->and($package['scripts'])->toHaveKey('test:js');

    expect(file_get_contents(base_path('vite.config.js')))->toContain('resources/js/offline/main.js');
});

// ------------------------------------------------------------------ Renouvellement du jeton en JSON

test("le renouvellement du jeton peut se faire en JSON, pour l'application hors ligne", function () {
    $user = User::factory()->create();
    $token = 'sf_'.Str::random(40);
    $device = Device::factory()->withToken($token)->create(['user_id' => $user->id, 'token_expires_at' => now()->addDay()]);

    $response = $this->actingAs($user)
        ->postJson(route('devices.renew', $device))
        ->assertOk()
        ->assertJsonStructure(['token', 'expires_at']);

    $new = $response->json('token');

    expect($new)->toStartWith('sf_')->not->toBe($token)
        ->and(Carbon::parse($response->json('expires_at'))->greaterThan(now()->addDays(6)))->toBeTrue();

    $this->withToken($token)->getJson('/sync/changes')->assertUnauthorized();
    $this->withToken($new)->getJson('/sync/changes')->assertOk();

    expect(AuditLog::where('action', 'device.token_renewed')->count())->toBe(1);
});

test('le renouvellement JSON exige une session, le propriétaire et un appareil non révoqué', function () {
    $owner = User::factory()->create();
    $device = Device::factory()->create(['user_id' => $owner->id]);

    $this->postJson(route('devices.renew', $device))->assertUnauthorized();
    $this->actingAs(User::factory()->create())->postJson(route('devices.renew', $device))->assertForbidden();
    $this->actingAs(User::factory()->admin()->create())->postJson(route('devices.renew', $device))->assertForbidden();

    $device->forceFill(['revoked_at' => now()])->save();
    $this->actingAs($owner)->postJson(route('devices.renew', $device))->assertForbidden();
});
