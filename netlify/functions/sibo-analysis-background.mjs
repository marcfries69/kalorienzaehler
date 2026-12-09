// sibo-analysis-background.mjs
// Analysiert die SIBO-bewerteten Lebensmittel der letzten 30 Tage: die problematischsten
// Lebensmittel (Score, Häufigkeit, Menge) und verträglichere Alternativen. Background-
// Function wie nutrition-advisor-background: der Client legt einen analysis_jobs-Eintrag an,
// schickt die bereits aggregierten Lebensmittel mit und fragt den Job-Status ab.
//
// POST { jobId, foods: [{ name, score, reason, occurrences, days, amounts }], days: [{ date, index }] }

import { createClient } from '@supabase/supabase-js'
import { claudeText } from './lib/claudeText.mjs'
import { SIBO_RUBRIC } from './lib/siboRubric.mjs'

const SUPABASE_URL = 'https://fwsunbqvkvudmgjkjsbh.supabase.co'
const SUPABASE_ANON_KEY = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImZ3c3VuYnF2a3Z1ZG1namtqc2JoIiwicm9sZSI6ImFub24iLCJpYXQiOjE3NzE1ODY0OTEsImV4cCI6MjA4NzE2MjQ5MX0.5bZOef0bZL4U4eAwthM3JZas_AsjDWgsJwKWjO-RB3I'

const SCHEMA = {
  type: 'object',
  properties: {
    summary: { type: 'string' },
    problemFoods: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          name:         { type: 'string' },
          score:        { type: 'integer', enum: [1, 2, 3, 4, 5] },
          occurrences:  { type: 'integer' },
          why:          { type: 'string' },
          alternatives: { type: 'array', items: { type: 'string' } },
        },
        required: ['name', 'score', 'occurrences', 'why', 'alternatives'],
        additionalProperties: false,
      },
    },
    tips: { type: 'array', items: { type: 'string' } },
  },
  required: ['summary', 'problemFoods', 'tips'],
  additionalProperties: false,
}

const buildPrompt = (foods, days) => {
  const foodLines = foods.map(f =>
    `- ${f.name}: Score ${f.score} (${f.reason || '–'}), ${f.occurrences}× an ${f.days} Tagen` +
    (f.amounts?.length ? `, Mengen z. B. ${f.amounts.join(', ')}` : '')
  ).join('\n')
  const dayLines = days.map(d => `${d.date}: ${d.index != null ? d.index.toFixed(1) : '–'}`).join(', ')

  return `Du bist Ernährungsberater mit Schwerpunkt SIBO (Dünndarmfehlbesiedlung) und Low-FODMAP.
Analysiere, was der Nutzer in den letzten 30 Tagen gegessen hat. Er ist ausdauersportlich aktiv
(viel Radsport, dazu Krafttraining) und braucht an Trainingstagen reichlich Kohlenhydrate – Alternativen
müssen daher auch Energie liefern, vor allem verträgliche Kohlenhydratquellen.

Bewertungsskala der Lebensmittel:
${SIBO_RUBRIC}

LEBENSMITTEL DER LETZTEN 30 TAGE (sortiert nach Score, dann Häufigkeit):
${foodLines}

SIBO-TAGESINDEX DER LETZTEN 30 TAGE (1 = schlecht, 5 = gut verträglich):
${dayLines}

AUFGABE:
1. summary: 2-3 Sätze Gesamtbild – wie verträglich ist die Ernährung insgesamt, gibt es ein Muster?
2. problemFoods: die bis zu 8 problematischsten Lebensmittel. Gewichte Score UND Häufigkeit: ein
   Lebensmittel mit Score 2, das fast täglich gegessen wird, ist wichtiger als ein einmaliges mit Score 1.
   Fasse Varianten desselben Lebensmittels zusammen (z. B. verschiedene Weizenbrote). Je Eintrag:
   why = 1 Satz, warum es bei SIBO problematisch ist (FODMAP-Gruppe, Menge, versteckte Zutaten);
   alternatives = 2-3 konkrete, alltagstaugliche Alternativen mit Mengenhinweis, die verträglich sind
   (z. B. "Knoblauch-Öl statt Knoblauch", "Dinkel-Sauerteigbrot, 2 Scheiben").
3. tips: 3-5 praktische Hinweise, z. B. zu Portionsgrößen, FODMAP-Stacking (mehrere mäßige Lebensmittel
   in einer Mahlzeit addieren sich), versteckten Zutaten oder Abständen zwischen Mahlzeiten.

Schreibe auf Deutsch, konkret und ohne Diagnose. Hinweis auf ärztliche Abklärung nur, wenn ein Muster
dafür spricht.`
}

export default async (req) => {
  let jobId = null
  let supabase = null

  try {
    const apiKey = Netlify.env.get('ANTHROPIC_API_KEY')
    if (!apiKey) throw new Error('ANTHROPIC_API_KEY fehlt')

    supabase = createClient(SUPABASE_URL, SUPABASE_ANON_KEY)

    const { jobId: id, foods = [], days = [] } = await req.json()
    jobId = id
    if (!jobId) throw new Error('Kein jobId übergeben.')

    const updateJob = async (status, result = null, error = null) => {
      await supabase.from('analysis_jobs').update({
        status, result, error, updated_at: new Date().toISOString(),
      }).eq('id', jobId)
    }
    await updateJob('processing')

    if (foods.length === 0) throw new Error('Keine bewerteten Lebensmittel in den letzten 30 Tagen.')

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
        max_tokens:    16000,
        output_config: { effort: 'medium', format: { type: 'json_schema', schema: SCHEMA } },
        fallbacks:     'default',
        messages:      [{ role: 'user', content: buildPrompt(foods, days) }],
      }),
    })
    if (!res.ok) {
      const err = await res.text()
      throw new Error(`Claude API ${res.status}: ${err.slice(0, 200)}`)
    }

    const result = JSON.parse(claudeText(await res.json()))
    result.generatedAt = new Date().toISOString()
    await updateJob('done', result)
    console.log(`sibo-analysis BG: job ${jobId} done`)

  } catch (error) {
    console.error('sibo-analysis BG Fehler:', error.message)
    if (supabase && jobId) {
      await supabase.from('analysis_jobs').update({
        status: 'error', error: error.message, updated_at: new Date().toISOString(),
      }).eq('id', jobId)
    }
  }
}
