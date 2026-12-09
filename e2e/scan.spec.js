import {
    expect, goOffline, login, registerAppDevice, test, waitForOfflineReady, MANAGER,
} from './support.js';

test.describe('scan des codes-barres', () => {
    test("la saisie manuelle d'un code ouvre le produit, un code inconnu est signalé", async ({ page }) => {
        await login(page, MANAGER);
        await registerAppDevice(page);

        await page.getByTestId('open-scanner').click();
        await page.getByTestId('scan-manual').fill('6009876543210');
        await page.getByTestId('scan-manual-submit').click();

        await expect(page.getByText('Produit trouvé : Abreuvoir 5L')).toBeVisible();
        await expect(page.getByTestId('scan-modal')).toBeHidden();

        const catalog = page.getByTestId('catalog');
        await expect(catalog.getByText('Abreuvoir 5L')).toBeVisible();
        await expect(catalog.getByText('Aliment ponte')).toBeHidden();

        await page.getByTestId('open-scanner').click();
        await page.getByTestId('scan-manual').fill('0000000000000');
        await page.getByTestId('scan-manual').press('Enter');

        await expect(page.getByText('Aucun produit ne correspond au code 0000000000000.')).toBeVisible();
    });

    test('un code lu par le détecteur natif ouvre le produit', async ({ page, context }) => {
        // Détecteur simulé : il « lit » le code que le test dépose dans window.__scanned.
        await context.addInitScript(() => {
            window.BarcodeDetector = class {
                static async getSupportedFormats() {
                    return ['ean_13', 'qr_code'];
                }

                async detect() {
                    return window.__scanned ? [{ rawValue: window.__scanned, format: 'ean_13' }] : [];
                }
            };
        });

        await login(page, MANAGER);
        await registerAppDevice(page);

        await page.getByTestId('open-scanner').click();
        await expect(page.getByTestId('scan-status')).toHaveText('Place le code-barres devant la caméra.');

        await page.evaluate(() => { window.__scanned = '6001234567890'; });

        await expect(page.getByText('Produit trouvé : Aliment ponte')).toBeVisible();
        await expect(page.getByTestId('scan-modal')).toBeHidden();
    });

    test('le repli sur la bibliothèque démarre sans réseau : son code est dans le cache', async ({ page, context }) => {
        // Force le chemin de repli, même si le navigateur de test offre un détecteur natif.
        await context.addInitScript(() => { delete window.BarcodeDetector; });

        await login(page, MANAGER);
        await registerAppDevice(page);
        await waitForOfflineReady(page);
        await goOffline(context, page);

        await page.getByTestId('open-scanner').click();

        // Le morceau de la bibliothèque n'a jamais été demandé avant la coupure : seul le préchargement du Service Worker le fournit.
        await expect(page.getByTestId('scan-status')).toHaveText('Place le code-barres devant la caméra.', { timeout: 20_000 });
        await expect(page.getByTestId('scan-error')).toBeHidden();

        await page.getByTestId('scan-close').click();
        await expect(page.getByTestId('scan-modal')).toBeHidden();
    });
});