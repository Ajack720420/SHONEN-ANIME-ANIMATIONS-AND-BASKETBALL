import 'dotenv/config';
import express from 'express';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { GoogleGenAI } from '@google/genai';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const IS_PROD = process.env.NODE_ENV === 'production';

type LyriaMode = 'clip' | 'pro';

interface AudioGenerateRequestBody {
  prompt?: unknown;
  mode?: unknown;
}

function formatLyriaError(err: unknown): { status: number; message: string } {
  const raw = err instanceof Error ? err.message : String(err);
  const lower = raw.toLowerCase();

  if (
    lower.includes('api_key_invalid') ||
    lower.includes('api key not valid') ||
    lower.includes('unauthorized') ||
    lower.includes('401')
  ) {
    return {
      status: 401,
      message:
        'Your Gemini API key was rejected. Configure a valid billing-enabled GEMINI_API_KEY in Settings > Secrets to use Lyria 3.',
    };
  }

  if (
    lower.includes('permission_denied') ||
    lower.includes('billing') ||
    lower.includes('paid') ||
    lower.includes('403')
  ) {
    return {
      status: 403,
      message:
        'Lyria 3 music generation requires a paid, billing-enabled GEMINI_API_KEY configured in Settings > Secrets. Real-time procedural Combat SFX remains active without an API key.',
    };
  }

  if (lower.includes('resource_exhausted') || lower.includes('quota') || lower.includes('429')) {
    return {
      status: 429,
      message:
        'Lyria 3 quota or rate limit exceeded. Wait a moment or verify billing quota on your GEMINI_API_KEY in Settings > Secrets.',
    };
  }

  if (lower.includes('not found') || lower.includes('404')) {
    return {
      status: 404,
      message: `Selected Lyria 3 model is unavailable for this API key (${raw}).`,
    };
  }

  return {
    status: 500,
    message: raw || 'Lyria 3 audio generation failed unexpectedly.',
  };
}

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '4mb' }));

  app.get('/api/health', (_req, res) => {
    res.json({
      ok: true,
      hasGeminiKey: Boolean(process.env.GEMINI_API_KEY && process.env.GEMINI_API_KEY.trim().length > 0),
    });
  });

  app.post('/api/audio/generate', async (req, res) => {
    const body = (req.body ?? {}) as AudioGenerateRequestBody;
    const prompt = typeof body.prompt === 'string' ? body.prompt.trim() : '';
    const mode: LyriaMode = body.mode === 'pro' ? 'pro' : 'clip';

    if (prompt.length < 3 || prompt.length > 800) {
      res.status(400).json({
        error: 'Prompt must be between 3 and 800 characters.',
      });
      return;
    }

    const apiKey = process.env.GEMINI_API_KEY?.trim();
    if (!apiKey) {
      res.status(503).json({
        error:
          'GEMINI_API_KEY is not configured. Add a billing-enabled Gemini API key in Settings > Secrets to generate Lyria 3 tracks. Real-time procedural Combat SFX works immediately without an API key.',
      });
      return;
    }

    const model = mode === 'pro' ? 'lyria-3-pro-preview' : 'lyria-3-clip-preview';

    try {
      const ai = new GoogleGenAI({
        apiKey,
        httpOptions: {
          headers: {
            'User-Agent': 'aistudio-build',
          },
        },
      });

      const stream = await ai.models.generateContentStream({
        model,
        contents: prompt,
      });

      const audioChunks: Buffer[] = [];
      const textParts: string[] = [];
      let mimeType = 'audio/mpeg';

      for await (const chunk of stream) {
        const parts = chunk.candidates?.[0]?.content?.parts;
        if (!parts) continue;
        for (const part of parts) {
          if (part.inlineData?.data) {
            if (part.inlineData.mimeType) {
              mimeType = part.inlineData.mimeType;
            }
            audioChunks.push(Buffer.from(part.inlineData.data, 'base64'));
          } else if (typeof part.text === 'string' && part.text.trim()) {
            textParts.push(part.text);
          }
        }
      }

      if (audioChunks.length === 0) {
        res.status(502).json({
          error:
            textParts.join('\n').trim() ||
            'Lyria 3 completed the request without returning audio data. Try refining the prompt.',
        });
        return;
      }

      const audioBuffer = Buffer.concat(audioChunks);
      const audioBase64 = audioBuffer.toString('base64');

      res.json({
        audioDataUrl: `data:${mimeType};base64,${audioBase64}`,
        mimeType,
        lyrics: textParts.join('').trim(),
        model,
        durationHint: mode === 'pro' ? 'Full Track' : '~30s Clip',
        byteLength: audioBuffer.byteLength,
      });
    } catch (err) {
      const formatted = formatLyriaError(err);
      res.status(formatted.status).json({ error: formatted.message });
    }
  });

  if (!IS_PROD) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('/{*splat}', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`CourtRig server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start CourtRig server:', err);
  process.exit(1);
});
