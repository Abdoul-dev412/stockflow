import { existsSync } from 'node:fs';
import { resetDatabase } from './support.js';
import { BASE_URL } from './env.js';

export default async function globalSetup() {
    if (!existsSync('public/build/manifest.json')) {
        throw new Error('Les ressources ne sont pas compilées : lance « npm run build » avant les tests de bout en bout.');
    }

    if (existsSync('public/hot')) {
        throw new Error('Le serveur de développement Vite tourne (fichier public/hot) : arrête « npm run dev », puis lance « npm run build ».');
    }

    resetDatabase();
    const response = await fetch(`${BASE_URL}/up`);
    const body = await response.text();

    if (!response.ok || /Fatal error|Warning:/.test(body)) {
        throw new Error(`Le serveur de test ne répond pas correctement (HTTP ${response.status}) : ${body.slice(0, 300)}`);
    }
}