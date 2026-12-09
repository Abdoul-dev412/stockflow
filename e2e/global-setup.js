import { existsSync } from 'node:fs';
import { resetDatabase } from './support.js';

export default function globalSetup() {
    if (!existsSync('public/build/manifest.json')) {
        throw new Error('Les ressources ne sont pas compilées : lance « npm run build » avant les tests de bout en bout.');
    }

    if (existsSync('public/hot')) {
        throw new Error('Le serveur de développement Vite tourne (fichier public/hot) : arrête « npm run dev », puis lance « npm run build ».');
    }

    resetDatabase();
}