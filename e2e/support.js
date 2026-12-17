import { execFileSync } from 'node:child_process';
import { expect, test as base } from '@playwright/test';
import { e2eEnv } from './env.js';

export { expect };

export const MANAGER = 'gestionnaire@e2e.test';
export const ADMIN = 'admin@e2e.test';

// ---------------------------------------------------------------- Serveur et base de données

export function artisan(...args) {
    // Sur la CI la base répond en une seconde ; sur un poste Windows lent, une remise à zéro peut atteindre plusieurs dizaines de secondes.
    const limit = process.env.CI ? 45_000 : 150_000;

    try {
        return execFileSync('php', ['artisan', ...args], {
            env: { ...process.env, ...e2eEnv },
            encoding: 'utf8',
            stdio: ['ignore', 'pipe', 'pipe'],
            timeout: limit,
        });
    } catch (error) {
        const detail = error.code === 'ETIMEDOUT'
            ? `bloquée plus de ${limit / 1000} secondes`
            : (error.stderr?.toString().slice(0, 500) || error.message);

        throw new Error(`php artisan ${args.join(' ')} a échoué : ${detail}`);
    }
}

export function resetDatabase() {
    const started = Date.now();

    artisan('migrate:fresh', '--seed', '--seeder=E2eSeeder', '--force');

    // L'état ne vit pas que dans la base : les compteurs des limiteurs de débit sont dans le cache,
    // et il survit à migrate:fresh. Sans ce nettoyage, les tests se gênent entre eux.
    artisan('cache:clear');

    const seconds = (Date.now() - started) / 1000;

    if (seconds > (process.env.CI ? 10 : 40)) {
        console.warn(`[e2e] Remise à zéro de la base lente : ${seconds.toFixed(1)} s`);
    }
}

/** Exécute du PHP dans l'application de test (jamais de commande construite avec des données non maîtrisées). */
export function tinker(code) {
    return artisan('tinker', `--execute=${code}`);
}

export function productQuantity(sku) {
    const output = tinker(`echo 'RESULT=' . App\\Models\\Product::where('sku', '${sku}')->value('quantity');`);

    return Number(output.match(/RESULT=(-?\d+)/)[1]);
}

/** Chaque test repart d'une base neuve, avec un navigateur neuf (stockage local et cookies vides). */
export const test = base.extend({
    cleanDatabase: [async ({}, use) => {
        resetDatabase();
        await use();
    }, { auto: true }],
});

// ---------------------------------------------------------------- Parcours courants

export async function login(page, email) {
    await page.goto('/login');
    await page.locator('input[name="email"]').fill(email);
    await page.locator('input[name="password"]').fill('password');
    await page.locator('form button[type="submit"]').click();
    await page.waitForURL('**/dashboard');
}

/** Enregistre l'appareil depuis /app (l'utilisateur est connecté) et attend le téléchargement du catalogue. */
export async function registerAppDevice(page, name = 'Tablette E2E') {
    await page.goto('/app');
    await page.getByPlaceholder("Nom de l'appareil (ex. : Tablette du magasin)").fill(name);
    await page.getByRole('button', { name: 'Enregistrer et télécharger le catalogue' }).click();

    await expect(page.getByText('Catalogue téléchargé.')).toBeVisible();
    await expect(page.getByTestId('catalog').getByText('Aliment ponte')).toBeVisible();
}

/**
 * Attend que le Service Worker contrôle la page et que l'enveloppe ET les fichiers compilés soient en cache :
 * c'est la condition pour que la coupure du réseau soit un vrai test.
 */
export async function waitForOfflineReady(page) {
    await page.evaluate(() => navigator.serviceWorker.ready);

    await expect.poll(() => page.evaluate(() => Boolean(navigator.serviceWorker.controller))).toBe(true);

    await expect.poll(() => page.evaluate(async () => {
        const paths = [];

        for (const name of await caches.keys()) {
            const cache = await caches.open(name);
            paths.push(...(await cache.keys()).map((request) => new URL(request.url).pathname));
        }

        return paths.includes('/app') && paths.some((path) => path.startsWith('/build/assets/') && path.endsWith('.js'));
    })).toBe(true);
}

export async function goOffline(context, page) {
    await context.setOffline(true);
    await expect(page.getByText('Hors ligne', { exact: true })).toBeVisible();
}

export const productRow = (page, name) => page.getByTestId('catalog').locator('li', { hasText: name });

/** Déplie la fiche du produit (sans la replier si elle est déjà ouverte). */
export async function openProduct(page, name) {
    const row = productRow(page, name);
    const entry = row.getByRole('button', { name: 'Entrée', exact: true });

    if (!(await entry.isVisible())) {
        await row.getByRole('button').first().click();
    }

    await expect(entry).toBeVisible();
}

const BUTTONS = { entry: 'Entrée', exit: 'Sortie', adjustment: 'Inventaire' };

/** Remplit et valide le formulaire de saisie, comme le ferait un utilisateur. */
export async function recordOperation(page, { type, product, quantity, counted, reason, comment, expectWarning = false }) {
    await openProduct(page, product);
    await productRow(page, product).getByRole('button', { name: BUTTONS[type], exact: true }).click();

    if (type === 'adjustment') {
        await page.getByTestId('form-counted').fill(String(counted));
    } else {
        await page.getByTestId('form-quantity').fill(String(quantity));

        if (reason) {
            await page.getByTestId('form-reason').selectOption(reason);
        }
    }

    if (comment) {
        await page.getByTestId('form-comment').fill(comment);
    }

    if (expectWarning) {
        await expect(page.getByText(/Stock estimé insuffisant/)).toBeVisible();
    }

    await page.getByTestId('form-submit').click();
    await expect(page.getByTestId('form-submit')).toBeHidden();
}

export const openTab = (page, name) => page.getByRole('button', { name: new RegExp(`^${name}`) }).click();