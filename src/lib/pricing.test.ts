import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeDirectTuitionSummary,
  formatPriceWithCurrency,
  isProviderRole,
  isValidCurrencyCode,
  normalizeCurrencyCode,
  validateCustomPriceOffer,
  validateListingPricing,
} from './pricing';

test('provider roles allow only instructor and academy to control offer prices', () => {
  assert.equal(isProviderRole('instructor'), true);
  assert.equal(isProviderRole('academy'), true);
  assert.equal(isProviderRole('student'), false);
  assert.equal(isProviderRole('parent'), false);
  assert.equal(isProviderRole('super_admin'), false);
});

test('currency normalization and validation accept EGP, USD, SAR and reject invalid codes', () => {
  assert.equal(normalizeCurrencyCode(' egp '), 'EGP');
  assert.equal(normalizeCurrencyCode('sar$1'), 'SAR');
  assert.equal(isValidCurrencyCode('EGP'), true);
  assert.equal(isValidCurrencyCode('USD'), true);
  assert.equal(isValidCurrencyCode('SAR'), true);
  assert.equal(isValidCurrencyCode('A'), false);
  assert.equal(isValidCurrencyCode(''), false);
});

test('validateListingPricing enforces provider-only offers and required numeric price + currency without artificial caps', () => {
  const studentOffer = validateListingPricing({
    rawPrice: '250',
    rawCurrency: 'EGP',
    listingType: 'offer',
    actorRole: 'student',
  });
  assert.equal(studentOffer.valid, false);

  const adminOffer = validateListingPricing({
    rawPrice: '250',
    rawCurrency: 'USD',
    listingType: 'offer',
    actorRole: 'super_admin',
  });
  assert.equal(adminOffer.valid, false);

  const missingPrice = validateListingPricing({
    rawPrice: '',
    rawCurrency: 'SAR',
    listingType: 'offer',
    actorRole: 'instructor',
  });
  assert.equal(missingPrice.valid, false);

  const highCustomPrice = validateListingPricing({
    rawPrice: '2500000',
    rawCurrency: 'egp',
    listingType: 'offer',
    actorRole: 'academy',
  });
  assert.equal(highCustomPrice.valid, true);
  assert.equal(highCustomPrice.price, 2500000);
  assert.equal(highCustomPrice.currency, 'EGP');

  const studentRequest = validateListingPricing({
    rawPrice: '150',
    rawCurrency: 'SAR',
    listingType: 'request',
    actorRole: 'student',
  });
  assert.equal(studentRequest.valid, true);
  assert.equal(studentRequest.price, 150);
  assert.equal(studentRequest.currency, 'SAR');
});

test('validateCustomPriceOffer restricts custom rate offers strictly to the listing provider', () => {
  const studentAttempt = validateCustomPriceOffer({
    actorUid: 'stu_1',
    providerId: 'prov_1',
    rawPrice: '120',
    rawCurrency: 'USD',
    rawSessionsCount: 8,
  });
  assert.equal(studentAttempt.valid, false);

  const adminAttempt = validateCustomPriceOffer({
    actorUid: 'admin_1',
    providerId: 'prov_1',
    rawPrice: '120',
    rawCurrency: 'USD',
    rawSessionsCount: 8,
  });
  assert.equal(adminAttempt.valid, false);

  const providerOffer = validateCustomPriceOffer({
    actorUid: 'prov_1',
    providerId: 'prov_1',
    rawPrice: '185.5',
    rawCurrency: 'sar',
    rawSessionsCount: '12',
  });
  assert.equal(providerOffer.valid, true);
  assert.equal(providerOffer.price, 185.5);
  assert.equal(providerOffer.currency, 'SAR');
  assert.equal(providerOffer.sessionsCount, 12);
});

test('computeDirectTuitionSummary guarantees 0% platform commission and direct off-platform settlement', () => {
  const summary = computeDirectTuitionSummary(1200, 'usd');
  assert.equal(summary.grossAmount, 1200);
  assert.equal(summary.currency, 'USD');
  assert.equal(summary.platformCommissionRate, 0);
  assert.equal(summary.platformCommissionAmount, 0);
  assert.equal(summary.providerNetAmount, 1200);
  assert.equal(summary.settlementMode, 'direct_off_platform');
  assert.equal(formatPriceWithCurrency(1200, 'usd'), '1,200 USD');
});
