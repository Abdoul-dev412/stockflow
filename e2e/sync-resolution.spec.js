import {
    ADMIN, MANAGER, expect, goOffline, login, openTab, productQuantity, recordOperation,
    registerAppDevice, test, waitForOfflineReady,
} from './support.js';
import { BASE_URL } from './env.js';

test.describe('résolution côté serveur', () => {
    test("un conflit saisi hors ligne se résout côté serveur, puis l'appareil l'apprend", async ({ page, context }) => {
        await login(page, MANAGER);
        await registerAppDevice(page);
        await waitForOfflineReady(page);
        await goOffline(context, page);

        // 999 sorties sur un stock de 20 : la marchandise est partie, l'application l'avertit mais l'accepte.
        await recordOperation(page, {
            type: 'exit', product: 'Aliment ponte', quantity: 999, reason: 'sale', expectWarning: true,
        });

        await context.setOffline(false);

        await expect(page.getByText(/1 en conflit/)).toBeVisible();
        await openTab(page, 'Opérations');

        const operations = page.getByTestId('operations');
        await expect(operations.getByText('Conflit', { exact: true })).toBeVisible();
        expect(productQuantity('ALI-001')).toBe(20);   // un conflit ne touche jamais au stock

        // Résolution dans l'application en ligne : appliquer ce qui est disponible.
        await page.goto('/sync-operations');
        await page.getByRole('button', { name: 'Appliquer la quantité disponible' }).click();
        await expect(page.getByText('Opération appliquée.')).toBeVisible();
        expect(productQuantity('ALI-001')).toBe(0);

        // Retour dans l'application hors ligne : l'appareil apprend le résultat sans rien renvoyer.
        await page.goto('/app');
        await openTab(page, 'Opérations');

        await expect(operations.getByText('Appliquée', { exact: true })).toBeVisible();
        await expect(operations.getByText('Quantité ajustée à la disponibilité : 20 sur 999 demandée(s).')).toBeVisible();
        await expect(operations.getByTestId('operation-row')).toHaveCount(1);
    });

    test("un inventaire hors ligne attend la validation d'un administrateur", async ({ page, context, browser }) => {
        await login(page, MANAGER);
        await registerAppDevice(page);
        await waitForOfflineReady(page);
        await goOffline(context, page);

        await recordOperation(page, { type: 'adjustment', product: 'Aliment ponte', counted: 7, comment: 'Comptage E2E' });

        await context.setOffline(false);

        await expect(page.getByText(/1 inventaire\(s\) à valider/)).toBeVisible();
        await openTab(page, 'Opérations');

        const operations = page.getByTestId('operations');
        await expect(operations.getByText('Inventaire à valider', { exact: true })).toBeVisible();
        expect(productQuantity('ALI-001')).toBe(20);   // jamais appliqué automatiquement

        // Un administrateur, dans son propre navigateur, valide le comptage.
        const adminContext = await browser.newContext({ baseURL: BASE_URL });
        const adminPage = await adminContext.newPage();

        await login(adminPage, ADMIN);
        await adminPage.goto('/sync-operations');
        await expect(adminPage.getByText('Comptage E2E')).toBeVisible();
        await adminPage.getByRole('button', { name: 'Confirmer' }).click();
        await expect(adminPage.getByText('Inventaire validé et appliqué.')).toBeVisible();
        await adminContext.close();

        expect(productQuantity('ALI-001')).toBe(7);

        // L'appareil l'apprend à la synchronisation suivante.
        await page.getByTestId('sync-button').click();
        await expect(operations.getByText('Appliquée', { exact: true })).toBeVisible();

        await openTab(page, 'Catalogue');
        await expect(page.getByTestId('catalog').locator('li', { hasText: 'Aliment ponte' }).getByText('7 sac')).toBeVisible();
    });
});