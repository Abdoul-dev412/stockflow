import {
    MANAGER, expect, goOffline, login, openTab, productQuantity, productRow, recordOperation,
    registerAppDevice, test, tinker, waitForOfflineReady,
} from './support.js';

test.describe("application hors ligne", () => {
    test("installation, enregistrement de l'appareil et lecture hors ligne", async ({ page, context }) => {
        await login(page, MANAGER);
        await registerAppDevice(page);
        await waitForOfflineReady(page);

        await goOffline(context, page);
        await page.reload();

        await expect(page.getByText('Hors ligne', { exact: true })).toBeVisible();

        const catalog = page.getByTestId('catalog');
        await expect(catalog.getByText('Aliment ponte')).toBeVisible();

        // La recherche fonctionne sans réseau, sans tenir compte de la casse.
        await page.getByPlaceholder('Nom, référence ou code-barres').fill('VACCIN');
        await expect(catalog.getByText('Vaccin Newcastle')).toBeVisible();
        await expect(catalog.getByText('Aliment ponte')).toBeHidden();

        // Les alertes sont calculées sur l'appareil.
        await openTab(page, 'Alertes');
        const alerts = page.getByTestId('alerts');
        await expect(alerts.getByRole('heading', { name: 'Stock faible' })).toBeVisible();
        await expect(alerts.getByText('Abreuvoir 5L')).toBeVisible();
    });

    test("une navigation hors ligne vers une autre page ramène à l'application hors ligne", async ({ page, context }) => {
        await login(page, MANAGER);
        await registerAppDevice(page);
        await waitForOfflineReady(page);

        await goOffline(context, page);
        await page.goto('/products');

        await expect(page.getByTestId('catalog').getByText('Aliment ponte')).toBeVisible();
    });

    test("une entrée saisie hors ligne survit au rechargement puis est appliquée au retour du réseau, sans doublon", async ({ page, context }) => {
        await login(page, MANAGER);
        await registerAppDevice(page);
        await waitForOfflineReady(page);
        await goOffline(context, page);

        await recordOperation(page, { type: 'entry', product: 'Aliment ponte', quantity: 5, comment: 'Livraison hors ligne' });

        // Stock estimé : 20 + 5, clairement signalé.
        await expect(page.getByText('1 à envoyer')).toBeVisible();
        await expect(productRow(page, 'Aliment ponte').getByText('25 sac')).toBeVisible();
        await expect(productRow(page, 'Aliment ponte').getByText('estimé', { exact: true })).toBeVisible();
        expect(productQuantity('ALI-001')).toBe(20);   // le serveur ne sait encore rien

        // Rechargement, toujours hors ligne : l'opération est toujours là.
        await page.reload();
        await expect(page.getByText('1 à envoyer')).toBeVisible();
        await openTab(page, 'Opérations');

        const operations = page.getByTestId('operations');
        await expect(operations.getByText("En attente d'envoi")).toBeVisible();

        // Retour du réseau : envoi automatique.
        await context.setOffline(false);

        await expect(page.getByText('1 opération(s) appliquée(s).')).toBeVisible();
        await expect(operations.getByText('Appliquée', { exact: true })).toBeVisible();
        await expect(page.getByText('1 à envoyer')).toBeHidden();
        expect(productQuantity('ALI-001')).toBe(25);

        // Resynchroniser ne duplique rien.
        await page.getByTestId('sync-button').click();
        await expect(page.getByText('Synchronisation terminée.')).toBeVisible();
        await expect(operations.getByTestId('operation-row')).toHaveCount(1);
        expect(productQuantity('ALI-001')).toBe(25);
    });

    test("une opération jamais envoyée s'annule, et l'effacement des données demande confirmation", async ({ page, context }) => {
        await login(page, MANAGER);
        await registerAppDevice(page);
        await waitForOfflineReady(page);
        await goOffline(context, page);

        await recordOperation(page, { type: 'exit', product: 'Aliment ponte', quantity: 2, reason: 'loss' });
        await expect(page.getByText('1 à envoyer')).toBeVisible();

        // L'effacement nomme la perte ; on refuse : rien ne bouge.
        let message = '';
        page.once('dialog', async (dialog) => {
            message = dialog.message();
            await dialog.dismiss();
        });

        await page.getByTestId('clear-local').click();
        await expect.poll(() => message).toContain('PERD');
        await expect(page.getByText('1 à envoyer')).toBeVisible();

        // L'annulation est possible tant que l'opération n'a jamais été tentée.
        await openTab(page, 'Opérations');
        page.once('dialog', (dialog) => dialog.accept());
        await page.getByTestId('operations').getByRole('button', { name: 'Annuler' }).click();

        await expect(page.getByText('Opération annulée.')).toBeVisible();
        await expect(page.getByText('1 à envoyer')).toBeHidden();
    });

    test("un jeton expiré garde les opérations en attente jusqu'au renouvellement", async ({ page }) => {
        await login(page, MANAGER);
        await registerAppDevice(page);

        tinker("App\\Models\\Device::query()->update(['token_expires_at' => now()->subMinute()]);");

        await recordOperation(page, { type: 'entry', product: 'Aliment ponte', quantity: 5 });

        await expect(page.getByText("Le jeton de cet appareil a expiré.")).toBeVisible();
        await openTab(page, 'Opérations');
        await expect(page.getByTestId('operations').getByText("En attente d'envoi")).toBeVisible();
        expect(productQuantity('ALI-001')).toBe(20);

        await page.getByRole('button', { name: 'Renouveler le jeton' }).click();

        await expect(page.getByText('1 opération(s) appliquée(s).')).toBeVisible();
        expect(productQuantity('ALI-001')).toBe(25);
    });

    test("un appareil révoqué voit ses opérations rejetées", async ({ page }) => {
        await login(page, MANAGER);
        await registerAppDevice(page);

        tinker("App\\Models\\Device::query()->update(['revoked_at' => now()]);");

        await recordOperation(page, { type: 'entry', product: 'Aliment ponte', quantity: 5 });

        await expect(page.getByText('Cet appareil a été révoqué par un administrateur.')).toBeVisible();
        await openTab(page, 'Opérations');
        await expect(page.getByTestId('operations').getByText('Rejetée', { exact: true })).toBeVisible();
        expect(productQuantity('ALI-001')).toBe(20);
    });
});