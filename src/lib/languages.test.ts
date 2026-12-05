import test from 'node:test';
import assert from 'node:assert/strict';
import {
  filterSupportedLanguages,
  getLanguageDirection,
  getLanguageMeta,
  isRtlLanguage,
  isSupportedLanguage,
  normalizeAppLanguage,
  SUPPORTED_LANGUAGES,
} from './languages';

test('SUPPORTED_LANGUAGES contains all 20 required languages with native script names', () => {
  assert.equal(SUPPORTED_LANGUAGES.length, 20);
  const expectedCodes = [
    'ar', 'en', 'fr', 'es', 'de', 'tr', 'ru', 'zh', 'hi', 'ur',
    'id', 'ms', 'pt', 'it', 'ja', 'ko', 'fa', 'bn', 'nl', 'pl',
  ];
  const actualCodes = SUPPORTED_LANGUAGES.map((l) => l.code);
  for (const code of expectedCodes) {
    assert.ok(actualCodes.includes(code as typeof actualCodes[number]), `Missing language: ${code}`);
    assert.ok(isSupportedLanguage(code));
  }
  assert.equal(getLanguageMeta('ar').nativeName, 'العربية');
  assert.equal(getLanguageMeta('fr').nativeName, 'Français');
  assert.equal(getLanguageMeta('ja').nativeName, '日本語');
  assert.equal(getLanguageMeta('fa').nativeName, 'فارسی');
  assert.equal(getLanguageMeta('ur').nativeName, 'اردو');
});

test('getLanguageDirection enforces RTL strictly for ar, ur, fa and LTR for all others', () => {
  for (const item of SUPPORTED_LANGUAGES) {
    const expected = item.code === 'ar' || item.code === 'ur' || item.code === 'fa' ? 'rtl' : 'ltr';
    assert.equal(getLanguageDirection(item.code), expected);
    assert.equal(item.dir, expected);
    assert.equal(isRtlLanguage(item.code), expected === 'rtl');
  }
});

test('normalizeAppLanguage normalizes regional tags and falls back safely', () => {
  assert.equal(normalizeAppLanguage('ar-EG'), 'ar');
  assert.equal(normalizeAppLanguage('zh-CN'), 'zh');
  assert.equal(normalizeAppLanguage('pt_BR'), 'pt');
  assert.equal(normalizeAppLanguage('FA'), 'fa');
  assert.equal(normalizeAppLanguage('unknown', 'en'), 'en');
  assert.equal(normalizeAppLanguage(null, 'ar'), 'ar');
});

test('filterSupportedLanguages matches native script, English name, and ISO code', () => {
  assert.equal(filterSupportedLanguages('').length, 20);
  assert.deepEqual(
    filterSupportedLanguages('العربية').map((l) => l.code),
    ['ar']
  );
  assert.deepEqual(
    filterSupportedLanguages('spanish').map((l) => l.code),
    ['es']
  );
  assert.deepEqual(
    filterSupportedLanguages('ur').map((l) => l.code),
    ['tr', 'ur']
  );
  assert.ok(filterSupportedLanguages('اردو').some((l) => l.code === 'ur'));
  assert.equal(filterSupportedLanguages('zzz_no_match').length, 0);
});
