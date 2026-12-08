import assert from 'node:assert/strict';
import { test } from 'node:test';
import { formatDateTime, relativeTime } from '../format.js';

const NOW = new Date('2026-11-05T12:00:00Z').getTime();
const ago = (seconds) => new Date(NOW - seconds * 1000).toISOString();

test('relativeTime donne une durée lisible', () => {
    assert.equal(relativeTime(ago(5), NOW), "à l'instant");
    assert.equal(relativeTime(ago(59), NOW), "à l'instant");
    assert.equal(relativeTime(ago(60), NOW), 'il y a 1 min');
    assert.equal(relativeTime(ago(125), NOW), 'il y a 2 min');
    assert.equal(relativeTime(ago(3600), NOW), 'il y a 1 h');
    assert.equal(relativeTime(ago(5 * 3600), NOW), 'il y a 5 h');
    assert.equal(relativeTime(ago(86_400), NOW), 'il y a 1 j');
    assert.equal(relativeTime(ago(3 * 86_400), NOW), 'il y a 3 j');
});

test('relativeTime ne renvoie jamais une durée négative', () => {
    assert.equal(relativeTime(new Date(NOW + 60_000).toISOString(), NOW), "à l'instant");
});

test('formatDateTime donne jour/mois/année et heure', () => {
    assert.equal(formatDateTime('2026-11-05T08:07:00.000Z', { utc: true }), '05/11/2026 08:07');
    assert.equal(formatDateTime('2026-01-31T23:59:00.000Z', { utc: true }), '31/01/2026 23:59');
});