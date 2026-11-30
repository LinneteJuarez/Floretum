import workbook from '../public/data/base_datos_flores_biocultural_dalia.xlsx';
import profiles from '../src/data/soundProfiles.json' with { type: 'json' };
import knowledge from './data/jardonosofia.json' with { type: 'json' };
import sonificacion from './data/sonificacion.json' with { type: 'json' };
import { askDalia, OpenRouterError, parseArchive } from './geniusLoci.js';

const supportData = { knowledge, sonificacion, profiles };
let book;

export default {
  async fetch(request, env) {
    const { pathname, origin } = new URL(request.url);
    if (pathname !== '/api/genius-loci') return env.ASSETS.fetch(request);

    if (request.method !== 'POST') {
      return Response.json({ error: 'Usa POST para consultar el archivo.' }, {
        status: 405,
        headers: { Allow: 'POST' },
      });
    }

    const input = await request.json().catch(() => null);
    if (!input || typeof input !== 'object' || Array.isArray(input)) {
      return Response.json({ error: 'Envía un objeto JSON válido.' }, { status: 400 });
    }
    if (!env.OPENROUTER_API_KEY?.trim()) {
      return Response.json({ error: 'Falta el secreto OPENROUTER_API_KEY en el Worker de Cloudflare.' }, { status: 503 });
    }

    try {
      book ??= parseArchive(workbook);
      const result = await askDalia(input, { env, origin, book, supportData, reportUnanswered: null });
      return Response.json(result);
    } catch (error) {
      if (error instanceof OpenRouterError) return Response.json({ error: error.message }, { status: 502 });
      if (error.message.startsWith('Faltan') || error.message.startsWith('El archivo no tiene')) {
        return Response.json({ error: error.message }, { status: 400 });
      }
      console.error('Error en Genius Loci', error);
      return Response.json({ error: 'No fue posible consultar el archivo de la dalia.' }, { status: 500 });
    }
  },
};
