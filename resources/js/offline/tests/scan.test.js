import assert from 'node:assert/strict';
import { test } from 'node:test';
import { codeVariants, describeScanError, findProductByCode, normalizeCode } from '../scan.js';

const product = (id, overrides = {}) => ({ id, sku: `SKU-${id}`, name: `P${id}`, barcode: null, deleted: false, ...overrides });

test('normalizeCode retire espaces et caractères de contrôle', () => {
    assert.equal(normalizeCode('  6001234567890\r\n'), '6001234567890');
    assert.equal(normalizeCode('AB\u0000CD'), 'ABCD');
    assert.equal(normalizeCode(null), '');
    assert.equal(normalizeCode(undefined), '');
});

test('codeVariants : UPC-A et EAN-13 désignent le même article', () => {
    assert.deepEqual(codeVariants('036000291452').sort(), ['0036000291452', '036000291452']);
    assert.deepEqual(codeVariants('0036000291452').sort(), ['0036000291452', '036000291452']);
    assert.deepEqual(codeVariants('6001234567890'), ['6001234567890']);
    assert.deepEqual(codeVariants('ALI-001'), ['ALI-001']);
});

test('findProductByCode : code-barres exact, puis référence exacte', () => {
    const products = [
        product(1, { barcode: '6001234567890', sku: 'ALI-001' }),
        product(2, { barcode: '6009876543210', sku: 'ABR-001' }),
    ];

    assert.equal(findProductByCode(products, '6009876543210').id, 2);
    assert.equal(findProductByCode(products, ' 6009876543210\n').id, 2);
    assert.equal(findProductByCode(products, 'ali-001').id, 1);
    assert.equal(findProductByCode(products, '600987654321'), null);   // un code partiel n'est pas un code
    assert.equal(findProductByCode(products, 'ALI'), null);
    assert.equal(findProductByCode(products, ''), null);
    assert.equal(findProductByCode(products, null), null);
});

test('findProductByCode : un UPC-A trouve son EAN-13, dans les deux sens', () => {
    assert.equal(findProductByCode([product(1, { barcode: '0036000291452' })], '036000291452').id, 1);
    assert.equal(findProductByCode([product(1, { barcode: '036000291452' })], '0036000291452').id, 1);
});

test('findProductByCode : le code-barres prime sur la référence, les produits supprimés sont ignorés', () => {
    const products = [
        product(1, { sku: '123', barcode: null }),
        product(2, { sku: 'X-2', barcode: '123' }),
        product(3, { sku: 'X-3', barcode: '999', deleted: true }),
    ];

    assert.equal(findProductByCode(products, '123').id, 2);
    assert.equal(findProductByCode(products, '999'), null);
});

test('describeScanError : un message en français pour chaque cause', () => {
    const named = (name) => describeScanError({ name });

    assert.match(named('NotAllowedError'), /refusé/);
    assert.match(named('SecurityError'), /refusé/);
    assert.match(named('NotFoundError'), /Aucune caméra/);
    assert.match(named('NotReadableError'), /autre application/);
    assert.match(named('InsecureContext'), /HTTPS/);
    assert.match(named('Quelconque'), /n'a pas pu démarrer/);
    assert.match(describeScanError(null), /n'a pas pu démarrer/);

    for (const name of ['NotAllowedError', 'NotFoundError', 'NotReadableError', 'InsecureContext', 'Autre']) {
        assert.match(named(name), /à la main/);   // la saisie manuelle est toujours proposée
    }
});