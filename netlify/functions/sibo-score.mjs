/**
 * sibo-score.mjs
 * Bewertet Lebensmittel nach ihrer SIBO-Verträglichkeit (1-5), etwa Mahlzeiten, die vor
 * Einführung des SIBO-Scores erfasst wurden. Der Client schickt Pakete von höchstens
 * 25 Einträgen, damit ein Aufruf sicher innerhalb des Netlify-Timeouts bleibt.
 *
 * POST { items: [{ id, name, amount }] } → { scores: [{ id, score, reason }] }
 */
import { claudeText } from './lib/claudeText.mjs';
import { SIBO_RUBRIC } from './lib/siboRubric.mjs';

const MAX_ITEMS = 25;

const SCHEMA = {
  type: 'object',
  properties: {
    scores: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          id:     { type: 'string' },
          score:  { type: 'integer', enum: [1, 2, 3, 4, 5] },
          reason: { type: 'string' },
        },
        required: ['id', 'score', 'reason'],
        additionalProperties: false,
      },
    },
  },
  required: ['scores'],
  additionalProperties: false,
};

export default async (req) => {
  if (req.method !== 'POST') return Response.json({ error: 'Method not allowed' }, { status: 405 });

  try {
    const apiKey = Netlify.env.get('ANTHROPIC_API_KEY');
    if (!apiKey) return Response.json({ error: 'ANTHROPIC_API_KEY fehlt' }, { status: 500 });

    const { items } = await req.json();
    if (!Array.isArray(items) || items.length === 0) {
      return Response.json({ error: 'Keine Lebensmittel übergeben' }, { status: 400 });
    }
    if (items.length > MAX_ITEMS) {
      return Response.json({ error: `Höchstens ${MAX_ITEMS} Lebensmittel pro Aufruf` }, { status: 400 });
    }

    const list = items
      .map(i => `- id ${i.id}: ${i.name}${i.amount ? ` (${i.amount})` : ''}`)
      .join('\n');
    const prompt = `Bewerte jedes Lebensmittel nach seiner Verträglichkeit bei SIBO (Dünndarmfehlbesiedlung).

${SIBO_RUBRIC}

Fehlt die Menge, nimm eine übliche Portion an. Gib für jede id genau einen Eintrag zurück.

LEBENSMITTEL:
${list}`;

    const res = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: {
        'Content-Type':      'application/json',
        'x-api-key':         apiKey,
        'anthropic-version': '2023-06-01',
        'anthropic-beta':    'server-side-fallback-2026-07-01',
      },
      body: JSON.stringify({
        model:         'claude-opus-5-5',
        max_tokens:    8000,
        output_config: { effort: 'low', format: { type: 'json_schema', schema: SCHEMA } },
        fallbacks:     'default',
        messages:      [{ role: 'user', content: prompt }],
      }),
    });
    if (!res.ok) {
      const err = await res.text();
      throw new Error(`Claude API ${res.status}: ${err.slice(0, 200)}`);
    }

    const parsed = JSON.parse(claudeText(await res.json()));
    const known = new Set(items.map(i => String(i.id)));
    const scores = (parsed.scores || []).filter(s => known.has(String(s.id)));
    return Response.json({ scores });

  } catch (err) {
    console.error('sibo-score error:', err.message);
    return Response.json({ error: err.message }, { status: 500 });
  }
};
