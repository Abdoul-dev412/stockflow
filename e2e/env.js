export const PORT = 8001;
export const BASE_URL = `http://127.0.0.1:${PORT}`;

/**
 * Environnement du serveur de test : une base à part (jamais stockflow, jamais stockflow_test),
 * sessions et cache en fichiers. Ces variables l'emportent sur le fichier .env.
 */
export const e2eEnv = {
    APP_ENV: 'e2e',
    APP_DEBUG: 'false',
    APP_URL: BASE_URL,
    DB_DATABASE: 'stockflow_e2e',
    SESSION_DRIVER: 'file',
    CACHE_STORE: 'file',
    QUEUE_CONNECTION: 'sync',
    MAIL_MAILER: 'array',
    BCRYPT_ROUNDS: '4',
};