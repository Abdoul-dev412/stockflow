<?php

namespace Database\Seeders;

use App\Models\Category;
use App\Models\Product;
use App\Models\Supplier;
use App\Models\User;
use App\Services\StockMovementService;
use Illuminate\Database\Seeder;
use RuntimeException;

/**
 * Données minimales et prévisibles pour les tests de bout en bout (Playwright).
 * Les tests s'appuient sur ces noms, références, codes-barres et quantités : ne les change pas à la légère.
 */
class E2eSeeder extends Seeder
{
    public function run(): void
    {
        if (app()->isProduction()) {
            throw new RuntimeException('E2eSeeder ne doit jamais être exécuté en production.');
        }

        $admin = User::factory()->admin()->create(['name' => 'Admin E2E', 'email' => 'admin@e2e.test']);
        User::factory()->create(['name' => 'Awa Gestionnaire', 'email' => 'gestionnaire@e2e.test']);

        $category = Category::factory()->create(['name' => 'Aliments et santé']);
        $supplier = Supplier::factory()->create(['name' => 'Agro Plus', 'phone' => '+22670123456', 'lead_time_days' => 5]);

        Product::factory()->create([
            'name' => 'Aliment ponte', 'sku' => 'ALI-001', 'barcode' => '6001234567890', 'unit' => 'sac',
            'quantity' => 20, 'minimum_stock' => 5, 'category_id' => $category->id, 'supplier_id' => $supplier->id,
        ]);

        // Sous son seuil : alimente l'alerte « stock faible ».
        Product::factory()->create([
            'name' => 'Abreuvoir 5L', 'sku' => 'ABR-001', 'barcode' => '6009876543210', 'unit' => 'pièce',
            'quantity' => 3, 'minimum_stock' => 10, 'category_id' => $category->id, 'supplier_id' => $supplier->id,
        ]);

        // Produit à lots, périssable : son stock vient d'une entrée avec lot.
        $vaccine = Product::factory()->tracked(true)->create([
            'name' => 'Vaccin Newcastle', 'sku' => 'VAC-001', 'barcode' => '6005551234567', 'unit' => 'flacon',
            'quantity' => 0, 'minimum_stock' => 5, 'category_id' => $category->id, 'supplier_id' => $supplier->id,
        ]);

        app(StockMovementService::class)->recordEntry(
            $vaccine, 12, $admin, lotNumber: 'NDV-2611', expiresAt: now()->addDays(60),
        );
    }
}
