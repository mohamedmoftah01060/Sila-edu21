import test from 'node:test';
import assert from 'node:assert/strict';
import {
  USERNAME_IP_MAX_ATTEMPTS,
  USERNAME_KEY_MAX_ATTEMPTS,
  USERNAME_LOOKUP_GENERIC_ERROR,
  checkUsernameAvailabilityCore,
  extractClientIpHash,
  resolveUsernameToEmailCore,
  type RateLimitStore,
  type UsernameLookupDataSource,
} from './usernameLookup.js';

function createMemoryRateLimiter(): RateLimitStore {
  const buckets = new Map<string, { windowStart: number; count: number }>();
  return {
    async consumeBucket({ bucketKey, maxAttempts, windowMs, nowMs }) {
      const existing = buckets.get(bucketKey);
      const isFresh = !existing || nowMs - existing.windowStart >= windowMs;
      const windowStart = isFresh ? nowMs : existing.windowStart;
      const nextCount = isFresh ? 1 : existing.count + 1;
      if (nextCount > maxAttempts) {
        return { allowed: false, remaining: 0 };
      }
      buckets.set(bucketKey, { windowStart, count: nextCount });
      return { allowed: true, remaining: maxAttempts - nextCount };
    },
  };
}

test('resolveUsernameToEmailCore resolves existing username via private/info without leaking non-existent usernames', async () => {
  const rateLimiter = createMemoryRateLimiter();
  const dataSource: UsernameLookupDataSource = {
    async getUsernameUid(username) {
      if (username === 'teacher_sara') return 'uid_sara';
      if (username === 'no_email_user') return 'uid_no_email';
      return null;
    },
    async getPrivateEmail(uid) {
      return uid === 'uid_sara' ? 'sara@example.com' : null;
    },
  };

  const res = await resolveUsernameToEmailCore({
    rawUsername: '@Teacher_Sara',
    ipHash: 'ip_1',
    rateLimiter,
    dataSource,
    nowMs: 1_000_000,
  });
  assert.equal(res.email, 'sara@example.com');

  // Missing username vs missing email produce the exact same generic error (no enumeration)
  await assert.rejects(
    () =>
      resolveUsernameToEmailCore({
        rawUsername: 'does_not_exist',
        ipHash: 'ip_2',
        rateLimiter,
        dataSource,
        nowMs: 1_000_000,
      }),
    (err: { code?: string; message?: string }) =>
      err.code === 'invalid-argument' && err.message === USERNAME_LOOKUP_GENERIC_ERROR
  );

  await assert.rejects(
    () =>
      resolveUsernameToEmailCore({
        rawUsername: 'no_email_user',
        ipHash: 'ip_3',
        rateLimiter,
        dataSource,
        nowMs: 1_000_000,
      }),
    (err: { code?: string; message?: string }) =>
      err.code === 'invalid-argument' && err.message === USERNAME_LOOKUP_GENERIC_ERROR
  );
});

test('resolveUsernameToEmailCore enforces per-username and per-IP rate limits', async () => {
  const rateLimiter = createMemoryRateLimiter();
  const dataSource: UsernameLookupDataSource = {
    async getUsernameUid() {
      return null;
    },
    async getPrivateEmail() {
      return null;
    },
  };

  // Hit per-username limit across rotating IPs
  for (let i = 0; i < USERNAME_KEY_MAX_ATTEMPTS; i++) {
    await assert.rejects(() =>
      resolveUsernameToEmailCore({
        rawUsername: 'target_account',
        ipHash: `rotating_ip_${i}`,
        rateLimiter,
        dataSource,
        nowMs: 5_000_000,
      })
    );
  }
  await assert.rejects(
    () =>
      resolveUsernameToEmailCore({
        rawUsername: 'target_account',
        ipHash: 'brand_new_ip',
        rateLimiter,
        dataSource,
        nowMs: 5_000_000,
      }),
    (err: { code?: string }) => err.code === 'resource-exhausted'
  );

  // Hit per-IP limit across distinct usernames
  for (let i = 0; i < USERNAME_IP_MAX_ATTEMPTS; i++) {
    await assert.rejects(() =>
      resolveUsernameToEmailCore({
        rawUsername: `enum_user_${i}`,
        ipHash: 'single_attacker_ip',
        rateLimiter,
        dataSource,
        nowMs: 5_000_000,
      })
    );
  }
  await assert.rejects(
    () =>
      resolveUsernameToEmailCore({
        rawUsername: 'enum_user_final',
        ipHash: 'single_attacker_ip',
        rateLimiter,
        dataSource,
        nowMs: 5_000_000,
      }),
    (err: { code?: string }) => err.code === 'resource-exhausted'
  );
});

test('checkUsernameAvailabilityCore checks existence only without exposing email and extractClientIpHash hashes IPs', async () => {
  const rateLimiter = createMemoryRateLimiter();
  const dataSource: UsernameLookupDataSource = {
    async getUsernameUid(u) {
      return u === 'taken_name' ? 'uid_taken' : null;
    },
    async getPrivateEmail() {
      throw new Error('Must not query private email during availability check');
    },
  };

  const taken = await checkUsernameAvailabilityCore({
    rawUsername: 'taken_name',
    ipHash: 'ip_avail',
    rateLimiter,
    dataSource,
    nowMs: 2_000_000,
  });
  assert.deepEqual(taken, { available: false });

  const free = await checkUsernameAvailabilityCore({
    rawUsername: 'fresh_name',
    ipHash: 'ip_avail',
    rateLimiter,
    dataSource,
    nowMs: 2_000_000,
  });
  assert.deepEqual(free, { available: true });

  const h1 = extractClientIpHash({ forwardedFor: '203.0.113.10, 10.0.0.1' });
  const h2 = extractClientIpHash({ remoteAddress: '203.0.113.10' });
  assert.equal(h1, h2);
  assert.ok(!h1.includes('203.0.113.10'));
});
