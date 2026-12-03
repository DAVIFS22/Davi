import { test } from 'node:test';
import assert from 'node:assert/strict';

import { formatPairingCode, normalizePhoneNumber, reconnectDelay } from '../src/pairing.js';

test('normaliza números com +, espaços, traços e parênteses', () => {
  assert.equal(normalizePhoneNumber('5511999999999'), '5511999999999');
  assert.equal(normalizePhoneNumber('+55 (11) 99999-9999'), '5511999999999');
  assert.equal(normalizePhoneNumber('  55 11 99999 9999  '), '5511999999999');
  assert.equal(normalizePhoneNumber('+1 (415) 555-0123'), '14155550123');
  assert.equal(normalizePhoneNumber(5511999999999), '5511999999999');
});

test('aceita de 10 a 15 dígitos', () => {
  assert.equal(normalizePhoneNumber('1234567890'), '1234567890');
  assert.equal(normalizePhoneNumber('123456789012345'), '123456789012345');
  assert.throws(() => normalizePhoneNumber('123456789'), /9 dígitos.*de 10 a 15/);
  assert.throws(() => normalizePhoneNumber('1234567890123456'), /16 dígitos/);
});

test('rejeita entradas inválidas com mensagem clara', () => {
  assert.throws(() => normalizePhoneNumber(''), /vazio/);
  assert.throws(() => normalizePhoneNumber(undefined), /vazio/);
  assert.throws(() => normalizePhoneNumber('55119999abc99'), /só dígitos/);
  assert.throws(() => normalizePhoneNumber('55+11999999999'), /"\+" só pode aparecer no início/);
  assert.throws(() => normalizePhoneNumber('011999999999'), /não comece com 0/);
});

test('formata o código de pareamento como XXXX-XXXX', () => {
  assert.equal(formatPairingCode('abcd1234'), 'ABCD-1234');
  assert.equal(formatPairingCode('ABC'), 'ABC');
});

test('espera de reconexão dobra até 60s', () => {
  assert.deepEqual(
    [1, 2, 3, 4, 5, 6, 7, 20].map((n) => reconnectDelay(n)),
    [2000, 4000, 8000, 16000, 32000, 60000, 60000, 60000],
  );
  assert.equal(reconnectDelay(0), 2000);
});
