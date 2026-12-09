import { defineConfig, devices } from '@playwright/test';
import { BASE_URL, PORT, e2eEnv } from './e2e/env.js';

export default defineConfig({
    testDir: './e2e',
    testMatch: '**/*.spec.js',
    globalSetup: './e2e/global-setup.js',
    // La base est partagée et réinitialisée avant chaque test : un seul test à la fois.
    fullyParallel: false,
    workers: 1,
    retries: process.env.CI ? 1 : 0,
    timeout: 60_000,
    expect: { timeout: 10_000 },
    reporter: process.env.CI ? [['github'], ['html', { open: 'never' }]] : [['list']],

    use: {
        baseURL: BASE_URL,
        locale: 'fr-FR',
        timezoneId: 'UTC',
        permissions: ['camera'],
        trace: 'retain-on-failure',
        // Caméra fictive : un flux vidéo de test, sans fenêtre de permission.
        launchOptions: { args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream'] },
    },

    projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],

    webServer: {
        command: `php artisan serve --host=127.0.0.1 --port=${PORT} --no-reload`,
        url: `${BASE_URL}/up`,
        env: { ...process.env, ...e2eEnv },
        // Sous Windows, le serveur d'un test précédent peut rester actif : on le réutilise (même configuration).
        reuseExistingServer: !process.env.CI,
        timeout: 60_000,
    },
});