import assert from 'node:assert/strict';
import { test } from 'node:test';
import { validateQuoteContact } from '../src/lib/quoteValidation.ts';

test('details cannot advance with an empty vehicle or short phone', () => {
  const errors = validateQuoteContact('  ', '631-123', 'es');
  assert.equal(errors.vehicle, 'Escribe tu vehículo (marca, modelo y año).');
  assert.equal(errors.phone, 'Escribe un teléfono válido de al menos 10 dígitos.');
});

test('formatted international phones and trimmed vehicles are accepted', () => {
  assert.deepEqual(validateQuoteContact(' Honda Civic 2020 ', '+52 (631) 123-4567', 'es'), {});
  assert.deepEqual(validateQuoteContact('x'.repeat(50), '6311234567', 'en'), {});
});

test('vehicle length and phone digit validation retain English messages', () => {
  const errors = validateQuoteContact('x'.repeat(51), 'abc123456789', 'en');
  assert.equal(errors.vehicle, 'Vehicle must be 50 characters or fewer.');
  assert.equal(errors.phone, 'Enter a valid phone number with at least 10 digits.');
});
