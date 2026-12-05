import 'dotenv/config';
import express from 'express';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { GoogleGenAI, Type } from '@google/genai';
import {
  getLanguageMeta,
  isSupportedLanguage,
  normalizeAppLanguage,
} from './src/lib/languages.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const isProd = process.env.NODE_ENV === 'production';
const PORT = isProd ? Number(process.env.PORT || 3000) : 3000;

let geminiClient: GoogleGenAI | null = null;

function getGeminiClient(): GoogleGenAI | null {
  const apiKey = (process.env.GEMINI_API_KEY || '').trim();
  if (!apiKey) return null;
  if (!geminiClient) {
    geminiClient = new GoogleGenAI({
      apiKey,
      httpOptions: {
        headers: {
          'User-Agent': 'aistudio-build',
        },
      },
    });
  }
  return geminiClient;
}

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '256kb' }));

  app.post('/api/translate', async (req, res) => {
    try {
      const body = (req.body || {}) as {
        title?: unknown;
        description?: unknown;
        targetLang?: unknown;
      };

      const rawTarget = typeof body.targetLang === 'string' ? body.targetLang.trim().toLowerCase() : '';
      if (!rawTarget || !isSupportedLanguage(rawTarget)) {
        res.status(400).json({ error: 'Unsupported or missing target language.' });
        return;
      }
      const targetLang = normalizeAppLanguage(rawTarget, 'en');
      const targetMeta = getLanguageMeta(targetLang);

      const description = typeof body.description === 'string' ? body.description.trim() : '';
      const title = typeof body.title === 'string' ? body.title.trim() : '';

      if (!description && !title) {
        res.status(400).json({ error: 'Listing text to translate is empty.' });
        return;
      }
      if (Array.from(description).length > 15000 || Array.from(title).length > 2000) {
        res.status(400).json({ error: 'Listing text exceeds maximum allowed length.' });
        return;
      }

      const ai = getGeminiClient();
      if (!ai) {
        res.status(503).json({
          error: 'Translation service is unavailable because GEMINI_API_KEY is not configured on the server.',
        });
        return;
      }

      const payload = JSON.stringify({
        title,
        description,
      });

      const response = await ai.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents: `Translate the following educational marketplace listing JSON into ${targetMeta.englishName} (${targetMeta.nativeName}, language code "${targetMeta.code}").\n\n${payload}`,
        config: {
          systemInstruction:
            `You are a precise educational marketplace translator. Translate both "title" and "description" naturally and accurately into ${targetMeta.englishName} (${targetMeta.nativeName}). Preserve line breaks, bullet lists, numbers, currency names, and educational subject terms. If "title" is empty, return an empty string for translatedTitle. Also identify the original source language name in English in sourceLanguage.`,
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              translatedTitle: {
                type: Type.STRING,
                description: 'Translated listing title, or empty string if title was empty.',
              },
              translatedDescription: {
                type: Type.STRING,
                description: 'Translated listing description preserving line breaks and details.',
              },
              sourceLanguage: {
                type: Type.STRING,
                description: 'Detected source language name in English (e.g. Arabic, English, French).',
              },
            },
            required: ['translatedTitle', 'translatedDescription', 'sourceLanguage'],
          },
        },
      });

      const rawText = (response.text || '').trim();
      if (!rawText) {
        res.status(502).json({ error: 'Empty response from translation service.' });
        return;
      }

      const parsed = JSON.parse(rawText) as {
        translatedTitle?: string;
        translatedDescription?: string;
        sourceLanguage?: string;
      };

      res.json({
        translatedTitle: typeof parsed.translatedTitle === 'string' ? parsed.translatedTitle : title,
        translatedDescription:
          typeof parsed.translatedDescription === 'string'
            ? parsed.translatedDescription
            : description,
        sourceLanguage: typeof parsed.sourceLanguage === 'string' ? parsed.sourceLanguage : '',
        targetLang: targetMeta.code,
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Translation failed.';
      const status =
        msg.includes('API_KEY_INVALID') || msg.includes('PERMISSION_DENIED')
          ? 403
          : msg.includes('RESOURCE_EXHAUSTED')
          ? 429
          : 500;
      res.status(status).json({ error: msg });
    }
  });

  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.use((req, res, next) => {
      if (req.path.startsWith('/api/') || req.method !== 'GET') {
        next();
        return;
      }
      const indexPath = path.join(distDir, 'index.html');
      if (fs.existsSync(indexPath)) {
        res.sendFile(indexPath);
      } else {
        res.status(404).send('Build output not found.');
      }
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Sila server listening on http://0.0.0.0:${PORT}`);
  });
}

void startServer();
