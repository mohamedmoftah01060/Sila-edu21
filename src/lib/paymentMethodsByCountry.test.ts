import test from 'node:test';
import assert from 'node:assert/strict';
import {
  addPaymentMethodTags,
  commitDraftGroupPendingMethod,
  createEmptyDraftPaymentGroup,
  MAX_COUNTRY_SCOPE_LENGTH,
  MAX_METHODS_PER_GROUP,
  MAX_PAYMENT_GROUPS,
  MAX_PAYMENT_METHOD_LENGTH,
  normalizePaymentReceivingGroups,
  parsePaymentMethodsInput,
  removePaymentMethodTag,
  removePaymentMethodTagAt,
  toDraftPaymentReceivingGroups,
  validatePaymentReceivingGroups,
} from './paymentMethodsByCountry';

test('parsePaymentMethodsInput handles English commas, Arabic commas, semicolons, and deduplication', () => {
  const parsed = parsePaymentMethodsInput(
    'Vodafone Cash, InstaPay، تحويـل بنكي ; vodafone cash\nPayPal'
  );
  assert.deepEqual(parsed, ['Vodafone Cash', 'InstaPay', 'تحويـل بنكي', 'PayPal']);
});

test('addPaymentMethodTags and remove helpers preserve order and respect max limit', () => {
  let methods = addPaymentMethodTags(['Cash'], 'Bank transfer, cash, PayPal');
  assert.deepEqual(methods, ['Cash', 'Bank transfer', 'PayPal']);

  methods = removePaymentMethodTag(methods, 'bank transfer');
  assert.deepEqual(methods, ['Cash', 'PayPal']);

  methods = removePaymentMethodTagAt(methods, 0);
  assert.deepEqual(methods, ['PayPal']);

  const many = Array.from({ length: MAX_METHODS_PER_GROUP + 5 }, (_, i) => `Method ${i + 1}`).join(',');
  const capped = addPaymentMethodTags([], many);
  assert.equal(capped.length, MAX_METHODS_PER_GROUP);
});

test('commitDraftGroupPendingMethod flushes uncommitted free text into methods', () => {
  const draft = {
    ...createEmptyDraftPaymentGroup('g1'),
    country: 'Saudi Arabia',
    methods: ['STC Pay'],
    pendingMethod: 'Bank transfer، Apple Pay',
  };
  const committed = commitDraftGroupPendingMethod(draft);
  assert.equal(committed.pendingMethod, '');
  assert.deepEqual(committed.methods, ['STC Pay', 'Bank transfer', 'Apple Pay']);
});

test('validatePaymentReceivingGroups skips totally empty rows and validates half-filled rows', () => {
  const emptyOnly = validatePaymentReceivingGroups([createEmptyDraftPaymentGroup('e1')]);
  assert.equal(emptyOnly.valid, true);
  assert.deepEqual(emptyOnly.cleaned, []);

  const missingCountry = validatePaymentReceivingGroups([
    { id: 'g1', country: '   ', methods: ['Vodafone Cash'], pendingMethod: '' },
  ]);
  assert.equal(missingCountry.valid, false);
  assert.ok(missingCountry.errorEn && missingCountry.errorAr);

  const missingMethods = validatePaymentReceivingGroups([
    { id: 'g1', country: 'Egypt', methods: [], pendingMethod: '   ' },
  ]);
  assert.equal(missingMethods.valid, false);
  assert.ok(missingMethods.errorEn && missingMethods.errorAr);

  const freeTextAutoCommitted = validatePaymentReceivingGroups([
    { id: 'g1', country: 'Egypt', methods: [], pendingMethod: 'Vodafone Cash، InstaPay' },
    { id: 'g2', country: 'Worldwide', methods: ['PayPal'], pendingMethod: 'Wise' },
    createEmptyDraftPaymentGroup('blank_trailing'),
  ]);
  assert.equal(freeTextAutoCommitted.valid, true);
  assert.deepEqual(freeTextAutoCommitted.cleaned, [
    { country: 'Egypt', methods: ['Vodafone Cash', 'InstaPay'] },
    { country: 'Worldwide', methods: ['PayPal', 'Wise'] },
  ]);
});

test('validatePaymentReceivingGroups rejects more than MAX_PAYMENT_GROUPS non-empty groups', () => {
  const tooMany = Array.from({ length: MAX_PAYMENT_GROUPS + 1 }, (_, i) => ({
    id: `g_${i}`,
    country: `Country ${i + 1}`,
    methods: ['Cash'],
    pendingMethod: '',
  }));
  const res = validatePaymentReceivingGroups(tooMany);
  assert.equal(res.valid, false);
});

test('normalizePaymentReceivingGroups sanitizes malformed Firestore/backup data and clamps lengths', () => {
  const longCountry = 'A'.repeat(MAX_COUNTRY_SCOPE_LENGTH + 25);
  const longMethod = 'B'.repeat(MAX_PAYMENT_METHOD_LENGTH + 25);
  const normalized = normalizePaymentReceivingGroups([
    null,
    { country: '', methods: ['Cash'] },
    { country: 'Egypt', methods: [] },
    { country: `  ${longCountry}  `, methods: [` ${longMethod} `, '', 123] },
    { country: 'مصر', methods: 'فودافون كاش، إنستاباي' },
  ]);

  assert.equal(normalized.length, 2);
  assert.equal(Array.from(normalized[0].country).length, MAX_COUNTRY_SCOPE_LENGTH);
  assert.equal(Array.from(normalized[0].methods[0]).length, MAX_PAYMENT_METHOD_LENGTH);
  assert.deepEqual(normalized[1], {
    country: 'مصر',
    methods: ['فودافون كاش', 'إنستاباي'],
  });

  const drafts = toDraftPaymentReceivingGroups(normalized);
  assert.equal(drafts.length, 2);
  assert.equal(drafts[1].pendingMethod, '');
});
