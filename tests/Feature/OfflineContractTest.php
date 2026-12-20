<?php

use App\Models\Device;
use App\Models\Product;
use App\Models\StockLot;
use App\Models\StockMovement;
use App\Models\SyncOperation;
use App\Models\User;
use Illuminate\Support\Str;

/** @return array{0: Device, 1: string} */
function contractDevice(): array
{
    $token = 'sf_'.Str::random(40);

    return [Device::factory()->withToken($token)->create(['user_id' => User::factory()->create()->id]), $token];
}

test("le contrat : les opérations que produit l'application hors ligne sont comprises par le serveur", function () {
    $fixture = json_decode(file_get_contents(base_path('tests/fixtures/sync-contract.json')), true, flags: JSON_THROW_ON_ERROR);
    [, $token] = contractDevice();

    $simple = Product::factory()->create(['quantity' => 0, 'unit' => 'sac']);
    $tracked = Product::factory()->tracked(true)->create();
    $ids = [1 => $simple->id, 2 => $tracked->id];

    // La date réelle du geste est celle de l'appareil : on garde la forme du contrat, avec une date valide ici.
    $prepare = fn (array $operation, ?int $lotId = null) => array_merge($operation, [
        'product_id' => $ids[$operation['product_id']],
        'occurred_at' => now()->subHour()->toIso8601String(),
    ], isset($operation['lot_id']) ? ['lot_id' => $lotId] : []);

    // Première étape : entrée, sortie et inventaire sur un produit simple, puis entrée d'un lot.
    $first = $this->withToken($token)
        ->postJson('/sync/operations', ['operations' => array_map($prepare, array_slice($fixture, 0, 4))])
        ->assertOk();

    expect($first->json('results.*.status'))->toBe(['applied', 'applied', 'pending_validation', 'applied'])
        ->and($first->json('results.*.uuid'))->toBe(array_column(array_slice($fixture, 0, 4), 'uuid'));

    expect($simple->fresh()->quantity)->toBe(3)         // 5 reçus, 2 sortis ; l'inventaire attend sa validation
        ->and($tracked->fresh()->quantity)->toBe(12);

    // Seconde étape : le lot existe maintenant, l'appareil peut le désigner.
    $lot = StockLot::where('lot_number', 'NDV-2611')->firstOrFail();

    $second = $this->withToken($token)
        ->postJson('/sync/operations', [
            'operations' => array_map(fn (array $operation) => $prepare($operation, $lot->id), array_slice($fixture, 4)),
        ])
        ->assertOk();

    expect($second->json('results.*.status'))->toBe(['applied', 'pending_validation'])
        ->and($tracked->fresh()->quantity)->toBe(9)
        ->and($lot->fresh()->quantity_remaining)->toBe(9);

    expect(StockMovement::count())->toBe(4)             // entrée, sortie, entrée de lot, sortie de lot
        ->and(SyncOperation::where('status', 'pending_validation')->count())->toBe(2)
        ->and(SyncOperation::count())->toBe(6);
});

test('le contrat : renvoyer le même lot est sans effet (idempotence)', function () {
    $fixture = json_decode(file_get_contents(base_path('tests/fixtures/sync-contract.json')), true, flags: JSON_THROW_ON_ERROR);
    [, $token] = contractDevice();
    $simple = Product::factory()->create(['quantity' => 0]);

    $operations = array_map(fn (array $operation) => array_merge($operation, [
        'product_id' => $simple->id,
        'occurred_at' => now()->subHour()->toIso8601String(),
    ]), array_slice($fixture, 0, 3));

    $this->withToken($token)->postJson('/sync/operations', ['operations' => $operations])->assertOk();
    $again = $this->withToken($token)->postJson('/sync/operations', ['operations' => $operations])->assertOk();

    expect($again->json('results.*.status'))->toBe(['duplicate', 'duplicate', 'duplicate'])
        ->and($again->json('results.*.initial_status'))->toBe(['applied', 'applied', 'pending_validation'])
        ->and($simple->fresh()->quantity)->toBe(3)
        ->and(StockMovement::count())->toBe(2);
});

test("l'enveloppe hors ligne propose la saisie et la file d'opérations", function () {
    $this->get('/app')
        ->assertOk()
        ->assertSee("openForm('entry', product)", false)
        ->assertSee("openForm('exit', product)", false)
        ->assertSee("openForm('adjustment', product)", false)
        ->assertSee('submitForm()', false)
        ->assertSee('cancelOperation(operation)', false)
        ->assertSee('Opérations');
});
