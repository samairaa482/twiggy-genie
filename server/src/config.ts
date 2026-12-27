import dotenv from 'dotenv';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
// Load .env from repo root or server dir
dotenv.config({ path: path.resolve(__dirname, '../../.env') });
dotenv.config({ path: path.resolve(__dirname, '../.env') });

export type Diet = 'veg' | 'jain' | 'eggetarian' | 'nonveg';

export interface CityInfo {
  name: string;
  lat: number;
  lng: number;
  defaultAddress: string;
}

export const CITIES: Record<string, CityInfo> = {
  Bengaluru: {
    name: 'Bengaluru',
    lat: 12.9716,
    lng: 77.5946,
    defaultAddress: '42 Indiranagar 100 Feet Road, Bengaluru 560038',
  },
  Mumbai: {
    name: 'Mumbai',
    lat: 19.076,
    lng: 72.8777,
    defaultAddress: '18 Bandra West Linking Road, Mumbai 400050',
  },
  Delhi: {
    name: 'Delhi',
    lat: 28.6139,
    lng: 77.209,
    defaultAddress: '24 Connaught Place Inner Circle, New Delhi 110001',
  },
  Hyderabad: {
    name: 'Hyderabad',
    lat: 17.385,
    lng: 78.4867,
    defaultAddress: '12 Jubilee Hills Road No. 36, Hyderabad 500033',
  },
  Chennai: {
    name: 'Chennai',
    lat: 13.0827,
    lng: 80.2707,
    defaultAddress: '9 T. Nagar Pondy Bazaar, Chennai 600017',
  },
  Pune: {
    name: 'Pune',
    lat: 18.5204,
    lng: 73.8567,
    defaultAddress: '15 Koregaon Park Lane 5, Pune 411001',
  },
};

export const CITY_NAMES = Object.keys(CITIES);

export function resolveCity(raw?: string | null): CityInfo {
  if (!raw) return CITIES.Bengaluru;
  const norm = raw.trim().toLowerCase();
  if (norm === 'bangalore' || norm === 'blr') return CITIES.Bengaluru;
  if (norm === 'bombay' || norm === 'bom') return CITIES.Mumbai;
  if (norm === 'new delhi' || norm === 'ncr' || norm === 'del') return CITIES.Delhi;
  if (norm === 'hyd') return CITIES.Hyderabad;
  if (norm === 'madras' || norm === 'maa') return CITIES.Chennai;
  if (norm === 'pnq') return CITIES.Pune;
  const exact = Object.values(CITIES).find((c) => c.name.toLowerCase() === norm);
  return exact ?? CITIES.Bengaluru;
}

export interface LlmConfig {
  provider: 'gemini' | 'groq' | 'openrouter' | 'ollama' | 'openai' | 'custom' | 'local';
  baseUrl?: string;
  apiKey?: string;
  model: string;
}

export function resolveLlmConfig(): LlmConfig {
  const requested = (process.env.LLM_PROVIDER || 'auto').toLowerCase();

  if (requested === 'local') {
    return { provider: 'local', model: 'twiggy-local-planner' };
  }

  const customBase = process.env.LLM_BASE_URL?.trim();
  const customKey = process.env.LLM_API_KEY?.trim();
  const customModel = process.env.LLM_MODEL?.trim();

  if ((requested === 'custom' || requested === 'auto') && customBase) {
    return {
      provider: 'custom',
      baseUrl: customBase.replace(/\/+$/, ''),
      apiKey: customKey || 'ollama',
      model: customModel || 'gpt-4o-mini',
    };
  }

  const geminiKey = process.env.GEMINI_API_KEY?.trim();
  if ((requested === 'gemini' || requested === 'auto') && geminiKey) {
    return {
      provider: 'gemini',
      baseUrl: 'https://generativelanguage.googleapis.com/v1beta/openai',
      apiKey: geminiKey,
      model: process.env.GEMINI_MODEL?.trim() || 'gemini-2.5-flash',
    };
  }

  const groqKey = process.env.GROQ_API_KEY?.trim();
  if ((requested === 'groq' || requested === 'auto') && groqKey) {
    return {
      provider: 'groq',
      baseUrl: 'https://api.groq.com/openai/v1',
      apiKey: groqKey,
      model: process.env.GROQ_MODEL?.trim() || 'llama-3.3-70b-versatile',
    };
  }

  const openrouterKey = process.env.OPENROUTER_API_KEY?.trim();
  if ((requested === 'openrouter' || requested === 'auto') && openrouterKey) {
    return {
      provider: 'openrouter',
      baseUrl: 'https://openrouter.ai/api/v1',
      apiKey: openrouterKey,
      model: process.env.OPENROUTER_MODEL?.trim() || 'meta-llama/llama-3.3-70b-instruct:free',
    };
  }

  const ollamaBase = process.env.OLLAMA_BASE_URL?.trim();
  if ((requested === 'ollama' || requested === 'auto') && ollamaBase) {
    return {
      provider: 'ollama',
      baseUrl: ollamaBase.replace(/\/+$/, ''),
      apiKey: 'ollama',
      model: process.env.OLLAMA_MODEL?.trim() || 'llama3.2',
    };
  }

  const openaiKey = process.env.OPENAI_API_KEY?.trim();
  if ((requested === 'openai' || requested === 'auto') && openaiKey) {
    return {
      provider: 'openai',
      baseUrl: 'https://api.openai.com/v1',
      apiKey: openaiKey,
      model: process.env.OPENAI_MODEL?.trim() || 'gpt-4o-mini',
    };
  }

  // Zero-key open fallback: deterministic tool-calling planner over real MCP tools
  return { provider: 'local', model: 'twiggy-local-planner' };
}

export const config = {
  port: Number(process.env.PORT || 3000),
  nodeEnv: process.env.NODE_ENV || 'development',
  corsOrigin: process.env.CORS_ORIGIN || '*',
  databaseUrl: process.env.DATABASE_URL?.trim() || '',
  pgliteDataDir: path.resolve(
    __dirname,
    '../..',
    process.env.PGLITE_DATA_DIR?.trim() || './data/pglite'
  ),
  datasetDir: path.resolve(
    __dirname,
    '../..',
    process.env.DATASET_DIR?.trim() || './data/raw/twiggy_genie_v1'
  ),
  webDistDir: path.resolve(__dirname, '../../web/dist'),
  orderSimStepMs: Math.max(1000, Number(process.env.ORDER_SIM_STEP_MS || 8000)),
  confirmationTtlMinutes: Math.max(1, Number(process.env.CONFIRMATION_TTL_MINUTES || 10)),
  highValueThreshold: 2000,
  sessionTtlDays: 30,
  evalTokenTtlHours: 24,
  get llm(): LlmConfig {
    return resolveLlmConfig();
  },
};
