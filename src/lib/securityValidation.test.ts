import assert from 'node:assert/strict';
import test from 'node:test';
import {
  canUserSwitchStandardRole,
  findQualifyingEnrollmentForRating,
  getAvailableRoleChoices,
  parseTrustedCheckoutPostMessage,
  sanitizeStandardRoleSelection,
} from './securityValidation';

test('parseTrustedCheckoutPostMessage rejects mismatched origins and non-HTTPS URLs', () => {
  const mismatched = parseTrustedCheckoutPostMessage({
    eventOrigin: 'https://evil.example',
    configuredCheckoutUrl: 'https://pay.sila.app/checkout?plan=monthly',
    data: { status: 'paid', transaction_reference: 'TX-999888' },
  });
  assert.deepEqual(mismatched, {
    trustedOrigin: false,
    reference: null,
    isPaymentSuccessSignal: false,
  });

  const insecureUrl = parseTrustedCheckoutPostMessage({
    eventOrigin: 'http://pay.sila.app',
    configuredCheckoutUrl: 'http://pay.sila.app/checkout',
    data: { status: 'paid', transaction_reference: 'TX-999888' },
  });
  assert.deepEqual(insecureUrl, {
    trustedOrigin: false,
    reference: null,
    isPaymentSuccessSignal: false,
  });
});

test('parseTrustedCheckoutPostMessage accepts strict matching origin and validates reference', () => {
  const ok = parseTrustedCheckoutPostMessage({
    eventOrigin: 'https://pay.sila.app',
    configuredCheckoutUrl: 'https://pay.sila.app/checkout?plan=monthly',
    data: { status: 'payment_success', transaction_reference: 'VF-12345678' },
  });
  assert.deepEqual(ok, {
    trustedOrigin: true,
    reference: 'VF-12345678',
    isPaymentSuccessSignal: true,
  });

  const nonStringRef = parseTrustedCheckoutPostMessage({
    eventOrigin: 'https://pay.sila.app',
    configuredCheckoutUrl: 'https://pay.sila.app/checkout',
    data: { status: 'paid', transaction_reference: { malicious: true } },
  });
  assert.deepEqual(nonStringRef, {
    trustedOrigin: true,
    reference: null,
    isPaymentSuccessSignal: false,
  });
});

test('canUserSwitchStandardRole allows standard roles anytime while blocking super_admin', () => {
  assert.deepEqual(
    canUserSwitchStandardRole({
      role: 'student',
      is_verified: false,
      subscription_status: 'none',
      listing_credits: 0,
      free_listings_used: 0,
    }),
    { allowed: true }
  );

  assert.deepEqual(
    canUserSwitchStandardRole({
      role: 'instructor',
      is_verified: true,
      subscription_status: 'active',
      listing_credits: 2,
      free_listings_used: 3,
    }),
    { allowed: true }
  );

  assert.deepEqual(
    canUserSwitchStandardRole({
      role: 'super_admin',
      is_verified: true,
      subscription_status: 'active',
      listing_credits: 0,
      free_listings_used: 0,
    }),
    { allowed: false, reasonCode: 'super_admin' }
  );
});

test('getAvailableRoleChoices exposes super_admin strictly to verified super_admin owner only', () => {
  assert.deepEqual(
    getAvailableRoleChoices({
      isSuperAdmin: false,
      profileRole: 'student',
      isEmailVerified: true,
    }),
    ['student', 'parent', 'instructor', 'academy']
  );

  assert.deepEqual(
    getAvailableRoleChoices({
      isSuperAdmin: true,
      profileRole: 'student',
      isEmailVerified: true,
    }),
    ['student', 'parent', 'instructor', 'academy']
  );

  assert.deepEqual(
    getAvailableRoleChoices({
      isSuperAdmin: true,
      profileRole: 'super_admin',
      isEmailVerified: false,
    }),
    ['student', 'parent', 'instructor', 'academy']
  );

  assert.deepEqual(
    getAvailableRoleChoices({
      isSuperAdmin: true,
      profileRole: 'super_admin',
      isEmailVerified: true,
    }),
    ['student', 'parent', 'instructor', 'academy', 'super_admin']
  );
});

test('sanitizeStandardRoleSelection strips super_admin and invalid roles to standard fallback', () => {
  assert.equal(sanitizeStandardRoleSelection('super_admin'), 'student');
  assert.equal(sanitizeStandardRoleSelection('unknown', 'parent'), 'parent');
  assert.equal(sanitizeStandardRoleSelection('instructor'), 'instructor');
  assert.equal(sanitizeStandardRoleSelection('academy'), 'academy');
});

test('findQualifyingEnrollmentForRating requires approved, non-deleted, attended enrollment', () => {
  const base = {
    id: 'enr_1',
    student_id: 'stu_1',
    provider_id: 'prov_1',
    listing_id: 'lst_1',
    payment_status: 'approved' as const,
    attendance_status: 'attended' as const,
    sessions_consumed: 1,
    is_deleted: false,
  };

  assert.equal(
    findQualifyingEnrollmentForRating({
      enrollments: [base],
      raterUid: 'stu_1',
      targetType: 'listing',
      providerId: 'prov_1',
      listingId: 'lst_1',
    })?.id,
    'enr_1'
  );

  assert.equal(
    findQualifyingEnrollmentForRating({
      enrollments: [{ ...base, payment_status: 'pending_approval' }],
      raterUid: 'stu_1',
      targetType: 'provider',
      providerId: 'prov_1',
    }),
    null
  );

  assert.equal(
    findQualifyingEnrollmentForRating({
      enrollments: [{ ...base, attendance_status: 'scheduled', sessions_consumed: 0 }],
      raterUid: 'stu_1',
      targetType: 'provider',
      providerId: 'prov_1',
    }),
    null
  );

  assert.equal(
    findQualifyingEnrollmentForRating({
      enrollments: [{ ...base, listing_id: 'lst_other' }],
      raterUid: 'stu_1',
      targetType: 'listing',
      providerId: 'prov_1',
      listingId: 'lst_1',
    }),
    null
  );
});
