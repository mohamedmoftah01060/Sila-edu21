import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildTranslationCacheKey,
  formatTranslatedBadgeLabel,
  parseTranslateApiResponse,
} from './listingTranslation';

test('buildTranslationCacheKey differentiates listing, target language, and content changes', () => {
  const k1 = buildTranslationCacheKey('lst_1', 'fr', 'Math', 'Algebra basics');
  const k2 = buildTranslationCacheKey('lst_1', 'es', 'Math', 'Algebra basics');
  const k3 = buildTranslationCacheKey('lst_1', 'fr', 'Math', 'Algebra advanced');
  assert.notEqual(k1, k2);
  assert.notEqual(k1, k3);
  assert.equal(k1, buildTranslationCacheKey('lst_1', 'fr', 'Math', 'Algebra basics'));
});

test('parseTranslateApiResponse validates payload and rejects empty responses', () => {
  const parsed = parseTranslateApiResponse(
    {
      translatedTitle: 'Cours de mathématiques',
      translatedDescription: 'Algèbre et géométrie',
      sourceLanguage: 'English',
    },
    'fr'
  );
  assert.equal(parsed.translatedTitle, 'Cours de mathématiques');
  assert.equal(parsed.translatedDescription, 'Algèbre et géométrie');
  assert.equal(parsed.sourceLanguage, 'English');
  assert.equal(parsed.targetLang, 'fr');

  assert.throws(() => parseTranslateApiResponse(null, 'fr'));
  assert.throws(() => parseTranslateApiResponse({ translatedTitle: '', translatedDescription: '' }, 'fr'));
});

test('formatTranslatedBadgeLabel injects native language name', () => {
  assert.equal(formatTranslatedBadgeLabel('ar', 'Translated to {lang}'), 'Translated to العربية');
  assert.equal(formatTranslatedBadgeLabel('ja', 'Translated to {lang}'), 'Translated to 日本語');
});
