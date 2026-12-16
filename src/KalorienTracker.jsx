import React, { useState, useEffect, useRef, useMemo } from 'react';
import {
  Loader2, Send, Plus, Trash2, Flame, ChevronDown, Calculator,
  X, Check, ChevronLeft, ChevronRight, Droplets, BarChart2, Calendar, TrendingUp, Target, Settings,
  Brain, Upload, Scale, Dumbbell, RefreshCw, Sparkles, Activity, FileDown, Bike, Zap, Utensils, Wind,
  Cloud, CloudOff, Camera, ImagePlus, Moon, Thermometer, Search, Info, HeartPulse, Stethoscope,
  CalendarRange,
} from 'lucide-react';
import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import { createClient } from '@supabase/supabase-js';

// Blood Analytics Supabase project — public anon key, read/write of this user's
// own nutrition_log rows only (same key already used in netlify/functions/sync-body.mjs).
const SUPABASE_URL = 'https://fwsunbqvkvudmgjkjsbh.supabase.co';
const SUPABASE_ANON_KEY = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImZ3c3VuYnF2a3Z1ZG1namtqc2JoIiwicm9sZSI6ImFub24iLCJpYXQiOjE3NzE1ODY0OTEsImV4cCI6MjA4NzE2MjQ5MX0.5bZOef0bZL4U4eAwthM3JZas_AsjDWgsJwKWjO-RB3I';
const NUTRITION_USER_ID = 'cff2bc0d-5205-4a90-8df9-463afe2065d8';

// Störfaktor-Marker — identisch zu MARKER_TYPES in der Blood-Analytics-App
// (src/components/NutritionSleepView.jsx). Beide Apps schreiben in dieselbe
// Tabelle `sick_days` (Spalte `type`, Migration 026). Neue Typen müssen in
// BEIDEN Apps, in MARKER_LABELS im Backend und im CHECK-Constraint stehen.
const MARKER_TYPES = [
  { type: 'sick',   label: 'Krank',        icon: '\u{1F912}',
    chipActive: 'bg-amber-100 border-amber-300 text-amber-700' },
  { type: 'stress', label: 'Hoher Stress', icon: '\u{1F525}',
    chipActive: 'bg-rose-100 border-rose-300 text-rose-700' },
];
const sbClient = createClient(SUPABASE_URL, SUPABASE_ANON_KEY);

const toDateKey = (d) => {
  const date = d instanceof Date ? d : new Date(d);
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
};

// ── Ernährungsberater: die 8 Zieldimensionen aus der KI-Antwort (siehe
// netlify/functions/lib/nutritionAdvisor.mjs) ─────────────────────────────
const ADVISOR_GOALS = [
  { key: 'performance', label: 'Performance (FTP/VO2max)' },
  { key: 'muscleBuild', label: 'Muskelaufbau' },
  { key: 'recovery',    label: 'Regeneration' },
  { key: 'immune',      label: 'Immunsystem' },
  { key: 'sleep',       label: 'Schlaf' },
  { key: 'apoB',        label: 'ApoB / LDL' },
  { key: 'weightLoss',  label: 'Gewicht' },
  { key: 'foodQuality', label: 'Lebensmittelqualität' },
];
const advisorStatusTone = (status) => ({
  gut:      { bg: 'bg-emerald-50 border-emerald-200', badge: 'bg-emerald-100 text-emerald-700', text: 'text-emerald-800' },
  beachten: { bg: 'bg-amber-50 border-amber-200',      badge: 'bg-amber-100 text-amber-700',      text: 'text-amber-800' },
  kritisch: { bg: 'bg-rose-50 border-rose-200',        badge: 'bg-rose-100 text-rose-700',        text: 'text-rose-800' },
}[status] || { bg: 'bg-slate-50 border-slate-200', badge: 'bg-slate-200 text-slate-500', text: 'text-slate-600' });

// ── Körper-Fotos: lokale Speicherung via IndexedDB ────────────────────────────
// Fotos sind sensible Daten – bewusst NICHT in einer Cloud-Datenbank abgelegt,
// sondern nur lokal im Browser. Die KI-Analyse bekommt die Bilder nur zur
// einmaligen, nicht-persistenten Auswertung übermittelt.
const PHOTO_DB_NAME  = 'kalorienzaehler-photos';
const PHOTO_DB_STORE = 'photos';

// Schema v2: ein Eintrag = eine Upload-Session (kann mehrere Bilder enthalten,
// z.B. Front-/Seiten-/Rückansicht vom selben Tag). keyPath "id" statt "date",
// da an einem Tag auch mehrere Sessions möglich sind.
const openPhotoDB = () => new Promise((resolve, reject) => {
  const req = indexedDB.open(PHOTO_DB_NAME, 2);
  req.onupgradeneeded = (e) => {
    const db = req.result;
    if (db.objectStoreNames.contains(PHOTO_DB_STORE)) {
      db.deleteObjectStore(PHOTO_DB_STORE); // altes Schema (keyPath "date") verwerfen
    }
    db.createObjectStore(PHOTO_DB_STORE, { keyPath: 'id' });
  };
  req.onsuccess = () => resolve(req.result);
  req.onerror   = () => reject(req.error);
});

const savePhotoRecord = async (record) => {
  const db = await openPhotoDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(PHOTO_DB_STORE, 'readwrite');
    tx.objectStore(PHOTO_DB_STORE).put(record);
    tx.oncomplete = () => resolve();
    tx.onerror    = () => reject(tx.error);
  });
};

const getAllPhotoRecords = async () => {
  const db = await openPhotoDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(PHOTO_DB_STORE, 'readonly');
    const req = tx.objectStore(PHOTO_DB_STORE).getAll();
    req.onsuccess = () => resolve((req.result || []).sort((a, b) => a.id.localeCompare(b.id)));
    req.onerror   = () => reject(req.error);
  });
};

const deletePhotoRecord = async (id) => {
  const db = await openPhotoDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(PHOTO_DB_STORE, 'readwrite');
    tx.objectStore(PHOTO_DB_STORE).delete(id);
    tx.oncomplete = () => resolve();
    tx.onerror    = () => reject(tx.error);
  });
};

// Verkleinert + komprimiert ein hochgeladenes Bild (max. 1024px, JPEG ~75%),
// damit IndexedDB-Speicher und Vision-API-Payload klein bleiben.
const compressImage = (file, maxDim = 1024, quality = 0.75) => new Promise((resolve, reject) => {
  const img = new Image();
  const reader = new FileReader();
  reader.onload = () => { img.src = reader.result; };
  reader.onerror = reject;
  img.onload = () => {
    let { width, height } = img;
    if (width > maxDim || height > maxDim) {
      const scale = maxDim / Math.max(width, height);
      width = Math.round(width * scale);
      height = Math.round(height * scale);
    }
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    canvas.getContext('2d').drawImage(img, 0, 0, width, height);
    resolve(canvas.toDataURL('image/jpeg', quality));
  };
  img.onerror = reject;
  reader.readAsDataURL(file);
});

// ── Konfigurierbare Regeln (Einstellungen) ────────────────────────────────────
// Alle Zahlen, die bisher über die Konversation hartkodiert wurden, leben jetzt hier als
// editierbare Defaults. Siehe Einstellungs-Modal (showRulesSettings) für die UI dazu.
const RULES_STORAGE_KEY = 'app-rules';
const DEFAULT_RULES = {
  // Kalorienmodell: Erhaltung = Grundumsatz + NEAT, Tagesziel ohne Sport = Erhaltung − Defizit.
  // maintenanceBase, kcalRestBase und kcalMinDaily werden daraus abgeleitet (withDerivedKcal).
  bmrBase:          1550, // Grundumsatz
  neatBase:          350, // Alltagsbewegung ohne Sport
  referenceDeficit:  100, // Tagesdefizit
  maintenanceBase:  1900, // = bmrBase + neatBase
  kcalRestBase:     1800, // = maintenanceBase − referenceDeficit (Basis, auf die Sport addiert wird)
  kcalMinDaily:     1800, // = kcalRestBase (Tagesziel-Untergrenze)
  stravaDeflation:  25,  // % Abzug auf Strava-Kalorien ohne kJ-Wert (Überschätzungskorrektur)
  macroRest:  { protein: 150, carbs: 150, fat: 66 }, // Ruhetag/Gehen
  macroTrain: { protein: 150, carbs: 200, fat: 85 }, // Krafttraining (ohne Cardio)
  macroCardio:     { protein: 150, carbs: 250, fat: 85 }, // Cardio-Tag (Laufen/Rad, ≤60min)
  macroCardioLong: { protein: 150, carbs: 350, fat: 85 }, // Cardio-Einheit >60min
  macroCycle: { protein: 150, carbs: 300, fat: 85 }, // VO2max-Rad (unabhängig von Dauer)
  fiberGoal: 40,          // Ballaststoffe gesamt/Tag
  fiberSolubleGoal: 10,   // davon mindestens löslich (cholesterinsenkend)
  satFatGoal: 17,         // Gesättigte Fettsäuren – feste Tagesgrenze in g (LDL-Ziel)
  carbHour1:     40, // g/h, 1. Stunde (moderat)
  carbHour2:     60, // g/h, 2. Stunde (moderat)
  carbHour3plus: 80, // g/h, ab 3. Stunde (moderat)
  carbIntense:   80, // g/h, sehr intensiv (Z4/Z5/Z6) von Beginn an
};

// Erzwungene Migration auf die neue Erhaltungs-/Defizit-Basis (2100/1900/200), das
// Ballaststoff-Ziel (40g, davon 10g löslich) und die feste Gesättigt-Fett-Grenze (17g),
// unabhängig vom vorherigen Wert. Ein Abgleich gegen die alten Defaults reicht NICHT –
// wer die Regeln vorher schon einmal manuell angepasst hatte, wird von einem exakten
// Default-Vergleich nie erfasst und bleibt sonst dauerhaft auf falschen Werten stehen.
// Über eine Versionsnummer läuft das genau EINMAL pro Gerät; danach sind erneute
// manuelle Anpassungen wieder verbindlich.
const RULES_MIGRATION_VERSION = 9;

// Erhaltung, Tagesziel ohne Sport und Untergrenze folgen immer aus Grundumsatz, NEAT und
// Defizit – so können die drei Werte nicht mehr auseinanderlaufen.
const withDerivedKcal = (r) => {
  const maintenanceBase = Math.round((r.bmrBase || 0) + (r.neatBase || 0));
  const kcalRestBase = maintenanceBase - Math.round(r.referenceDeficit || 0);
  return { ...r, maintenanceBase, kcalRestBase, kcalMinDaily: kcalRestBase };
};

// Gewichts-Monitor: Trend der letzten 4 Wochen gegen einen Zielkorridor "leicht sinkend".
// Zu schneller Verlust (oder Verlust an Magermasse) ist ein RED-S-Warnsignal bei hohem
// Trainingsumfang. Grenzen in % Körpergewicht pro Woche.
const MONITOR_WINDOW_DAYS   = 28;
const MONITOR_MIN_WEIGHTS   = 6;
const MONITOR_MIN_SPAN      = 14;
const MONITOR_MAX_LOSS_PCT  = 0.7;  // schneller als 0,7 %/Woche → zu schnell
const MONITOR_MIN_LOSS_PCT  = 0.05; // langsamer → stagniert
const MONITOR_GAIN_PCT      = 0.15; // Zunahme darüber → steigend
const MONITOR_LEAN_LOSS_KG  = 0.2;  // Magermasse-Verlust pro Woche, ab dem gewarnt wird
const KCAL_PER_KG           = 7700; // Energiegehalt Körpergewebe (Mischwert) für den Soll-Trend

// ── Gewichts-Monitor ──────────────────────────────────────────────────────────
// Die erfasste Aufnahme ist nicht vollständig genug, um daraus den Verbrauch abzuleiten.
// Stattdessen wird nur der Gewichtsverlauf beobachtet: Bei Tagesziel = Erhaltung − Defizit
// soll das Gewicht leicht sinken, aber nicht schnell (RED-S-Schutz bei hohem Trainings-
// umfang). Trend per Regression über 4 Wochen, Fett- und Magermasse getrennt.
const computeWeightMonitor = (bodyMeasurements, referenceDeficit, todayKey) => {
  const start = new Date(); start.setDate(start.getDate() - (MONITOR_WINDOW_DAYS - 1));
  const startKey = toDateKey(start);
  const ms = bodyMeasurements.filter(m => m.weight != null && m.date >= startKey && m.date <= todayKey);
  const dayOf  = (m) => (new Date(m.date + 'T12:00:00') - start) / 86400000;
  const spanOf = (list) => (list.length ? Math.max(...list.map(dayOf)) - Math.min(...list.map(dayOf)) : 0);
  const expectedKgWeek = -(referenceDeficit * 7) / KCAL_PER_KG;
  if (ms.length < MONITOR_MIN_WEIGHTS || spanOf(ms) < MONITOR_MIN_SPAN) {
    return {
      status: 'insufficient', weightCount: ms.length, expectedKgWeek,
      message: `Noch zu wenige Messungen für einen Trend (${ms.length} in 4 Wochen, mind. ${MONITOR_MIN_WEIGHTS} über ${MONITOR_MIN_SPAN} Tage).`,
    };
  }
  const slopeOf = (list, val) => {
    const pts = list.map(m => [dayOf(m), val(m)]);
    const mx = pts.reduce((a, p) => a + p[0], 0) / pts.length;
    const my = pts.reduce((a, p) => a + p[1], 0) / pts.length;
    return pts.reduce((a, p) => a + (p[0] - mx) * (p[1] - my), 0)
         / pts.reduce((a, p) => a + (p[0] - mx) ** 2, 0);
  };
  const kgWeek    = slopeOf(ms, m => m.weight) * 7;
  const avgWeight = ms.reduce((a, m) => a + m.weight, 0) / ms.length;
  const pctWeek   = (kgWeek / avgWeight) * 100;
  const withFat   = ms.filter(m => m.fatPct != null);
  const hasComp   = withFat.length >= MONITOR_MIN_WEIGHTS && spanOf(withFat) >= MONITOR_MIN_SPAN;
  const fatKgWeek  = hasComp ? slopeOf(withFat, m => m.weight * m.fatPct / 100) * 7 : null;
  const leanKgWeek = hasComp ? slopeOf(withFat, m => m.weight * (1 - m.fatPct / 100)) * 7 : null;
  const fmt = (v) => `${v >= 0 ? '+' : '−'}${Math.abs(v).toFixed(2).replace('.', ',')} kg/Woche`;

  let status, message;
  if (pctWeek < -MONITOR_MAX_LOSS_PCT) {
    status = 'too_fast';
    message = `Gewicht sinkt zu schnell (${fmt(kgWeek)}) – RED-S-Risiko. Tagesziel um 150–250 kcal anheben, vor allem an Trainingstagen.`;
  } else if (kgWeek < 0 && leanKgWeek != null && leanKgWeek < -MONITOR_LEAN_LOSS_KG) {
    status = 'lean_loss';
    message = `Magermasse sinkt (${fmt(leanKgWeek)}) – Defizit verkleinern, Protein und Kohlenhydrate rund ums Training sichern.`;
  } else if (pctWeek <= -MONITOR_MIN_LOSS_PCT) {
    status = 'on_track';
    message = `Im Zielkorridor: Gewicht sinkt leicht (${fmt(kgWeek)}).`;
  } else if (pctWeek <= MONITOR_GAIN_PCT) {
    status = 'stalled';
    message = `Gewicht stabil (${fmt(kgWeek)}) – leicht sinkend ist noch nicht erreicht. Weiter konsequent erfassen; bleibt es so, Defizit leicht erhöhen.`;
  } else {
    status = 'gaining';
    message = `Gewicht steigt (${fmt(kgWeek)}) – vermutlich werden nicht alle Kalorien erfasst oder Grundumsatz/NEAT sind zu hoch angesetzt.`;
  }
  return {
    status, message, kgWeek, pctWeek, fatKgWeek, leanKgWeek, expectedKgWeek,
    weightCount: ms.length, avgWeight,
    redSRisk: status === 'too_fast' || status === 'lean_loss',
  };
};

// ── Energieverfügbarkeit (RED-S) ──────────────────────────────────────────────
// Kalorien, die nach dem Training für den Körper übrig bleiben, pro kg Magermasse:
// (Aufnahme − Sportkalorien) / Magermasse. Unter ~30 kcal/kg leiden Leistung, Erholung und
// Hormonhaushalt. Ausgewertet werden die letzten 7 vollständigen Tage; Tage unter 1500 kcal
// gelten als unvollständig erfasst und würden den Wert fälschlich drücken.
const EA_WINDOW_DAYS = 7;
const EA_MIN_DAYS    = 4;
const EA_LOW         = 30;  // kcal/kg Magermasse
const EA_WARN_DAYS   = 3;  // so viele Tage unter EA_LOW im Fenster → Warnung
const EA_MIN_INTAKE  = 1500;

// Magermasse (FFM) aus den letzten 5 Körperfett-Messungen – direkt erfasst (fatFreeMassKg)
// oder aus Gewicht × (1 − KFA) abgeleitet. Gemittelt, damit eine einzelne Messabweichung
// die Energieverfügbarkeit nicht verzerrt.
const computeFfm = (bodyMeasurements) => {
  const ffmValues = [...bodyMeasurements]
    .sort((a, b) => a.date.localeCompare(b.date))
    .map(m => m.fatFreeMassKg || (m.weight && m.fatPct != null ? m.weight * (1 - m.fatPct / 100) : null))
    .filter(v => v > 0)
    .slice(-5);
  if (ffmValues.length === 0) return null;
  return ffmValues.reduce((a, v) => a + v, 0) / ffmValues.length;
};

const computeEnergyAvailability = (history, trainingDays, bodyMeasurements, todayKey) => {
  const ffm = computeFfm(bodyMeasurements);
  if (ffm == null) return { status: 'insufficient', message: 'Keine Körperfett-Messung für die Magermasse vorhanden.' };

  const sportByDate = {};
  trainingDays.forEach(t => { sportByDate[t.date] = t.totalCalories || 0; });
  const days = [];
  for (let i = 1; i <= EA_WINDOW_DAYS; i++) {
    const d = new Date(todayKey + 'T12:00:00'); d.setDate(d.getDate() - i);
    const key = toDateKey(d);
    const meals = (history[key] || []).filter(m => !m.isAutoCorrection && !m.isExcluded);
    const intake = meals.reduce((s, m) => s + (m.kcal || 0), 0);
    if (intake < EA_MIN_INTAKE) continue;
    const sport = sportByDate[key] || 0;
    days.push({ date: key, intake: Math.round(intake), sport: Math.round(sport), ea: (intake - sport) / ffm });
  }
  if (days.length < EA_MIN_DAYS) {
    return { status: 'insufficient', ffm, days, message: `Zu wenige vollständig erfasste Tage (${days.length} von ${EA_WINDOW_DAYS}, mind. ${EA_MIN_DAYS}).` };
  }
  const avg = days.reduce((s, d) => s + d.ea, 0) / days.length;
  const lowDays = days.filter(d => d.ea < EA_LOW).length;
  const low = lowDays >= EA_WARN_DAYS;
  const fmt = (v) => v.toFixed(1).replace('.', ',');
  return {
    status: low ? 'low' : 'ok', ffm, days, avg, lowDays, redSRisk: low,
    message: low
      ? `Energieverfügbarkeit an ${lowDays} von ${days.length} Tagen unter ${EA_LOW} kcal/kg Magermasse (Ø ${fmt(avg)}) – RED-S-Risiko. An Trainingstagen 200–300 kcal mehr, vor allem Kohlenhydrate rund ums Training.`
      : `Energieverfügbarkeit Ø ${fmt(avg)} kcal/kg Magermasse (Ziel ≥ ${EA_LOW})${lowDays ? `, ${lowDays} von ${days.length} Tagen darunter` : ''}.`,
  };
};

const loadRules = () => {
  try {
    const saved = JSON.parse(localStorage.getItem(RULES_STORAGE_KEY) || 'null');
    if (!saved) return withDerivedKcal({ ...DEFAULT_RULES, __migrationVersion: RULES_MIGRATION_VERSION });
    if (saved.__migrationVersion === 7 || saved.__migrationVersion === 8) {
      // v9: Kalorienmodell Grundumsatz + NEAT − Defizit, Selbstkalibrierung entfernt.
      // Übrige Regeln (Makros, Ballaststoffe, …) bleiben unangetastet.
      saved.bmrBase            = DEFAULT_RULES.bmrBase;
      saved.neatBase           = DEFAULT_RULES.neatBase;
      saved.referenceDeficit   = DEFAULT_RULES.referenceDeficit;
      saved.__migrationVersion = RULES_MIGRATION_VERSION;
      localStorage.setItem('calorie-goal', String(DEFAULT_RULES.kcalRestBase));
      localStorage.removeItem('ki-result');
      localStorage.setItem(RULES_STORAGE_KEY, JSON.stringify(withDerivedKcal(saved)));
    }
    if (!(saved.__migrationVersion >= RULES_MIGRATION_VERSION)) {
      saved.bmrBase           = DEFAULT_RULES.bmrBase;
      saved.neatBase          = DEFAULT_RULES.neatBase;
      saved.maintenanceBase   = DEFAULT_RULES.maintenanceBase;
      saved.kcalMinDaily      = DEFAULT_RULES.kcalMinDaily;
      saved.kcalRestBase      = DEFAULT_RULES.kcalRestBase;
      saved.referenceDeficit  = DEFAULT_RULES.referenceDeficit;
      saved.fiberGoal         = DEFAULT_RULES.fiberGoal;
      saved.fiberSolubleGoal  = DEFAULT_RULES.fiberSolubleGoal;
      saved.satFatGoal        = DEFAULT_RULES.satFatGoal;
      saved.__migrationVersion = RULES_MIGRATION_VERSION;
      // calorieGoal wirkt in mehreren Berechnungen als Fallback vor kcalRestBase – ein alter
      // Wert würde die gerade erzwungene Migration sonst wieder überschreiben.
      localStorage.setItem('calorie-goal', String(DEFAULT_RULES.kcalRestBase));
      localStorage.removeItem('ki-result');
      localStorage.setItem(RULES_STORAGE_KEY, JSON.stringify(saved));
    }
    delete saved.useKjForPowerRides; // Regel jetzt fest: kJ immer 1:1, kein Vergleich mehr
    delete saved.satFatMaxPct; // ersetzt durch satFatGoal (feste Gramm-Grenze statt Prozent)
    delete saved.autoCalibrate; // Selbstkalibrierung entfernt (Aufnahme-Daten unvollständig)
    delete saved.calibrateGoal;
    return withDerivedKcal({
      ...DEFAULT_RULES,
      ...saved,
      macroRest:  { ...DEFAULT_RULES.macroRest,  ...(saved.macroRest  || {}) },
      macroTrain: { ...DEFAULT_RULES.macroTrain, ...(saved.macroTrain || {}) },
      macroCardio:     { ...DEFAULT_RULES.macroCardio,     ...(saved.macroCardio     || {}) },
      macroCardioLong: { ...DEFAULT_RULES.macroCardioLong, ...(saved.macroCardioLong || {}) },
      macroCycle: { ...DEFAULT_RULES.macroCycle, ...(saved.macroCycle || {}) },
    });
  } catch { return withDerivedKcal({ ...DEFAULT_RULES }); }
};

// ── SIBO-Verträglichkeit (1 = schlecht, 5 = gut verträglich) ─────────────────
const SIBO_STYLES = {
  5: { label: 'gut verträglich',      badge: 'bg-emerald-500', soft: 'bg-emerald-50 border-emerald-200 text-emerald-800' },
  4: { label: 'meist gut verträglich', badge: 'bg-lime-500',   soft: 'bg-lime-50 border-lime-200 text-lime-800' },
  3: { label: 'mäßig verträglich',    badge: 'bg-amber-500',   soft: 'bg-amber-50 border-amber-200 text-amber-800' },
  2: { label: 'weniger verträglich',  badge: 'bg-orange-500',  soft: 'bg-orange-50 border-orange-200 text-orange-800' },
  1: { label: 'schlecht verträglich', badge: 'bg-rose-600',    soft: 'bg-rose-50 border-rose-200 text-rose-800' },
};
const siboStyle = (v) => SIBO_STYLES[Math.min(5, Math.max(1, Math.round(v)))];
const siboFmt = (v) => String(Math.round(v * 10) / 10).replace('.', ',');
const SIBO_WINDOW_DAYS = 30;
const SIBO_BATCH = 25; // = MAX_ITEMS in sibo-score.mjs

// Bewertet wird pro Bestandteil; Mahlzeiten ohne Bestandteile tragen den Score selbst.
const siboItemsOfMeal = (m) => (Array.isArray(m.components) && m.components.length > 0 ? m.components : [m]);
const isRealMeal = (m) => !m.isAutoCorrection && !m.isExcluded;
const siboKey = (name, amount) => `${(name || '').trim().toLowerCase()}|${(amount || '').trim().toLowerCase()}`;

// Index über mehrere Lebensmittel: Durchschnitt, aber höchstens einen Punkt über dem
// schlechtesten – ein einzelnes schlecht verträgliches Lebensmittel kann allein Beschwerden
// auslösen und darf im Schnitt vieler gut verträglicher nicht untergehen.
const siboIndexOf = (items) => {
  const scored = items.filter(i => i.siboScore >= 1);
  if (scored.length === 0) return null;
  const avg = scored.reduce((s, i) => s + i.siboScore, 0) / scored.length;
  const worst = Math.min(...scored.map(i => i.siboScore));
  return {
    index: Math.round(Math.min(avg, worst + 1) * 10) / 10,
    count: scored.length,
    triggers: scored.filter(i => i.siboScore <= 2).sort((a, b) => a.siboScore - b.siboScore),
  };
};
const siboDayIndex = (meals) => siboIndexOf((meals || []).filter(isRealMeal).flatMap(siboItemsOfMeal));

const SiboBadge = ({ score, reason, prefix = 'SIBO ' }) => {
  if (!(score >= 1)) return null;
  const st = siboStyle(score);
  return (
    <span
      className={`px-2 py-0.5 rounded-full text-white text-xs font-bold mono flex-shrink-0 ${st.badge}`}
      title={`SIBO: ${st.label}${reason ? ` – ${reason}` : ''}`}
    >
      {prefix}{siboFmt(score)}
    </span>
  );
};

// ── Mikronährstoff-Tagesziele (DGE-Referenzwerte) ────────────────────────────
const MICRO_TARGETS = [
  { key: 'calcium',    label: 'Kalzium',     unit: 'mg',  goal: 1000, color: 'sky',     emoji: '🦴' },
  { key: 'iron',       label: 'Eisen',       unit: 'mg',  goal: 14,   color: 'red',     emoji: '🩸' },
  { key: 'magnesium',  label: 'Magnesium',   unit: 'mg',  goal: 375,  color: 'teal',    emoji: '⚡' },
  { key: 'zinc',       label: 'Zink',        unit: 'mg',  goal: 10,   color: 'indigo',  emoji: '🔬' },
  { key: 'potassium',  label: 'Kalium',      unit: 'mg',  goal: 3500, color: 'orange',  emoji: '🍌' },
  { key: 'vitaminC',   label: 'Vitamin C',   unit: 'mg',  goal: 100,  color: 'yellow',  emoji: '🍊' },
  { key: 'vitaminD',   label: 'Vitamin D',   unit: 'µg',  goal: 20,   color: 'amber',   emoji: '☀️' },
  { key: 'vitaminB12', label: 'Vitamin B12', unit: 'µg',  goal: 4,    color: 'violet',  emoji: '💊' },
  { key: 'folate',     label: 'Folsäure',    unit: 'µg',  goal: 300,  color: 'lime',    emoji: '🥦' },
];

// ── Körper-Verlauf-Chart: wählbare Kennzahlen ────────────────────────────────
const BODY_METRICS = [
  { key: 'weight',      label: 'Gewicht',        unit: 'kg', color: '#3b82f6', goalKey: 'weight',      decimals: 1, lowerIsBetter: false },
  { key: 'fatPct',      label: 'KFA',            unit: '%',  color: '#f97316', goalKey: 'fatPct',      decimals: 1, lowerIsBetter: true  },
  { key: 'visceralFat', label: 'Viszerales Fett', unit: '',   color: '#ef4444', goalKey: 'visceralFat', decimals: 0, lowerIsBetter: true  },
  { key: 'musclePct',   label: 'Muskelmasse',    unit: '%',  color: '#10b981', goalKey: 'musclePct',   decimals: 1, lowerIsBetter: false },
];

const DEFAULT_PRESETS = {
  rest:       { label: 'Rest Day',    emoji: '😴', kcal: 1800, proteinPct: 35, carbsPct: 30, fatPct: 35, fiberG: 25 },
  active:     { label: 'Active Day',  emoji: '🏃', kcal: 2200, proteinPct: 30, carbsPct: 45, fatPct: 25, fiberG: 30 },
  veryActive: { label: 'Very Active', emoji: '🔥', kcal: 2700, proteinPct: 25, carbsPct: 55, fatPct: 20, fiberG: 35 },
};

const KalorienTracker = () => {
  const todayKey = toDateKey(new Date());

  const [history, setHistory] = useState({});
  const [waterHistory, setWaterHistory] = useState({});
  // Wird erst true, nachdem der initiale Supabase-Pull durchgelaufen ist – der
  // Auto-Backfill-Effekt (unten) darf vergangene Tage erst danach bewerten.
  const initialPullDoneRef = useRef(false);
  const [pullTick, setPullTick] = useState(0);
  const [selectedDate, setSelectedDate] = useState(() => toDateKey(new Date()));
  const [activeTab, setActiveTab] = useState('day');
  const [monthOffset, setMonthOffset] = useState(0); // 0 = aktueller Monat, -1 = Vormonat, ...
  const [weekOffset, setWeekOffset] = useState(0); // 0 = aktuelle 7-Tage-Periode, -1 = vorherige, ...
  const [quarterOffset, setQuarterOffset] = useState(0); // 0 = letzte 3 Monate, -1 = die 3 Monate davor, ...
  const [input, setInput] = useState('');
  const [manualMealTime, setManualMealTime] = useState('12:00'); // Uhrzeit beim Nacherfassen vergangener Tage
  const [pendingFoodAnalysis, setPendingFoodAnalysis] = useState(null); // KI-Schätzung wartet auf Freigabe
  const [loadingFoodPhoto, setLoadingFoodPhoto] = useState(false);
  const foodPhotoRef = useRef(null);
  const [loading, setLoading] = useState(false);
  const [savedFlash, setSavedFlash] = useState(false);
  const [loadingInitial, setLoadingInitial] = useState(true);
  const [expandedMealId, setExpandedMealId] = useState(null);
  const [calorieGoal, setCalorieGoal] = useState(1800);
  const [showCalculator, setShowCalculator] = useState(false);
  const [calculatorData, setCalculatorData] = useState({
    gender: 'male', age: '', weight: '', height: '', activity: '1.2', goal: 'maintain'
  });
  const [calculatedGoal, setCalculatedGoal] = useState(null);
  const [macroGoals, setMacroGoals] = useState({ proteinPct: 30, carbsPct: 40, fatPct: 30, fiberG: 30 });
  const [showMacroGoals, setShowMacroGoals] = useState(false);
  const [showMicronutrients, setShowMicronutrients] = useState(false);
  const [macroDraft, setMacroDraft] = useState(null);
  const [presets, setPresets] = useState(DEFAULT_PRESETS);
  const [activePreset, setActivePreset] = useState(null);
  const [showPresetSettings, setShowPresetSettings] = useState(false);
  const [presetDraft, setPresetDraft] = useState(null);
  const [editingPresetKey, setEditingPresetKey] = useState('rest');

  // ── Body Tracking ────────────────────────────────────────────────────────────
  const [bodyMeasurements, setBodyMeasurements] = useState([]);
  const [bodyGoals, setBodyGoals] = useState({ weight: null, musclePct: null, fatPct: null, visceralFat: null });
  const [showBodyModal, setShowBodyModal] = useState(false);
  const [showBodyGoalsModal, setShowBodyGoalsModal] = useState(false);
  const [bodyDraft, setBodyDraft] = useState({ date: toDateKey(new Date()), weight: '', fatPct: '', musclePct: '', muscleMassKg: '', visceralFat: '', bmi: '' });
  const [bodyGoalsDraft, setBodyGoalsDraft] = useState({ weight: '', musclePct: '', fatPct: '', visceralFat: '' });
  const [bodyInputMode, setBodyInputMode] = useState('manual'); // 'manual' | 'screenshot'
  const [bodyScreenshotPreview, setBodyScreenshotPreview] = useState(null);
  const [loadingBody, setLoadingBody] = useState(false);
  const [showBodyHistory, setShowBodyHistory] = useState(false);
  const [bodyChartRange, setBodyChartRange] = useState('weeks'); // 'weeks' | 'months'
  const [bodyChartMetric, setBodyChartMetric] = useState('weight'); // weight | fatPct | visceralFat | musclePct

  // ── Körper-Fotos (KI-Analyse) ─────────────────────────────────────────────────
  const [bodyPhotos, setBodyPhotos] = useState([]); // [{date, image, assessment}], aus IndexedDB
  const [loadingPhotoAnalysis, setLoadingPhotoAnalysis] = useState(false);
  const [photoAnalysisError, setPhotoAnalysisError] = useState(null);
  const [viewingPhoto, setViewingPhoto] = useState(null); // record zum Vergrößert-Anzeigen
  const photoFileRef = useRef(null);
  const [isDraggingPhoto, setIsDraggingPhoto] = useState(false);
  const [showPdfMenu, setShowPdfMenu] = useState(false);
  const [pdfFrom, setPdfFrom] = useState(() => { const d = new Date(); d.setDate(d.getDate() - 13); return toDateKey(d); });
  const [pdfTo, setPdfTo]     = useState(() => toDateKey(new Date()));
  const [pdfDetailed, setPdfDetailed] = useState(false); // alle Mahlzeiten im Detail anhängen
  const [coachAnalysis, setCoachAnalysis] = useState(null);
  const [loadingCoach, setLoadingCoach] = useState(false);
  const [chatMessages, setChatMessages] = useState([]); // {role:'user'|'assistant', content:string}
  const [chatInput, setChatInput] = useState('');
  const [loadingChat, setLoadingChat] = useState(false);
  const chatEndRef = useRef(null);
  // Cycling Nutrition
  const [cyclingBlocks, setCyclingBlocks] = useState([{ zone: 'Z2', minutes: 60 }]);
  const [cyclingFtp, setCyclingFtp] = useState('');
  const [cyclingWeight, setCyclingWeight] = useState(''); // leer = aus Körperdaten
  const [cyclingResult, setCyclingResult] = useState(null);
  const [loadingCycling, setLoadingCycling] = useState(false);
  const [cyclingError, setCyclingError] = useState(null);
  const [loadingRideSync, setLoadingRideSync] = useState(false);
  const [syncedRide, setSyncedRide] = useState(null); // zuletzt synchronisierte Strava-Einheit
  const [claudeCopied, setClaudeCopied] = useState(null); // 'training' | 'data' | null
  // ── Ernährung × Schlaf/Recovery ──────────────────────────────────────────
  const [sleepQuick, setSleepQuick] = useState(null);
  const [loadingSleepQuick, setLoadingSleepQuick] = useState(false);
  const [sleepQuickError, setSleepQuickError] = useState(null);
  const [dayMarkers, setDayMarkers] = useState([]);   // [{date, type, note}]
  const [sickDraftDate, setSickDraftDate] = useState(() => toDateKey(new Date()));
  const [sickDraftNote, setSickDraftNote] = useState('');
  const [sickDraftType, setSickDraftType] = useState('sick');
  const [markerBusy, setMarkerBusy] = useState(null);
  const [savingSick, setSavingSick] = useState(false);
  const [deepStatus, setDeepStatus] = useState(null); // null | 'running' | 'done' | 'error'
  const [deepResult, setDeepResult] = useState(null);
  const [deepError, setDeepError] = useState(null);
  // ── Ernährungsberater ("Berater"-Tab) ────────────────────────────────────
  const [advisorResult, setAdvisorResult] = useState(null);
  const [advisorMeta, setAdvisorMeta] = useState(null); // { generatedAt, trigger }
  const [advisorLoadingInitial, setAdvisorLoadingInitial] = useState(false);
  const [advisorStatus, setAdvisorStatus] = useState(null); // null | 'running' | 'error'
  const [advisorError, setAdvisorError] = useState(null);
  const [syncStatus, setSyncStatus] = useState(null); // null | 'syncing' | 'ok' | 'error'
  const [syncError, setSyncError] = useState(null);
  const [trainingSyncError, setTrainingSyncError] = useState(null);
  const [lastNutritionSyncAt, setLastNutritionSyncAt] = useState(() => localStorage.getItem('supabase-last-full-sync') || '');
  const [nutritionSyncStatus, setNutritionSyncStatus] = useState(null); // null | 'syncing' | 'ok' | 'error'
  const [trainingDays, setTrainingDays] = useState(() => {
    try { return JSON.parse(localStorage.getItem('training-days') || '[]'); } catch { return []; }
  });
  const [trainingSyncAt, setTrainingSyncAt] = useState(() => localStorage.getItem('training-sync-at') || null);
  // Welcher Zeitraum bereits mit Strava synchronisiert wurde (unabhängig davon, ob an
  // einzelnen Tagen darin wirklich trainiert wurde) – damit Monat/Quartal erkennen können,
  // wenn der angezeigte Zeitraum außerhalb liegt und ein gezielter Nachsync nötig ist.
  const [trainingSyncCoverage, setTrainingSyncCoverage] = useState(() => {
    try { return JSON.parse(localStorage.getItem('training-sync-coverage') || 'null'); } catch { return null; }
  });
  const [syncingRangeTraining, setSyncingRangeTraining] = useState(false);
  const [kiResult, setKiResult] = useState(() => {
    try {
      const r = JSON.parse(localStorage.getItem('ki-result') || 'null');
      // Discard stale results where calories were null (old bug)
      if (r && !r.kcalGoalRestDay && !r.kcalGoal) return null;
      // Invalidate cache if it still carries the removed kcalGoalVo2Day field (old VO2max-base
      // scheme) or rest-day macros are stale. Die Ruhetags-Basis selbst ist durch die
      // Selbstkalibrierung variabel und wird daher nicht mehr gegen einen festen Wert geprüft.
      const staleRestMacros = r?.macroGoalsRestDay && (r.macroGoalsRestDay.carbsG !== 150 || r.macroGoalsRestDay.proteinG !== 150);
      if (r && r.kcalGoalRestDay && ('kcalGoalVo2Day' in r || staleRestMacros)) {
        localStorage.removeItem('ki-result');
        return null;
      }
      return r;
    } catch { return null; }
  });
  const [loadingKi, setLoadingKi] = useState(false);
  const [kiError, setKiError] = useState(null);
  const [lastSyncAt, setLastSyncAt] = useState(() => localStorage.getItem('body-sync-at') || null);
  const [mealSuggestions, setMealSuggestions] = useState(null);
  const [loadingMeals, setLoadingMeals] = useState(false);
  const [mealsError, setMealsError] = useState(null);
  const [showMealsModal, setShowMealsModal] = useState(false);
  const [todayOptimized, setTodayOptimized] = useState(null); // { kcalGoal, bonus, trainingToday, reason }

  // ── Regel-Einstellungen ───────────────────────────────────────────────────────
  const [rules, setRules] = useState(loadRules);
  const [showRulesSettings, setShowRulesSettings] = useState(false);
  const [rulesDraft, setRulesDraft] = useState(null);
  const [validatingRules, setValidatingRules] = useState(false);
  const [rulesErrors, setRulesErrors] = useState([]);
  const [rulesWarnings, setRulesWarnings] = useState([]);

  const weightMonitor = useMemo(
    () => computeWeightMonitor(bodyMeasurements, rules.referenceDeficit, todayKey),
    [bodyMeasurements, rules.referenceDeficit, todayKey]);
  const energyAvailability = useMemo(
    () => computeEnergyAvailability(history, trainingDays, bodyMeasurements, todayKey),
    [history, trainingDays, bodyMeasurements, todayKey]);

  const saveRules = (next) => {
    const derived = withDerivedKcal(next);
    setRules(derived);
    localStorage.setItem(RULES_STORAGE_KEY, JSON.stringify(derived));
    setRulesErrors([]);
    // KI-Cache invalidieren, da Basis/Makro-Regeln sich geändert haben könnten
    localStorage.removeItem('ki-result');
    setKiResult(null);
  };

  // Speicherung wird erst wirksam, wenn die deterministischen Mathe-/Logik-Checks
  // fehlerfrei sind. Die KI-Plausibilitätsprüfung (RED-S, Makro-Balance) liefert nur
  // beratende Hinweise (warnings) und blockiert nicht – verschachtelte Prozentsätze
  // (Pauschalkorrektur × Aktivitätsfaktor) werden ihr bereits fertig vorgerechnet,
  // damit sie sich dabei nicht vertun kann.
  const validateAndSaveRules = async (draft) => {
    setValidatingRules(true);
    setRulesErrors([]);
    setRulesWarnings([]);
    try {
      const res = await fetch('/.netlify/functions/validate-rules', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ rules: draft }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Validierung fehlgeschlagen');
      if (data.valid) {
        saveRules(draft);
        if (data.warnings?.length) {
          setRulesWarnings(data.warnings); // Modal bleibt offen, zeigt Hinweise
        } else {
          setShowRulesSettings(false);
        }
      } else {
        setRulesErrors(data.errors?.length ? data.errors : ['Unbekannte Inkonsistenz gefunden.']);
      }
    } catch (err) {
      setRulesErrors([`Validierung fehlgeschlagen: ${err.message}`]);
    } finally {
      setValidatingRules(false);
    }
  };

  // Sportkalorien werden zu 100% gutgeschrieben (volle Strava-Korrektur, siehe sync-training.mjs).
  // Kein Eat-back-Tier mehr – die Korrektur soll nur der Überschätzung entgegenwirken, nicht dem
  // Defizit dienen. Das Defizit ergibt sich allein aus Basis (kcalRestBase) vs. Erhaltungs-Basis
  // (maintenanceBase), siehe rules.
  const sportKcalCredit = (training) => Math.round(training?.totalCalories || 0);

  // Tagesziel-Untergrenze aus den Regeln. Keine Obergrenze – an sehr langen Einheiten darf das
  // Ziel entsprechend hoch sein, damit das Defizit konstant bleibt.
  const capDailyGoal = (kcal) => Math.max(Math.round(kcal || 0), rules.kcalMinDaily);

  // Intervall-Trainingstage mit hoher Belastung (VO2max, Schwelle/Threshold, HIIT):
  // kein Defizit – stattdessen volles Auffüllen auf Erhaltungsniveau, da der Körper nach
  // intensiven Intervalleinheiten die volle Energie für die Regeneration braucht. Gilt
  // unabhängig von Dauer/verbrannten Kalorien – bereits eine kurze VO2max- oder
  // Schwelleneinheit ist glykogen-/erschöpfungstechnisch relevant genug.
  const isIntervalActivity = (a) => /vo2|intervall|interval|hiit|schwelle|threshold/i.test(a?.name || '');
  const isFullRefuelDay = (training) =>
    (training?.activities || []).some(isIntervalActivity);
  // Intervall-Volltag: mindestens die normale Basis – liegt die (kalibrierte) Erhaltung
  // darunter, bekäme ein VO2max-Tag sonst weniger als ein gewöhnlicher Trainingstag.
  const dailyGoalFor = (training, restBase) =>
    capDailyGoal((isFullRefuelDay(training) ? Math.max(rules.maintenanceBase, restBase) : restBase) + sportKcalCredit(training));

  // ── Auto-computed effective daily goal ───────────────────────────────────────
  // Formel: Ruhetag immer kcalMinDaily (2200) kcal. Sporttag: Basis 1800 kcal + volle
  // (kJ-priorisierte) Strava-Kalorien. Kein Eat-back-Tier mehr.
  const effectiveTodayGoal = useMemo(() => {
    const todayTraining = trainingDays.find(d => d.date === todayKey);
    const restBase = rules.kcalRestBase;
    // Alle Strava-Aktivitäten heute summieren (reagiert auf neue Syncs)
    return dailyGoalFor(todayTraining, restBase);
  }, [trainingDays, todayKey, kiResult, calorieGoal, rules]);

  // Sportkalorien-Bonus heute (für Anzeige) – volle Strava-Korrektur, kein Eat-back-Abschlag
  const todayTrainingBonus = useMemo(() => {
    const todayTraining = trainingDays.find(d => d.date === todayKey);
    return sportKcalCredit(todayTraining);
  }, [trainingDays, todayKey]);

  // ── PDF Export (frei wählbarer Zeitraum, tagegenau) ───────────────────────
  // Aufruf entweder mit Tagesanzahl (Presets) oder mit { from, to } Datums-Keys.
  const exportPDF = (arg = 14, includeMeals = false) => {
    const exportDate = new Date().toLocaleDateString('de-DE', { day: '2-digit', month: '2-digit', year: 'numeric' });

    // ── Zeitraum bestimmen ────────────────────────────────────────────────────
    let startKey, endKey;
    if (arg && typeof arg === 'object' && arg.from && arg.to) {
      startKey = arg.from;
      endKey   = arg.to;
      if (startKey > endKey) [startKey, endKey] = [endKey, startKey]; // Falls vertauscht
    } else {
      const days = typeof arg === 'number' ? arg : 14;
      const end = new Date();
      const start = new Date();
      start.setDate(start.getDate() - (days - 1));
      startKey = toDateKey(start);
      endKey   = toDateKey(end);
    }

    // Tagesliste aus dem Zeitraum aufbauen (inklusive Start und Ende)
    const days14 = [];
    for (let d = new Date(startKey + 'T12:00:00'); toDateKey(d) <= endKey; d.setDate(d.getDate() + 1)) {
      days14.push(toDateKey(d));
    }
    const daysCount = days14.length;
    const rangeLabel = `${new Date(startKey + 'T12:00:00').toLocaleDateString('de-DE', { day: '2-digit', month: '2-digit', year: 'numeric' })} – ${new Date(endKey + 'T12:00:00').toLocaleDateString('de-DE', { day: '2-digit', month: '2-digit', year: 'numeric' })}`;

    // Körperdaten-Map
    const bodyMap = {};
    bodyMeasurements.forEach(m => { bodyMap[m.date] = m; });

    // Strava-Map
    const stravaMap = {};
    trainingDays.forEach(t => { stravaMap[t.date] = t; });

    // Tabellenzeilen aufbauen (landscape: A4 quer für mehr Spalten)
    const kcalBase = rules.kcalRestBase;
    const rowGoals = []; // per-day goal for color coding
    const rows = days14.map(dateKey => {
      const meals   = history[dateKey] || [];
      const kcal    = Math.round(meals.reduce((s, m) => s + (m.kcal    || 0), 0));
      const prot    = Math.round(meals.reduce((s, m) => s + (m.protein || 0), 0));
      const carbs   = Math.round(meals.reduce((s, m) => s + (m.carbs   || 0), 0));
      const fat     = Math.round(meals.reduce((s, m) => s + (m.fat     || 0), 0));
      const fiber   = Math.round(meals.reduce((s, m) => s + (m.fiber   || 0), 0));
      const body    = bodyMap[dateKey];
      const strava  = stravaMap[dateKey];
      const sportKcal  = strava?.totalCalories || 0;
      const sportMin   = strava?.totalMinutes  || 0;
      const sportTypes = strava?.types?.join('+') || '';
      const dayGoal    = dailyGoalFor(strava, kcalBase);   // Grundwert + volle Strava-kcal, Floor angewendet (Intervall-Volltag: Erhaltung statt Basis)
      rowGoals.push(dayGoal);
      const delta      = kcal ? kcal - dayGoal : null;
      const deltaLabel = delta !== null ? (delta > 0 ? `+${delta}` : `${delta}`) : '–';
      const weight  = body?.weight ? `${body.weight}` : '–';
      const kfa     = body?.fatPct ? `${body.fatPct}%` : '–';
      const label   = new Date(dateKey + 'T12:00:00').toLocaleDateString('de-DE', { weekday: 'short', day: '2-digit', month: '2-digit' });
      const sportLabel = sportKcal > 0 ? `${sportKcal}\n${sportMin}min${sportTypes ? ' '+sportTypes : ''}` : '–';
      return [label, kcal || '–', prot || '–', carbs || '–', fat || '–', fiber || '–',
              sportLabel, dayGoal, deltaLabel, weight, kfa];
    });

    // Summen / Durchschnitt
    const tracked = days14.filter(d => (history[d] || []).length > 0);
    const n = tracked.length || 1;
    const avg = tracked.reduce((acc, d) => {
      const meals  = history[d] || [];
      const strava = stravaMap[d];
      return {
        kcal:  acc.kcal  + meals.reduce((s, m) => s + (m.kcal    || 0), 0),
        prot:  acc.prot  + meals.reduce((s, m) => s + (m.protein || 0), 0),
        carbs: acc.carbs + meals.reduce((s, m) => s + (m.carbs   || 0), 0),
        fat:   acc.fat   + meals.reduce((s, m) => s + (m.fat     || 0), 0),
        fiber: acc.fiber + meals.reduce((s, m) => s + (m.fiber   || 0), 0),
        sport: acc.sport + (strava?.totalCalories || 0),
      };
    }, { kcal: 0, prot: 0, carbs: 0, fat: 0, fiber: 0, sport: 0 });

    // Landscape für mehr Spalten
    const periodLabel = daysCount === 14 ? '14 Tage'
      : daysCount % 7 === 0 ? `${daysCount / 7} Wochen`
      : `${daysCount} Tage`;

    const docL = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' });
    const pageWL = docL.internal.pageSize.getWidth();

    // Header
    docL.setFillColor(20, 184, 166);
    docL.rect(0, 0, pageWL, 22, 'F');
    docL.setTextColor(255, 255, 255);
    docL.setFontSize(16);
    docL.setFont('helvetica', 'bold');
    docL.text(`Ernährungs- & Trainings-Report – ${periodLabel}`, 14, 10);
    docL.setFontSize(8);
    docL.setFont('helvetica', 'normal');
    docL.text(`Zeitraum ${rangeLabel}  ·  Exportiert am ${exportDate}  ·  Kalorienmonitor`, 14, 18);

    // ── Haupttabelle ──────────────────────────────────────────────────────────
    docL.setTextColor(30, 41, 59);
    docL.setFontSize(10);
    docL.setFont('helvetica', 'bold');
    docL.text('Tagesübersicht', 14, 32);

    autoTable(docL, {
      startY: 36,
      head: [['Datum', 'Gegessen\n(kcal)', 'Protein\n(g)', 'Carbs\n(g)', 'Fett\n(g)', 'Faser\n(g)',
              'Sport\n(kcal/min)', 'Tagesziel\n(kcal)', 'Differenz\n(kcal)', 'Gewicht\n(kg)', 'KFA']],
      body: rows,
      foot: [[
        `Ø ${n} Tage`,
        Math.round(avg.kcal  / n) || '–',
        Math.round(avg.prot  / n) || '–',
        Math.round(avg.carbs / n) || '–',
        Math.round(avg.fat   / n) || '–',
        Math.round(avg.fiber / n) || '–',
        Math.round(avg.sport / n) || '–',
        `${kcalBase}+Ø${Math.round(avg.sport/n)||0}`,
        '–', '–', '–'
      ]],
      styles:      { fontSize: 7.5, cellPadding: 2 },
      headStyles:  { fillColor: [20, 184, 166], textColor: 255, fontStyle: 'bold', halign: 'center' },
      footStyles:  { fillColor: [241, 245, 249], textColor: [51, 65, 85], fontStyle: 'bold' },
      columnStyles: {
        0: { cellWidth: 24 },
        1: { cellWidth: 20, halign: 'right' },
        2: { cellWidth: 18, halign: 'right' },
        3: { cellWidth: 18, halign: 'right' },
        4: { cellWidth: 16, halign: 'right' },
        5: { cellWidth: 14, halign: 'right' },
        6: { cellWidth: 28, halign: 'center' },
        7: { cellWidth: 22, halign: 'right' },
        8: { cellWidth: 20, halign: 'right' },
        9: { cellWidth: 20, halign: 'right' },
        10: { cellWidth: 16, halign: 'right' },
      },
      alternateRowStyles: { fillColor: [248, 250, 252] },
      didParseCell: (data) => {
        if (data.section === 'body') {
          const rowGoal = rowGoals[data.row.index] || kcalBase;
          // Gegessen: grün wenn ≤ Tagesziel, rot wenn >10% über Ziel
          if (data.column.index === 1) {
            const val = Number(String(data.cell.raw).replace(/[^0-9]/g, ''));
            if (val > rowGoal * 1.1) data.cell.styles.textColor = [239, 68, 68];
            else if (val > 0 && val <= rowGoal) data.cell.styles.textColor = [22, 163, 74];
          }
          // Sport: blau wenn Training vorhanden
          if (data.column.index === 6 && data.cell.raw !== '–') {
            data.cell.styles.textColor = [37, 99, 235];
            data.cell.styles.fontStyle = 'bold';
          }
          // Tagesziel: teal-Farbe wenn Trainingstag (Ziel > Basis)
          if (data.column.index === 7) {
            if (rowGoal > kcalBase) data.cell.styles.textColor = [5, 150, 105];
          }
          // Differenz: grün wenn negativ (unter Ziel), rot wenn positiv (über Ziel)
          if (data.column.index === 8 && data.cell.raw !== '–') {
            const raw = String(data.cell.raw);
            if (raw.startsWith('-')) data.cell.styles.textColor = [22, 163, 74];
            else if (raw.startsWith('+')) data.cell.styles.textColor = [239, 68, 68];
          }
        }
      },
    });

    // Bei langen Zeiträumen (z.B. 12 Wochen) reicht die Tabelle über mehrere Seiten –
    // Makro-Balken braucht eine neue Seite, wenn auf der letzten zu wenig Platz bleibt.
    const pageHL0 = docL.internal.pageSize.getHeight();
    let finalYL = docL.lastAutoTable.finalY + 10;
    if (finalYL > pageHL0 - 40) {
      docL.addPage();
      finalYL = 20;
    }

    // ── Makro-Balken ──────────────────────────────────────────────────────────
    docL.setFont('helvetica', 'bold');
    docL.setFontSize(10);
    docL.setTextColor(30, 41, 59);
    docL.text(`Ø Makro-Verteilung (${periodLabel})`, 14, finalYL);

    const total = avg.prot + avg.carbs + avg.fat || 1;
    const pPct  = Math.round(avg.prot  / total * 100);
    const cPct  = Math.round(avg.carbs / total * 100);
    const fPct  = 100 - pPct - cPct;
    const barX  = 14, barY = finalYL + 5, barH = 8, barW = pageWL - 28;
    const pW = barW * pPct / 100, cW = barW * cPct / 100, fW = barW * fPct / 100;

    docL.setFillColor(59, 130, 246);  docL.rect(barX,        barY, pW, barH, 'F');
    docL.setFillColor(245, 158, 11);  docL.rect(barX + pW,   barY, cW, barH, 'F');
    docL.setFillColor(168, 85, 247);  docL.rect(barX+pW+cW,  barY, fW, barH, 'F');

    docL.setFontSize(7.5);
    docL.setTextColor(255, 255, 255);
    if (pW > 14) docL.text(`P ${pPct}%`, barX + pW/2,        barY + 5.5, { align: 'center' });
    if (cW > 14) docL.text(`C ${cPct}%`, barX + pW + cW/2,   barY + 5.5, { align: 'center' });
    if (fW > 14) docL.text(`F ${fPct}%`, barX+pW+cW + fW/2,  barY + 5.5, { align: 'center' });

    const ly = barY + barH + 7;
    docL.setTextColor(71, 85, 105);
    docL.setFontSize(8);
    docL.setFillColor(59, 130, 246);  docL.rect(14,  ly-3, 5, 4, 'F'); docL.text(`Protein: Ø ${Math.round(avg.prot/n)}g`, 21, ly);
    docL.setFillColor(245, 158, 11);  docL.rect(80,  ly-3, 5, 4, 'F'); docL.text(`Carbs: Ø ${Math.round(avg.carbs/n)}g`, 87, ly);
    docL.setFillColor(168, 85, 247);  docL.rect(150, ly-3, 5, 4, 'F'); docL.text(`Fett: Ø ${Math.round(avg.fat/n)}g`, 157, ly);
    docL.setFillColor(22, 163, 74);   docL.rect(220, ly-3, 5, 4, 'F'); docL.text(`Sport: Ø ${Math.round(avg.sport/n)} kcal/Tag`, 227, ly);

    // ── Detail-Anhang: alle Mahlzeiten pro Tag, inkl. Koffein, gesättigt/ungesättigt
    //    Fett, komplex/einfach Carbs, Obst/Gemüse und Tagesverteilung (vor/ab 18 Uhr) —
    //    nur wenn explizit über "Alle Mahlzeiten im Detail" ausgewählt. ────────────────
    if (includeMeals) {
      const detailRows = [];
      days14.forEach(dateKey => {
        const meals = history[dateKey] || [];
        if (meals.length === 0) return;
        const dayLabel = new Date(dateKey + 'T12:00:00').toLocaleDateString('de-DE',
          { weekday: 'long', day: '2-digit', month: '2-digit', year: 'numeric' });
        const realMeals = meals.filter(m => !m.isAutoCorrection);
        const dayKcal      = Math.round(meals.reduce((s, m) => s + (m.kcal || 0), 0));
        const eveningKcal  = Math.round(realMeals.filter(m => m.time >= '18:00').reduce((s, m) => s + (m.kcal || 0), 0));
        const dayCaffeine  = Math.round(realMeals.reduce((s, m) => s + (m.caffeine || 0), 0));
        const daySatFat    = Math.round(realMeals.reduce((s, m) => s + (m.fatSaturated || 0), 0));
        const dayFruit     = Math.round(realMeals.reduce((s, m) => s + (m.fruitG || 0), 0));
        const dayVeg       = Math.round(realMeals.reduce((s, m) => s + (m.vegetableG || 0), 0));
        // Tages-Header-Zeile (volle Breite) — Tagesverteilung + Tages-Summen der neueren Kennzahlen
        detailRows.push([{
          content: `${dayLabel}   ·   ${dayKcal} kcal gesamt   ·   Verteilung: ${dayKcal - eveningKcal} kcal vor 18 Uhr / ${eveningKcal} kcal ab 18 Uhr   ·   Koffein ${dayCaffeine}mg   ·   Gesättigtes Fett ${daySatFat}g   ·   Obst/Gemüse ${dayFruit}g/${dayVeg}g`,
          colSpan: 10,
          styles: { fillColor: [224, 242, 241], textColor: [15, 118, 110], fontStyle: 'bold', fontSize: 7.5 },
        }]);
        meals.forEach(m => {
          const comps = Array.isArray(m.components) && m.components.length > 0
            ? '\n' + m.components.map(c =>
                `   – ${c.name}${c.amount ? ` (${c.amount})` : ''}${c.kcal ? ` · ${Math.round(c.kcal)} kcal` : ''}`
              ).join('\n')
            : '';
          const name = m.isAutoCorrection
            ? 'Auto-Korrektur (Tag nicht erfasst, geschätzt)'
            : `${m.name || m.text || '–'}${comps}`;
          const carbsCell = (m.carbsComplex != null || m.carbsSimple != null)
            ? `${Math.round(m.carbs || 0) || 0}\n(${Math.round(m.carbsComplex || 0)}/${Math.round(m.carbsSimple || 0)})`
            : (Math.round(m.carbs || 0) || '–');
          const fatCell = (m.fatSaturated != null || m.fatUnsaturated != null)
            ? `${Math.round(m.fat || 0) || 0}\n(${Math.round(m.fatSaturated || 0)}/${Math.round(m.fatUnsaturated || 0)})`
            : (Math.round(m.fat || 0) || '–');
          const fruitVegCell = (m.fruitG || m.vegetableG) ? `${Math.round(m.fruitG || 0)}/${Math.round(m.vegetableG || 0)}` : '–';
          detailRows.push([
            m.time || '–',
            name,
            Math.round(m.kcal    || 0) || '–',
            Math.round(m.protein || 0) || '–',
            carbsCell,
            fatCell,
            Math.round(m.fiber   || 0) || '–',
            m.caffeine ? Math.round(m.caffeine) : '–',
            fruitVegCell,
            m.healthScore != null ? `${m.healthScore}/6` : '–',
          ]);
        });
      });

      if (detailRows.length > 0) {
        docL.addPage();
        docL.setFont('helvetica', 'bold');
        docL.setFontSize(12);
        docL.setTextColor(30, 41, 59);
        docL.text(`Mahlzeiten im Detail (${rangeLabel})`, 14, 14);

        autoTable(docL, {
          startY: 19,
          head: [['Zeit', 'Mahlzeit & Bestandteile', 'kcal', 'Protein\n(g)', 'Carbs g\n(komplex/einfach)', 'Fett g\n(ges./unges.)', 'Faser\n(g)', 'Koffein\n(mg)', 'Obst/Gem.\n(g)', 'Health\nScore']],
          body: detailRows,
          styles:      { fontSize: 6.5, cellPadding: 1.6, valign: 'top' },
          headStyles:  { fillColor: [20, 184, 166], textColor: 255, fontStyle: 'bold', halign: 'center', fontSize: 7 },
          columnStyles: {
            0: { cellWidth: 12 },
            1: { cellWidth: 108 },
            2: { cellWidth: 12, halign: 'right' },
            3: { cellWidth: 13, halign: 'right' },
            4: { cellWidth: 18, halign: 'right' },
            5: { cellWidth: 18, halign: 'right' },
            6: { cellWidth: 10, halign: 'right' },
            7: { cellWidth: 12, halign: 'right' },
            8: { cellWidth: 14, halign: 'right' },
            9: { cellWidth: 12, halign: 'center' },
          },
          alternateRowStyles: { fillColor: [248, 250, 252] },
        });
      }
    }

    // Footer auf jeder Seite
    const pageHL = docL.internal.pageSize.getHeight();
    const pageCount = docL.internal.getNumberOfPages();
    for (let p = 1; p <= pageCount; p++) {
      docL.setPage(p);
      docL.setFontSize(7);
      docL.setTextColor(148, 163, 184);
      docL.text(`Kalorienmonitor · kalorienmonitor.netlify.app${pageCount > 1 ? `  ·  Seite ${p}/${pageCount}` : ''}`, pageWL / 2, pageHL - 5, { align: 'center' });
    }

    const filename = `ernaehrung-report-${startKey}_bis_${endKey}${includeMeals ? '-detail' : ''}.pdf`;
    docL.save(filename);
  };

  const messagesEndRef = useRef(null);
  const bodyFileRef = useRef(null);

  // ── Load ────────────────────────────────────────────────────────────────────
  useEffect(() => {
    try {
      let hist = {};
      const savedHist = localStorage.getItem('history-data');
      if (savedHist) hist = JSON.parse(savedHist);

      // Migrate old format
      const oldMeals = localStorage.getItem('meals-data');
      if (oldMeals) {
        const parsed = JSON.parse(oldMeals);
        if (parsed?.length > 0) {
          hist[todayKey] = [...(hist[todayKey] || []), ...parsed];
          localStorage.setItem('history-data', JSON.stringify(hist));
        }
        localStorage.removeItem('meals-data');
      }

      setHistory(hist);

      const savedWater = localStorage.getItem('water-history');
      if (savedWater) setWaterHistory(JSON.parse(savedWater));

      const savedGoal = localStorage.getItem('calorie-goal');
      const parsedGoal = parseInt(savedGoal);
      // Alte einmalige "auf 1800 zurücksetzen"-Migration entfernt: sie verglich gegen fest
      // einprogrammierte Zahlenwerte (2100/2000/1950/1900), die inzwischen mit echten,
      // aktuell gültigen Basiswerten kollidieren (z.B. hat die Regel-Migration in loadRules()
      // calorieGoal zuletzt korrekt auf 2100 gesetzt – genau dieser Wert wäre hier sofort
      // wieder auf 1800 zurückgesetzt worden). Der versionierte Regel-Migrationspfad deckt
      // die Basiswert-Aktualisierung jetzt zuverlässig ab, ohne solche Kollisionen.
      if (savedGoal && !isNaN(parsedGoal) && parsedGoal > 0) {
        setCalorieGoal(parsedGoal);
      }
      // Clean up stale "null" string from previous KI bug
      if (savedGoal === 'null' || savedGoal === 'NaN') localStorage.removeItem('calorie-goal');

      const savedMacros = localStorage.getItem('macro-goals');
      if (savedMacros) setMacroGoals(JSON.parse(savedMacros));

      const savedPresets = localStorage.getItem('presets-data');
      if (savedPresets) setPresets(JSON.parse(savedPresets));

      const savedActivePreset = localStorage.getItem('active-preset');
      if (savedActivePreset) setActivePreset(savedActivePreset);

      const savedBodyMeasurements = localStorage.getItem('body-measurements');
      if (savedBodyMeasurements) setBodyMeasurements(JSON.parse(savedBodyMeasurements));

      const savedBodyGoals = localStorage.getItem('body-goals');
      if (savedBodyGoals) setBodyGoals(JSON.parse(savedBodyGoals));

      const savedCalcData = localStorage.getItem('calculator-data');
      if (savedCalcData) setCalculatorData(JSON.parse(savedCalcData));

      // ── Nutrition auto-sync ──────────────────────────────────────────────────
      // Immer erst PULL (Mahlzeiten anderer Geräte übernehmen), danach höchstens
      // 1×/Tag Voll-Push. Die Reihenfolge ist wichtig: nach dem Pull ist der
      // lokale Stand der frischeste, der Push kann nichts Neueres überschreiben.
      const lastNutrSync = localStorage.getItem('supabase-last-full-sync');
      const todayStr = toDateKey(new Date());
      (async () => {
        try {
          await pullNutritionFromSupabase();
          if (!lastNutrSync || lastNutrSync !== todayStr) {
            const count = await fullPushNutrition();
            localStorage.setItem('supabase-last-full-sync', todayStr);
            console.log(`[NutrSync] Auto sync on load: ${count} days pushed`);
          }
        } catch (e) { console.warn('[NutrSync] Auto sync error:', e.message); }
        finally {
          // Erst ab jetzt darf der Auto-Backfill (unten) vergangene Tage bewerten –
          // vorher hat er nur den lokalen Vor-Pull-Stand und würde echte, aber noch
          // nicht heruntergeladene Mahlzeiten fälschlich als "nicht erfasst" markieren.
          initialPullDoneRef.current = true;
          setPullTick(t => t + 1);
        }
      })();
    } catch (e) {
      console.error('Ladefehler:', e);
    } finally {
      setLoadingInitial(false);
    }

    // Körper-Fotos aus IndexedDB laden (lokal, nicht in localStorage wg. Größe)
    getAllPhotoRecords().then(setBodyPhotos).catch((e) => console.warn('Foto-Verlauf laden fehlgeschlagen:', e.message));
  }, []);

  // ── Körperfoto-Analyse ───────────────────────────────────────────────────────
  // Akzeptiert mehrere Dateien (Drag&Drop oder Mehrfachauswahl) als EINE Session
  // (z.B. Front-/Seiten-/Rückansicht vom selben Tag) – die KI bewertet alle
  // Bilder zusammen für eine genauere Einschätzung statt mehrfach einzeln.
  const analyzeBodyPhotos = async (files) => {
    const imageFiles = Array.from(files).filter(f => f.type.startsWith('image/'));
    if (imageFiles.length === 0) return;

    setLoadingPhotoAnalysis(true);
    setPhotoAnalysisError(null);
    try {
      const images = await Promise.all(imageFiles.map(f => compressImage(f)));
      const date = toDateKey(new Date());
      const id   = `${date}_${Date.now()}`;

      // Referenzfotos: erstes (Baseline) + letzte Session (vor diesem Upload), falls vorhanden
      // Pro Referenz-Session wird nur das erste Bild mitgeschickt (Prompt-/Kostengröße begrenzen).
      const existing = await getAllPhotoRecords();
      const referencePhotos = [];
      if (existing.length > 0) {
        const first = existing[0];
        const last  = existing[existing.length - 1];
        referencePhotos.push({ date: first.date, image: first.images[0], label: 'erstes Foto' });
        if (last.id !== first.id) {
          referencePhotos.push({ date: last.date, image: last.images[0], label: 'letztes Foto' });
        }
      }

      const latestMeasurement = bodyMeasurements[bodyMeasurements.length - 1] || null;
      const scaleData = latestMeasurement ? {
        weight: latestMeasurement.weight, fatPct: latestMeasurement.fatPct,
        musclePct: latestMeasurement.musclePct, visceralFat: latestMeasurement.visceralFat,
      } : null;

      const res = await fetch('/.netlify/functions/analyze-body-photo', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ newPhotos: images.map(image => ({ date, image })), referencePhotos, scaleData }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Foto-Analyse fehlgeschlagen');

      const record = { id, date, images, assessment: json };
      await savePhotoRecord(record);
      setBodyPhotos(await getAllPhotoRecords());
    } catch (err) {
      setPhotoAnalysisError(err.message);
    } finally {
      setLoadingPhotoAnalysis(false);
    }
  };

  const removeBodyPhoto = async (id) => {
    await deletePhotoRecord(id);
    setBodyPhotos(await getAllPhotoRecords());
  };

  // ── Nutrition sync (Zwei-Wege, Multi-Device) ────────────────────────────────
  // Konzept: Last-Write-Wins pro Tag. Jede lokale Änderung stempelt den Tag in
  // 'history-updated-at'; der Stempel wandert als updated_at in die nutrition_log-
  // Zeile. Beim Pull gewinnt der neuere Stempel – so erscheinen Mahlzeiten, die
  // auf einem anderen Gerät erfasst wurden, hier, ohne frischere lokale Tage zu
  // überschreiben. Die meals-Spalte trägt die VOLLEN Mahlzeit-Objekte (id, Zeit,
  // Bestandteile, Health Score), damit jedes Gerät den kompletten Datensatz hat.
  const dayTsRef = useRef(null);
  const loadDayTs = () => {
    if (!dayTsRef.current) {
      try { dayTsRef.current = JSON.parse(localStorage.getItem('history-updated-at') || '{}'); }
      catch { dayTsRef.current = {}; }
    }
    return dayTsRef.current;
  };
  const setDayTs = (dateKey, iso) => {
    const m = loadDayTs();
    m[dateKey] = iso;
    localStorage.setItem('history-updated-at', JSON.stringify(m));
  };

  const buildNutritionRow = (dateKey, meals, waterMl, goal, ts) => {
    const totals = (meals || []).reduce((acc, m) => ({
      kcal: acc.kcal + (m.kcal || 0), protein: acc.protein + (m.protein || 0),
      carbs: acc.carbs + (m.carbs || 0), fat: acc.fat + (m.fat || 0), fiber: acc.fiber + (m.fiber || 0),
      caffeine: acc.caffeine + (m.caffeine || 0),
      carbsComplex: acc.carbsComplex + (m.carbsComplex || 0),
      carbsSimple:  acc.carbsSimple  + (m.carbsSimple  || 0),
      fatSaturated:   acc.fatSaturated   + (m.fatSaturated   || 0),
      fatUnsaturated: acc.fatUnsaturated + (m.fatUnsaturated || 0),
      fiberSoluble:   acc.fiberSoluble   + (m.fiberSoluble   || 0),
      fiberInsoluble: acc.fiberInsoluble + (m.fiberInsoluble || 0),
      fruit:     acc.fruit     + (m.fruitG     || 0),
      vegetable: acc.vegetable + (m.vegetableG || 0),
    }), { kcal: 0, protein: 0, carbs: 0, fat: 0, fiber: 0, caffeine: 0, carbsComplex: 0, carbsSimple: 0, fatSaturated: 0, fatUnsaturated: 0, fiberSoluble: 0, fiberInsoluble: 0, fruit: 0, vegetable: 0 });
    return {
      user_id: NUTRITION_USER_ID, date: dateKey,
      total_kcal: Math.round(totals.kcal), protein_g: Math.round(totals.protein * 10) / 10,
      carbs_g: Math.round(totals.carbs * 10) / 10, fat_g: Math.round(totals.fat * 10) / 10,
      fiber_g: Math.round(totals.fiber * 10) / 10, water_ml: waterMl || 0,
      caffeine_mg: Math.round(totals.caffeine),
      carbs_complex_g: Math.round(totals.carbsComplex * 10) / 10,
      carbs_simple_g:  Math.round(totals.carbsSimple  * 10) / 10,
      fat_saturated_g:   Math.round(totals.fatSaturated   * 10) / 10,
      fat_unsaturated_g: Math.round(totals.fatUnsaturated * 10) / 10,
      fiber_soluble_g:   Math.round(totals.fiberSoluble   * 10) / 10,
      fiber_insoluble_g: Math.round(totals.fiberInsoluble * 10) / 10,
      fruit_g:     Math.round(totals.fruit),
      vegetable_g: Math.round(totals.vegetable),
      kcal_goal: goal,
      meals: meals || [],   // volle Objekte – Grundlage für Multi-Device-Sync
      updated_at: ts,
    };
  };

  // Per-day push: nach jedem saveHistory / saveWater (auch leere Tage → Löschung propagiert)
  // Reine Platzhalter-Tage (nur Auto-Correction, keine echte Mahlzeit) werden nie hochgeladen –
  // sonst könnte ein lokaler Rate-Eintrag (z.B. vor einem abgeschlossenen Pull) eine bereits
  // synchronisierte echte Mahlzeit in Supabase überschreiben.
  const syncNutritionDayToSupabase = async (dateKey, meals, waterMl, goal, ts) => {
    const allMeals  = meals || [];
    const realMeals = allMeals.filter(m => !m.isAutoCorrection);
    if (realMeals.length === 0 && allMeals.length > 0) return;
    try {
      await sbClient.from('nutrition_log').upsert(
        buildNutritionRow(dateKey, realMeals, waterMl, goal, ts || new Date().toISOString()),
        { onConflict: 'user_id,date' }
      );
    } catch (e) { console.warn('[NutrSync] Day sync error:', e.message); }
  };

  // Pull: Remote-Tage übernehmen, die neuer sind als der lokale Stempel.
  // Tage ohne lokalen Stempel: lokale Daten gewinnen (Erstmigration – das Gerät
  // mit den vollständigen Daten soll Remote nicht durch Alt-Zeilen verlieren);
  // existiert lokal nichts für den Tag, wird Remote übernommen.
  const lastPullRef = useRef(0);
  const pullNutritionFromSupabase = async () => {
    try {
      const { data, error } = await sbClient
        .from('nutrition_log')
        .select('date, meals, water_ml, updated_at')
        .eq('user_id', NUTRITION_USER_ID);
      if (error) throw error;
      lastPullRef.current = Date.now();

      const tsMap  = loadDayTs();
      let hist, water;
      try { hist  = JSON.parse(localStorage.getItem('history-data')  || '{}'); } catch { hist  = {}; }
      try { water = JSON.parse(localStorage.getItem('water-history') || '{}'); } catch { water = {}; }

      let adopted = 0;
      for (const row of (data || [])) {
        const d = row.date;
        const remoteTs = row.updated_at || '';
        const localTs  = tsMap[d];
        // Ein lokaler Auto-Correction-Platzhalter zählt NICHT als "echte lokale Daten" –
        // sonst maskiert er echte, noch nicht heruntergeladene Remote-Mahlzeiten und
        // verhindert deren Übernahme (Ursache eines schweren Datenverlust-Bugs).
        const hasLocal = Array.isArray(hist[d]) && hist[d].some(m => !m.isAutoCorrection);
        const remoteWins = localTs ? remoteTs > localTs : !hasLocal;
        if (!remoteWins) continue;

        const meals = (Array.isArray(row.meals) ? row.meals : [])
          .map((m, i) => ({ ...m, id: m.id ?? `${d}-remote-${i}` }));
        if (meals.length > 0) hist[d] = meals; else delete hist[d];
        if (row.water_ml > 0) water[d] = row.water_ml; else delete water[d];
        tsMap[d] = remoteTs;
        adopted++;
      }

      if (adopted > 0) {
        localStorage.setItem('history-data', JSON.stringify(hist));
        localStorage.setItem('water-history', JSON.stringify(water));
        localStorage.setItem('history-updated-at', JSON.stringify(tsMap));
        setHistory(hist);
        setWaterHistory(water);
        console.log(`[NutrSync] Pull: ${adopted} Tag(e) von anderem Gerät übernommen`);
      }
      return adopted;
    } catch (e) {
      console.warn('[NutrSync] Pull error:', e.message);
      return 0;
    }
  };

  // Full push: alle lokalen Tage hochladen. updated_at = lokaler Tages-Stempel
  // (NICHT "jetzt"), damit ein täglicher Voll-Push keine frischeren Änderungen
  // anderer Geräte überstempelt. Immer NACH einem Pull aufrufen.
  const fullPushNutrition = async () => {
    let hist, wh;
    try { hist = JSON.parse(localStorage.getItem('history-data')  || '{}'); } catch { hist = {}; }
    try { wh   = JSON.parse(localStorage.getItem('water-history') || '{}'); } catch { wh = {}; }
    const goal  = parseInt(localStorage.getItem('calorie-goal') || '1800');
    const tsMap = loadDayTs();
    const legacyTs = new Date().toISOString();
    const rows = Object.entries(hist)
      .filter(([, m]) => m && m.length > 0)
      // Reine Platzhalter-Tage nie hochladen – siehe syncNutritionDayToSupabase
      .filter(([, m]) => m.some(x => !x.isAutoCorrection))
      .map(([dk, meals]) => {
        if (!tsMap[dk]) setDayTs(dk, legacyTs); // Erstmigration: Stempel nachziehen
        return buildNutritionRow(dk, meals.filter(x => !x.isAutoCorrection), wh[dk] || 0, goal, tsMap[dk]);
      });
    for (let i = 0; i < rows.length; i += 50) {
      await sbClient.from('nutrition_log').upsert(rows.slice(i, i + 50), { onConflict: 'user_id,date' });
    }
    return rows.length;
  };

  // Manueller Sync (Button): erst Pull, dann Voll-Push → beide Seiten aktuell
  const manualNutritionSync = async () => {
    setNutritionSyncStatus('syncing');
    try {
      await pullNutritionFromSupabase();
      const count = await fullPushNutrition();
      const today = toDateKey(new Date());
      localStorage.setItem('supabase-last-full-sync', today);
      setLastNutritionSyncAt(today);
      setNutritionSyncStatus('ok');
      console.log(`[NutrSync] Full sync: ${count} days uploaded`);
    } catch (e) {
      console.warn('[NutrSync] Full sync error:', e.message);
      setNutritionSyncStatus('error');
    }
    setTimeout(() => setNutritionSyncStatus(null), 3000);
  };

  // Pull, wenn der Tab wieder sichtbar wird (z.B. App auf dem Handy geöffnet,
  // nachdem auf dem Desktop erfasst wurde) – gedrosselt auf 1×/Minute.
  useEffect(() => {
    const onVisible = () => {
      if (document.visibilityState === 'visible' && Date.now() - lastPullRef.current > 60 * 1000) {
        pullNutritionFromSupabase();
      }
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => document.removeEventListener('visibilitychange', onVisible);
  }, []);

  // ── SIBO: rückwirkende Bewertung der letzten 30 Tage ───────────────────────────
  // Neue Mahlzeiten bringen ihren Score aus der Lebensmittel-Analyse mit. Ältere oder
  // manuell erfasste Lebensmittel ohne Score werden hier paketweise nachbewertet; gleiche
  // Lebensmittel (Name + Menge) nur einmal. Geänderte Tage gehen per Sync an andere Geräte.
  const [siboBackfill, setSiboBackfill] = useState(null); // { status, done, total, failed }
  const siboBackfillRunning = useRef(false);

  const siboWindowStartKey = () => {
    const d = new Date(); d.setDate(d.getDate() - (SIBO_WINDOW_DAYS - 1));
    return toDateKey(d);
  };

  const applySiboScores = (byKey, startKey) => {
    let hist, water;
    try { hist  = JSON.parse(localStorage.getItem('history-data')  || '{}'); } catch { hist  = {}; }
    try { water = JSON.parse(localStorage.getItem('water-history') || '{}'); } catch { water = {}; }
    const score = (it) => {
      const s = byKey[siboKey(it.name, it.amount)];
      return s && !(it.siboScore >= 1) ? { ...it, ...s } : it;
    };
    const changedDays = [];
    for (const [date, meals] of Object.entries(hist)) {
      if (date < startKey || !Array.isArray(meals)) continue;
      let changed = false;
      const next = meals.map(m => {
        if (!isRealMeal(m)) return m;
        const updated = Array.isArray(m.components) && m.components.length > 0
          ? { ...m, components: m.components.map(score) }
          : score(m);
        if (JSON.stringify(updated) !== JSON.stringify(m)) changed = true;
        return updated;
      });
      if (changed) { hist[date] = next; changedDays.push(date); }
    }
    if (changedDays.length === 0) return;
    localStorage.setItem('history-data', JSON.stringify(hist));
    setHistory(hist);
    const ts = new Date().toISOString();
    for (const date of changedDays) {
      setDayTs(date, ts);
      syncNutritionDayToSupabase(date, hist[date], water[date] || 0, calorieGoal, ts);
    }
  };

  const runSiboBackfill = async () => {
    if (siboBackfillRunning.current) return;
    siboBackfillRunning.current = true;
    try {
      const startKey = siboWindowStartKey();
      let hist;
      try { hist = JSON.parse(localStorage.getItem('history-data') || '{}'); } catch { hist = {}; }
      const pending = new Map();
      for (const [date, meals] of Object.entries(hist)) {
        if (date < startKey || !Array.isArray(meals)) continue;
        for (const m of meals.filter(isRealMeal)) {
          for (const it of siboItemsOfMeal(m)) {
            if (it.siboScore >= 1 || !it.name) continue;
            pending.set(siboKey(it.name, it.amount), { name: it.name, amount: it.amount || '' });
          }
        }
      }
      const entries = [...pending.entries()];
      if (entries.length === 0) return;

      let done = 0, failed = 0;
      setSiboBackfill({ status: 'running', done, total: entries.length, failed });
      for (let i = 0; i < entries.length; i += SIBO_BATCH) {
        const batch = entries.slice(i, i + SIBO_BATCH);
        try {
          const res = await fetch('/.netlify/functions/sibo-score', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ items: batch.map(([, v], j) => ({ id: String(j), name: v.name, amount: v.amount })) }),
          });
          const json = await res.json();
          if (!res.ok) throw new Error(json.error || `Status ${res.status}`);
          const byKey = {};
          for (const s of json.scores || []) {
            const entry = batch[Number(s.id)];
            if (entry && s.score >= 1 && s.score <= 5) byKey[entry[0]] = { siboScore: s.score, siboReason: s.reason };
          }
          applySiboScores(byKey, startKey);
        } catch (e) {
          failed += batch.length;
          console.warn('[SIBO] Nachbewertung fehlgeschlagen:', e.message);
        }
        done += batch.length;
        setSiboBackfill({ status: 'running', done, total: entries.length, failed });
      }
      setSiboBackfill({ status: failed ? 'error' : 'done', done, total: entries.length, failed });
    } finally {
      siboBackfillRunning.current = false;
    }
  };

  // Nicht nur beim Start: sobald unbewertete Lebensmittel auftauchen (z. B. per Sync von
  // einem Gerät mit älterem App-Stand oder ein von der KI ausgelassener Bestandteil),
  // kurz verzögert nachbewerten – damit der Tagesindex nicht bis zum nächsten Öffnen fehlt.
  useEffect(() => {
    if (loadingInitial) return;
    const startKey = siboWindowStartKey();
    const hasUnscored = Object.entries(history).some(([date, meals]) =>
      date >= startKey && Array.isArray(meals) &&
      meals.filter(isRealMeal).some(m => siboItemsOfMeal(m).some(it => it.name && !(it.siboScore >= 1))));
    if (!hasUnscored) return;
    const t = setTimeout(runSiboBackfill, 3000);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loadingInitial, history]);

  // ── SIBO: KI-Analyse der letzten 30 Tage ──────────────────────────────────────
  const [siboAnalysis, setSiboAnalysis] = useState(() => {
    try { return JSON.parse(localStorage.getItem('sibo-analysis') || 'null'); } catch { return null; }
  });
  const [siboAnalysisStatus, setSiboAnalysisStatus] = useState(null); // null | 'running' | 'error'
  const [siboAnalysisError, setSiboAnalysisError] = useState(null);
  const [showSiboAnalysis, setShowSiboAnalysis] = useState(false);

  const startSiboAnalysis = async () => {
    setSiboAnalysisStatus('running'); setSiboAnalysisError(null); setShowSiboAnalysis(true);
    try {
      const startKey = siboWindowStartKey();
      let hist;
      try { hist = JSON.parse(localStorage.getItem('history-data') || '{}'); } catch { hist = {}; }

      // Lebensmittel nach Name zusammenfassen; maßgeblich ist die schlechteste Bewertung.
      const foods = new Map();
      const days = [];
      for (const [date, meals] of Object.entries(hist).sort(([a], [b]) => a.localeCompare(b))) {
        if (date < startKey || !Array.isArray(meals)) continue;
        const di = siboDayIndex(meals);
        if (di) days.push({ date, index: di.index });
        for (const m of meals.filter(isRealMeal)) {
          for (const it of siboItemsOfMeal(m)) {
            if (!(it.siboScore >= 1) || !it.name) continue;
            const key = it.name.trim().toLowerCase();
            const f = foods.get(key) || { name: it.name.trim(), score: 5, reason: '', occurrences: 0, dates: new Set(), amounts: new Set() };
            if (it.siboScore < f.score || !f.reason) { f.score = Math.min(f.score, it.siboScore); f.reason = it.siboReason || f.reason; }
            f.occurrences += 1;
            f.dates.add(date);
            if (it.amount && f.amounts.size < 3) f.amounts.add(it.amount);
            foods.set(key, f);
          }
        }
      }
      const foodList = [...foods.values()]
        .map(f => ({ name: f.name, score: f.score, reason: f.reason, occurrences: f.occurrences, days: f.dates.size, amounts: [...f.amounts] }))
        .sort((a, b) => a.score - b.score || b.occurrences - a.occurrences)
        .slice(0, 150);
      if (foodList.length === 0) throw new Error('Noch keine bewerteten Lebensmittel in den letzten 30 Tagen.');

      const jobId = crypto.randomUUID();
      await sbClient.from('analysis_jobs').insert({
        id: jobId, user_id: NUTRITION_USER_ID, status: 'pending',
        created_at: new Date().toISOString(), updated_at: new Date().toISOString(),
      });
      const trigger = await fetch('/.netlify/functions/sibo-analysis-background', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ jobId, foods: foodList, days }),
      });
      if (!trigger.ok && trigger.status !== 202) throw new Error(`Server-Fehler (${trigger.status})`);

      const started = Date.now();
      while (Date.now() - started < 5 * 60 * 1000) {
        await new Promise(r => setTimeout(r, 2500));
        const { data: job } = await sbClient.from('analysis_jobs').select('status, result, error').eq('id', jobId).single();
        if (!job || job.status === 'pending' || job.status === 'processing') continue;
        if (job.status === 'error') throw new Error(job.error || 'Analyse fehlgeschlagen');
        if (job.status === 'done') {
          setSiboAnalysis(job.result);
          localStorage.setItem('sibo-analysis', JSON.stringify(job.result));
          setSiboAnalysisStatus(null);
          return;
        }
      }
      throw new Error('Zeitüberschreitung – die Analyse dauert ungewöhnlich lange.');
    } catch (err) {
      setSiboAnalysisError(err.message); setSiboAnalysisStatus('error');
    }
  };

  // ── Body sync ────────────────────────────────────────────────────────────────
  const syncBodyData = async (silent = false) => {
    if (!silent) setSyncStatus('syncing');
    setSyncError(null);
    try {
      const res = await fetch('/.netlify/functions/sync-body');
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Sync fehlgeschlagen');
      const sorted = [...json.measurements].sort((a, b) => a.date.localeCompare(b.date));
      localStorage.setItem('body-measurements', JSON.stringify(sorted));
      localStorage.setItem('body-sync-at', json.syncedAt);
      setBodyMeasurements(sorted);
      setLastSyncAt(json.syncedAt);
      setSyncStatus('ok');
      setTimeout(() => setSyncStatus(null), 3000);
    } catch (err) {
      setSyncStatus('error');
      setSyncError(err.message);
    }
  };

  // Auto-sync on load: if last sync was > 30 min ago (or never)
  // Auto-sync + auto KI-adjust on load
  useEffect(() => {
    const lastSync  = localStorage.getItem('body-sync-at');
    const lastKi    = localStorage.getItem('ki-adjusted-at');
    const syncStale = !lastSync || (Date.now() - new Date(lastSync).getTime()) > 30 * 60 * 1000;
    const kiStale   = !lastKi  || (Date.now() - new Date(lastKi).getTime())   > 24 * 60 * 60 * 1000;

    const doSync = async () => {
      if (syncStale) {
        await Promise.all([syncBodyData(true), syncTrainingData(true)]);
      }
      // Auto-run KI after sync if stale (> 24h since last adjust)
      if (kiStale) {
        // Small delay to ensure state is populated from sync
        setTimeout(() => runKiAdjust(true), 2000);
      }
    };
    doSync();
  }, []);

  // ── Training sync ────────────────────────────────────────────────────────────
  // range optional: { from, to } (YYYY-MM-DD) für einen gezielten historischen Nachsync
  // eines Zeitraums außerhalb des Default-Fensters (siehe Quartal/Monat-Reiter).
  const syncTrainingData = async (silent = false, range = null) => {
    setTrainingSyncError(null);
    try {
      // Bereits abgerufene Strava-Kalorien der Kraft-Einheiten mitschicken, damit der Server
      // nur für neue Einheiten die Strava-Details abfragen muss.
      const knownCalories = {};
      try {
        for (const d of JSON.parse(localStorage.getItem('training-days') || '[]')) {
          for (const a of d.activities || []) {
            if (a.id != null && a.caloriesSource === 'strava-detail' && a.calories > 0) knownCalories[a.id] = a.calories;
          }
        }
      } catch { /* leerer Cache → Server ruft Details ab */ }
      const res  = await fetch('/.netlify/functions/sync-training', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ rules, ...(range || {}), knownCalories }),
      });
      let json;
      try { json = await res.json(); }
      catch { throw new Error(`Sync-Training: Server gab kein JSON zurück (Status ${res.status})`); }
      if (!res.ok) throw new Error(json.error || `Training-Sync fehlgeschlagen (${res.status})`);
      if (!Array.isArray(json.days)) throw new Error('Unerwartetes Format von sync-training');
      // Mergen statt ersetzen: der Server liefert nur ein Fenster zurück (Default ~95 Tage,
      // oder der angefragte range). Ältere, bereits einmal synchronisierte Tage bleiben
      // lokal erhalten, damit Monats-/Quartalsansichten für länger zurückliegende
      // Zeiträume weiterhin den echten Sport-Kalorien-Abzug zeigen, statt nach dem
      // nächsten Sync auf 0 zurückzufallen (Ursache verzerrter Defizit-/Überschuss-Werte).
      let existing = [];
      try { existing = JSON.parse(localStorage.getItem('training-days') || '[]'); } catch { existing = []; }
      const freshDates = new Set(json.days.map(d => d.date));
      const merged = [...existing.filter(d => !freshDates.has(d.date)), ...json.days]
        .sort((a, b) => a.date.localeCompare(b.date));
      localStorage.setItem('training-days', JSON.stringify(merged));
      localStorage.setItem('training-sync-at', json.syncedAt);
      setTrainingDays(merged);
      setTrainingSyncAt(json.syncedAt);

      // Abgedeckten Zeitraum erweitern (nie verkleinern).
      if (json.rangeFrom && json.rangeTo) {
        setTrainingSyncCoverage(prev => {
          const next = {
            earliest: prev?.earliest && prev.earliest < json.rangeFrom ? prev.earliest : json.rangeFrom,
            latest:   prev?.latest   && prev.latest   > json.rangeTo   ? prev.latest   : json.rangeTo,
          };
          localStorage.setItem('training-sync-coverage', JSON.stringify(next));
          return next;
        });
      }
    } catch (err) {
      setTrainingSyncError(err.message); // always surface error
      console.warn('Training sync:', err.message);
    }
  };

  // ── KI-Intelligenz ───────────────────────────────────────────────────────────
  const runKiAdjust = async (silent = false) => {
    if (!silent) setLoadingKi(true);
    setKiError(null);
    try {
      // Always read fresh data from localStorage to avoid stale closure issues
      const freshBodyMeasurements = (() => { try { return JSON.parse(localStorage.getItem('body-measurements') || '[]'); } catch { return []; } })();
      const freshTrainingDays     = (() => { try { return JSON.parse(localStorage.getItem('training-days')     || '[]'); } catch { return []; } })();
      const freshHistory          = (() => { try { return JSON.parse(localStorage.getItem('history-data')      || '{}'); } catch { return {}; } })();
      const freshBodyGoals        = (() => { try { return JSON.parse(localStorage.getItem('body-goals')        || 'null') || bodyGoals; } catch { return bodyGoals; } })();
      const freshCalcData         = (() => { try { return JSON.parse(localStorage.getItem('calculator-data')   || 'null') || calculatorData; } catch { return calculatorData; } })();
      const freshMacroGoals       = (() => { try { return JSON.parse(localStorage.getItem('macro-goals')       || 'null') || macroGoals; } catch { return macroGoals; } })();
      const freshCalGoal          = (() => { const v = parseInt(localStorage.getItem('calorie-goal')); return v > 0 ? v : calorieGoal; })();

      // Build nutrition history from stored history (last 14 days)
      // Only include days with real tracked meals (exclude auto-correction placeholders)
      const nutritionHistory = Object.entries(freshHistory)
        .sort(([a], [b]) => a.localeCompare(b))
        .slice(-14)
        .map(([date, meals]) => {
          const realMeals = meals.filter(m => !m.isAutoCorrection);
          if (realMeals.length === 0) return null; // skip auto-correction-only days
          return {
            date,
            kcal:    Math.round(realMeals.reduce((s, m) => s + (m.kcal    || 0), 0)),
            protein: Math.round(realMeals.reduce((s, m) => s + (m.protein || 0), 0)),
            carbs:   Math.round(realMeals.reduce((s, m) => s + (m.carbs   || 0), 0)),
            fat:     Math.round(realMeals.reduce((s, m) => s + (m.fat     || 0), 0)),
            fiber:   Math.round(realMeals.reduce((s, m) => s + (m.fiber   || 0), 0)),
          };
        })
        .filter(d => d && d.kcal > 0);

      const res  = await fetch('/.netlify/functions/ki-adjust', {
        method:  'POST',
        headers: { 'Content-Type': 'application/json' },
        body:    JSON.stringify({
          bodyMeasurements: freshBodyMeasurements,
          bodyGoals:        freshBodyGoals,
          nutritionHistory,
          trainingDays:     freshTrainingDays,
          currentKcalGoal:  freshCalGoal,
          macroGoals:       freshMacroGoals,
          userProfile: {
            age:           freshCalcData.age    ? +freshCalcData.age    : null,
            gender:        freshCalcData.gender || 'male',
            height:        freshCalcData.height ? +freshCalcData.height : null,
            activityFactor: freshCalcData.activity ? +freshCalcData.activity : 1.375,
          },
          rules,
          weightMonitor: computeWeightMonitor(freshBodyMeasurements, rules.referenceDeficit, toDateKey(new Date())),
          energyAvailability: computeEnergyAvailability(freshHistory, freshTrainingDays, freshBodyMeasurements, toDateKey(new Date())),
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'KI-Analyse fehlgeschlagen');

      // Apply new goals — only update if KI returned a valid calorie goal
      if (json.kcalGoal && json.kcalGoal > 0) {
        setCalorieGoal(json.kcalGoal);
        localStorage.setItem('calorie-goal', String(json.kcalGoal));
      }
      if (json.macros) {
        let macros = { ...json.macros };
        const kcalBase = json.kcalGoal || 1700;
        // Protein hard cap: max 170g unabhängig von KI-Ausgabe
        const maxProteinPct = Math.floor((170 * 4 / kcalBase) * 100);
        if (macros.proteinPct > maxProteinPct) {
          const freed = macros.proteinPct - maxProteinPct;
          macros.proteinPct = maxProteinPct;
          macros.carbsPct   = (macros.carbsPct || 30) + freed; // freie kcal zu Carbs
        }
        // Sicherstellen dass Summe = 100%
        const total = macros.proteinPct + macros.carbsPct + macros.fatPct;
        if (total !== 100) macros.carbsPct = Math.max(10, macros.carbsPct + (100 - total));
        if (json.redSRisk && json.proteinMinG && kcalBase > 0) {
          // Bei RED-S: Protein-Minimum sicherstellen (aber max 170g)
          const minProteinPct = Math.ceil((Math.min(json.proteinMinG, 170) * 4 / kcalBase) * 100);
          if (macros.proteinPct < minProteinPct) {
            const diff = minProteinPct - macros.proteinPct;
            macros.proteinPct = minProteinPct;
            macros.carbsPct   = Math.max(10, (macros.carbsPct || 35) - diff);
          }
        }
        const newMacros = { proteinPct: macros.proteinPct, carbsPct: macros.carbsPct, fatPct: macros.fatPct, fiberG: macros.fiberG };
        setMacroGoals(newMacros);
        localStorage.setItem('macro-goals', JSON.stringify(newMacros));
      }

      const now = new Date().toISOString();
      localStorage.setItem('ki-result', JSON.stringify(json));
      localStorage.setItem('ki-adjusted-at', now);
      setKiResult(json);
      setTodayOptimized(null);
    } catch (err) {
      if (!silent) setKiError(err.message);
      else console.warn('Auto KI-adjust:', err.message);
    } finally {
      if (!silent) setLoadingKi(false);
    }
  };

  // ── Optimize today ───────────────────────────────────────────────────────────
  const optimizeToday = () => {
    const today        = trainingDays.find(d => d.date === todayKey);
    const alreadyEaten = (history[todayKey] || []).reduce((s, m) => s + (m.kcal || 0), 0);

    // Use day-type-specific KI goals if available
    let adjustedGoal;
    let trainingBonus = 0;
    let reasonParts   = [];

    if (today && today.totalCalories > 0) {
      // Sporttag: Basis 1800 kcal + volle (Stufe-1-korrigierte) Strava-Kalorien.
      // Kein zusätzlicher Eat-back-Abschlag mehr – das Defizit bleibt dadurch konstant ~300 kcal.
      const restBase  = rules.kcalRestBase;
      const rawBurn   = today.totalCalories;
      const fullRefuel = isFullRefuelDay(today);
      const usedBase  = fullRefuel ? Math.max(rules.maintenanceBase, restBase) : restBase;
      trainingBonus = sportKcalCredit(today);
      adjustedGoal  = dailyGoalFor(today, restBase);
      reasonParts.push(`Trainingstag: ${adjustedGoal} kcal (${usedBase} Basis + ${trainingBonus} Strava, ${today.totalMinutes} Min)${fullRefuel ? ' · Intervall-Volltag, kein Defizit' : ''}`);
    } else {
      // Rest day – nie unter rules.kcalMinDaily (Schlaf/Regeneration)
      adjustedGoal = capDailyGoal(rules.kcalRestBase);
      reasonParts.push(`Ruhetag: ${adjustedGoal} kcal`);
    }

    // Carry-over: if yesterday was under/over goal, partially compensate
    const yesterday = toDateKey(new Date(Date.now() - 86400000));
    const yesterdayMeals = history[yesterday] || [];
    if (yesterdayMeals.length > 0) {
      const yesterdayKcal = Math.round(yesterdayMeals.reduce((s, m) => s + (m.kcal || 0), 0));
      const delta = yesterdayKcal - adjustedGoal;
      if (Math.abs(delta) > 100) {
        const carry = Math.round(delta * -0.25); // compensate 25% of yesterday's delta
        const cappedCarry = Math.max(-200, Math.min(200, carry));
        adjustedGoal += cappedCarry;
        if (cappedCarry !== 0) {
          reasonParts.push(`${cappedCarry > 0 ? '+' : ''}${cappedCarry} kcal Übertrag (gestern ${delta > 0 ? '+' : ''}${delta} kcal)`);
        }
      }
    }

    adjustedGoal = capDailyGoal(adjustedGoal);

    const remaining = Math.max(0, adjustedGoal - Math.round(alreadyEaten));
    const reason    = reasonParts.length > 0 ? reasonParts.join(' · ') : 'Kein Training heute, kein Übertrag';

    setTodayOptimized({
      kcalGoal:      adjustedGoal,
      bonus:         trainingBonus,
      remaining,
      alreadyEaten:  Math.round(alreadyEaten),
      trainingToday: today || null,
      reason,
    });
  };

  // ── Meal suggestions ─────────────────────────────────────────────────────────
  const suggestMeals = async (remainingKcal, remainingMacros) => {
    setLoadingMeals(true);
    setMealsError(null);
    setMealSuggestions(null);
    setShowMealsModal(true);
    try {
      const res = await fetch('/.netlify/functions/suggest-meals', {
        method:  'POST',
        headers: { 'Content-Type': 'application/json' },
        body:    JSON.stringify({
          remainingKcal,
          remainingProtein: remainingMacros.protein,
          remainingCarbs:   remainingMacros.carbs,
          remainingFat:     remainingMacros.fat,
          remainingFiber:   remainingMacros.fiber,
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Vorschläge konnten nicht geladen werden');
      setMealSuggestions(json.meals);
    } catch (err) {
      setMealsError(err.message);
    } finally {
      setLoadingMeals(false);
    }
  };

  // ── Persist ─────────────────────────────────────────────────────────────────
  const saveHistory = (newHistory) => {
    // Auto-clean: past days whose real meals now reach ≥ 1500 kcal lose their correction entry
    const cleaned = {};
    for (const [date, meals] of Object.entries(newHistory)) {
      if (!Array.isArray(meals) || date === todayKey || !meals.some(m => m.isAutoCorrection)) {
        cleaned[date] = meals;
        continue;
      }
      const realKcal    = meals.filter(m => !m.isAutoCorrection).reduce((s, m) => s + (m.kcal || 0), 0);
      const withoutCorr = meals.filter(m => !m.isAutoCorrection);
      if (realKcal >= 1500) {
        if (withoutCorr.length > 0) cleaned[date] = withoutCorr;
        // else: omit date entirely
      } else {
        cleaned[date] = meals;
      }
    }
    setHistory(cleaned);
    localStorage.setItem('history-data', JSON.stringify(cleaned));
    // Tages-Stempel setzen + Auto-Sync zu Supabase (best-effort, no await)
    const ts = new Date().toISOString();
    setDayTs(selectedDate, ts);
    const meals = cleaned[selectedDate] || [];
    const water = waterHistory[selectedDate] || 0;
    syncNutritionDayToSupabase(selectedDate, meals, water, calorieGoal, ts);
  };

  const saveWater = (newWaterHistory) => {
    setWaterHistory(newWaterHistory);
    localStorage.setItem('water-history', JSON.stringify(newWaterHistory));
    // Tages-Stempel setzen + Auto-Sync des aktuellen Tags
    const ts = new Date().toISOString();
    setDayTs(selectedDate, ts);
    const meals = history[selectedDate] || [];
    syncNutritionDayToSupabase(selectedDate, meals, newWaterHistory[selectedDate] || 0, calorieGoal, ts);
  };

  const saveCalorieGoal = (goal) => {
    localStorage.setItem('calorie-goal', goal.toString());
    setCalorieGoal(goal);
  };

  const saveMacroGoals = (goals) => {
    setMacroGoals(goals);
    localStorage.setItem('macro-goals', JSON.stringify(goals));
  };

  const savePresets = (newPresets) => {
    setPresets(newPresets);
    localStorage.setItem('presets-data', JSON.stringify(newPresets));
  };

  const saveBodyMeasurements = (data) => {
    setBodyMeasurements(data);
    localStorage.setItem('body-measurements', JSON.stringify(data));
  };

  const saveBodyGoalsData = (goals) => {
    setBodyGoals(goals);
    localStorage.setItem('body-goals', JSON.stringify(goals));
  };

  const applyPreset = (key) => {
    const p = presets[key];
    saveCalorieGoal(p.kcal);
    saveMacroGoals({ proteinPct: p.proteinPct, carbsPct: p.carbsPct, fatPct: p.fatPct, fiberG: p.fiberG });
    setActivePreset(key);
    localStorage.setItem('active-preset', key);
  };

  // ── Computed macro goals in grams ────────────────────────────────────────────
  // Carb-Ziele nach Aktivitätstyp:
  //   Ruhetag / nur Gehen                      → 150g
  //   Krafttraining (ohne Cardio)              → 200g
  //   Cardio-Tag (Laufen/Rad), Einheit ≤60min  → 250g
  //   Cardio-Einheit > 60min                   → 350g
  //   Radfahren mit VO2max-Training            → 300g (unabhängig von Dauer, eigene Stufe)
  // Protein: 170g immer
  const todayTrainingEntry = trainingDays.find(d => d.date === todayKey);
  const todayActivities    = todayTrainingEntry?.activities || [];
  const todayHasStrength   = todayTrainingEntry?.types?.includes('strength') ?? false;
  const todayHasRun        = todayActivities.some(a => (a.type||'').toLowerCase().includes('run'));
  const isRideActivity     = a => { const t = (a.type||'').toLowerCase(); return t.includes('ride') || t.includes('cycling') || t.includes('virtual'); };
  const isVo2maxRide       = a => isRideActivity(a) && /vo2|intervall|interval|hiit/i.test(a.name||'');
  const todayHasRide       = todayActivities.some(isRideActivity);
  const todayVo2maxRide    = todayActivities.some(isVo2maxRide);
  const todayHasCardio     = todayHasRun || todayHasRide;
  const todayCardioOver60  = todayActivities.some(a =>
    (isRideActivity(a) || (a.type||'').toLowerCase().includes('run')) && !isVo2maxRide(a) && (a.minutes||0) > 60
  );
  const todayIsTrainingDay = todayHasStrength || todayHasCardio;

  const macroGoalGrams = (() => {
    const tier = todayVo2maxRide ? rules.macroCycle
      : todayCardioOver60 ? rules.macroCardioLong
      : todayHasCardio ? rules.macroCardio
      : todayHasStrength ? rules.macroTrain
      : rules.macroRest;
    return { protein: tier.protein, carbs: tier.carbs, fat: tier.fat, fiber: rules.fiberGoal };
  })();

  // ── Derived state ────────────────────────────────────────────────────────────
  const currentMeals = history[selectedDate] || [];
  const currentWater = waterHistory[selectedDate] || 0;
  const isToday = selectedDate === todayKey;

  // Zeitstempel-Vorbelegung beim Tageswechsel: heute = aktuelle Uhrzeit (Nutzer trägt oft
  // erst später ein, als er gegessen hat, und kann den Wert vor dem Speichern anpassen),
  // an vergangenen Tagen neutral 12:00 als Ausgangspunkt für die Nacherfassung.
  useEffect(() => {
    setManualMealTime(
      selectedDate === todayKey
        ? new Date().toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' })
        : '12:00'
    );
  }, [selectedDate]);

  const totals = currentMeals.reduce((acc, meal) => {
    const mn = meal.micronutrients || {};
    return {
      kcal:    acc.kcal    + (meal.kcal    || 0),
      protein: acc.protein + (meal.protein || 0),
      carbs:   acc.carbs   + (meal.carbs   || 0),
      carbsComplex: acc.carbsComplex + (meal.carbsComplex || 0),
      carbsSimple:  acc.carbsSimple  + (meal.carbsSimple  || 0),
      fat:     acc.fat     + (meal.fat     || 0),
      fatSaturated:   acc.fatSaturated   + (meal.fatSaturated   || 0),
      fatUnsaturated: acc.fatUnsaturated + (meal.fatUnsaturated || 0),
      fiber:   acc.fiber   + (meal.fiber   || 0),
      fiberSoluble:   acc.fiberSoluble   + (meal.fiberSoluble   || 0),
      fiberInsoluble: acc.fiberInsoluble + (meal.fiberInsoluble || 0),
      caffeine:       acc.caffeine       + (meal.caffeine || 0),
      caffeineBefore13: acc.caffeineBefore13 + (meal.time < '13:00' ? (meal.caffeine || 0) : 0),
      caffeineAfter13:  acc.caffeineAfter13  + (meal.time >= '13:00' ? (meal.caffeine || 0) : 0),
      fruit:     acc.fruit     + (meal.fruitG     || 0),
      vegetable: acc.vegetable + (meal.vegetableG || 0),
      calcium:    acc.calcium    + (mn.calcium    || 0),
      iron:       acc.iron       + (mn.iron       || 0),
      magnesium:  acc.magnesium  + (mn.magnesium  || 0),
      zinc:       acc.zinc       + (mn.zinc       || 0),
      potassium:  acc.potassium  + (mn.potassium  || 0),
      vitaminC:   acc.vitaminC   + (mn.vitaminC   || 0),
      vitaminD:   acc.vitaminD   + (mn.vitaminD   || 0),
      vitaminB12: acc.vitaminB12 + (mn.vitaminB12 || 0),
      folate:     acc.folate     + (mn.folate     || 0),
    };
  }, { kcal: 0, protein: 0, carbs: 0, carbsComplex: 0, carbsSimple: 0, fat: 0, fatSaturated: 0, fatUnsaturated: 0, fiber: 0,
       fiberSoluble: 0, fiberInsoluble: 0,
       caffeine: 0, caffeineBefore13: 0, caffeineAfter13: 0, fruit: 0, vegetable: 0,
       calcium: 0, iron: 0, magnesium: 0, zinc: 0, potassium: 0,
       vitaminC: 0, vitaminD: 0, vitaminB12: 0, folate: 0 });
  // Whether at least one meal today has micronutrient data
  const hasMicroData = currentMeals.some(m => m.micronutrients);

  // ── Date navigation ──────────────────────────────────────────────────────────
  const navigateDay = (dir) => {
    const d = new Date(selectedDate + 'T12:00:00');
    d.setDate(d.getDate() + dir);
    const key = toDateKey(d);
    if (key <= todayKey) setSelectedDate(key);
  };

  const formatDisplayDate = (dateKey) => {
    if (dateKey === todayKey) return 'Heute';
    const yesterday = new Date();
    yesterday.setDate(yesterday.getDate() - 1);
    if (dateKey === toDateKey(yesterday)) return 'Gestern';
    const d = new Date(dateKey + 'T12:00:00');
    return d.toLocaleDateString('de-DE', { weekday: 'long', day: 'numeric', month: 'long' });
  };

  useEffect(() => {
    if (activeTab === 'day') messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [history]);

  // ── Auto-backfill: Tage < 1500 kcal erhalten Tagesziel als Korrektureintrag ─
  // Läuft auch ohne kiResult (Fallback auf calorieGoal/1800), wird erneut ausgeführt
  // wenn kiResult verfügbar wird (z.B. nach ki-adjust API-Aufruf).
  useEffect(() => {
    // Vor dem ersten Supabase-Pull hat localStorage evtl. noch keine der echten,
    // synchronisierten Mahlzeiten vergangener Tage – ohne diese Sperre würde das
    // hier fälschlich "nicht erfasst" für Tage mit echten Remote-Daten annehmen.
    if (!initialPullDoneRef.current) return;

    const restBase  = rules.kcalRestBase;

    let freshHistory;
    try { freshHistory = JSON.parse(localStorage.getItem('history-data') || '{}'); } catch { return; }

    let changed = false;
    for (let i = 1; i <= 30; i++) {
      const d = new Date();
      d.setDate(d.getDate() - i);
      const dateKey    = toDateKey(d);
      const dayMeals   = Array.isArray(freshHistory[dateKey]) ? freshHistory[dateKey] : [];
      // Bewusst ausgeschlossene Tage (siehe toggleExcludeDay) nie mit einem
      // Tagesziel-Platzhalter überschreiben.
      if (dayMeals.some(m => m.isExcluded)) continue;
      const realKcal   = dayMeals.filter(m => !m.isAutoCorrection).reduce((s, m) => s + (m.kcal || 0), 0);
      const hasCorr    = dayMeals.some(m => m.isAutoCorrection);

      if (realKcal >= 1500) {
        // Real meals sufficient – remove any stale correction
        if (hasCorr) {
          const cleaned = dayMeals.filter(m => !m.isAutoCorrection);
          if (cleaned.length > 0) freshHistory[dateKey] = cleaned;
          else delete freshHistory[dateKey];
          changed = true;
        }
      } else {
        // Below threshold – add/update correction entry
        const training = trainingDays.find(t => t.date === dateKey);
        const dayGoal  = dailyGoalFor(training, restBase);
        const existing = dayMeals.find(m => m.isAutoCorrection);

        if (!existing || existing.kcal !== dayGoal) {
          freshHistory[dateKey] = [
            ...dayMeals.filter(m => !m.isAutoCorrection),
            {
              id:              `auto-correction-${dateKey}`,
              name:            'Tagesziel (nicht erfasst)',
              kcal:            dayGoal,
              protein:         0,
              carbs:           0,
              fat:             0,
              fiber:           0,
              healthScore:     null,
              isAutoCorrection: true,
              correctedAt:     new Date().toISOString(),
            },
          ];
          changed = true;
        }
      }
    }

    if (changed) {
      localStorage.setItem('history-data', JSON.stringify(freshHistory));
      setHistory(freshHistory);
    }
  }, [kiResult, trainingDays, calorieGoal, rules, pullTick]); // eslint-disable-line react-hooks/exhaustive-deps


  // ── Water ────────────────────────────────────────────────────────────────────
  const addWater = (amount) => {
    const newVal = Math.round(Math.max(0, currentWater + amount) * 100) / 100;
    saveWater({ ...waterHistory, [selectedDate]: newVal });
  };

  const resetWater = () => saveWater({ ...waterHistory, [selectedDate]: 0 });

  // ── Meals ────────────────────────────────────────────────────────────────────
  const deleteMeal = (id) => {
    saveHistory({ ...history, [selectedDate]: currentMeals.filter(m => m.id !== id) });
  };

  const clearDay = () => {
    if (!window.confirm('Alle Mahlzeiten dieses Tages löschen?')) return;
    const newHistory = { ...history };
    delete newHistory[selectedDate];
    saveHistory(newHistory);
  };

  // ── Tag aus Statistik ausschließen ──────────────────────────────────────────
  // Für Tage, die bewusst nicht erfasst wurden (z.B. Urlaub) und daher NICHT mit
  // dem Tagesziel als Schätzwert in die Durchschnitte einfließen sollen (anders
  // als "vergessene" Tage, die per Auto-Backfill das Tagesziel als Platzhalter
  // bekommen). Ersetzt alle echten Mahlzeiten des Tages durch einen einzelnen
  // Marker – ein Tag ist entweder erfasst oder ausgeschlossen, nicht beides.
  const isDayExcluded = (meals) => Array.isArray(meals) && meals.some(m => m.isExcluded);
  const toggleExcludeDay = () => {
    if (isDayExcluded(currentMeals)) {
      saveHistory({ ...history, [selectedDate]: currentMeals.filter(m => !m.isExcluded) });
      return;
    }
    if (currentMeals.length > 0 && !window.confirm('Alle Mahlzeiten dieses Tages werden entfernt und der Tag aus den Statistiken ausgeschlossen. Fortfahren?')) return;
    saveHistory({
      ...history,
      [selectedDate]: [{
        id: `excluded-${selectedDate}`,
        name: 'Nicht erfasst (ausgeschlossen)',
        kcal: 0, protein: 0, carbs: 0, fat: 0, fiber: 0,
        isExcluded: true,
        excludedAt: new Date().toISOString(),
      }],
    });
  };

  // ── AI submit ────────────────────────────────────────────────────────────────
  const handleSubmit = async () => {
    if (!input.trim() || loading) return;
    setLoading(true);
    const userInput = input;
    setInput('');
    try {
      const res = await fetch('/.netlify/functions/analyze-food', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ foodText: userInput }),
      });
      if (!res.ok) { const e = await res.json(); throw new Error(e.error || 'Fehler'); }
      const nutrition = await res.json();
      const newMeal = {
        id: Date.now(),
        time: manualMealTime,
        ...nutrition,
      };
      // Eine echte Mahlzeit hebt eine evtl. vorhandene "nicht erfasst"-Markierung auf –
      // der Tag ist ja jetzt (teilweise) erfasst.
      saveHistory({ ...history, [selectedDate]: [...currentMeals.filter(m => !m.isExcluded), newMeal] });
      setSavedFlash(true);
      setTimeout(() => setSavedFlash(false), 2000);
    } catch (err) {
      alert('Fehler: ' + err.message);
    } finally {
      setLoading(false);
    }
  };

  const handleKeyPress = (e) => {
    if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); handleSubmit(); }
  };

  // ── Essens-Foto: KI schätzt, Nutzer gibt frei ────────────────────────────────
  const analyzeFoodPhoto = async (file) => {
    if (!file || !file.type.startsWith('image/')) return;
    setLoadingFoodPhoto(true);
    try {
      const image = await compressImage(file, 1024, 0.75);
      const hint = input.trim(); // optionale Notiz aus dem Textfeld (z.B. "mit extra Käse")
      const res = await fetch('/.netlify/functions/analyze-food-photo', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ image, hint: hint || undefined }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Foto-Analyse fehlgeschlagen');
      // Nichts wird gespeichert – erst nach Freigabe im Dialog
      setPendingFoodAnalysis({ ...json, photo: image });
    } catch (err) {
      alert('Fehler: ' + err.message);
    } finally {
      setLoadingFoodPhoto(false);
    }
  };

  const approveFoodAnalysis = () => {
    if (!pendingFoodAnalysis) return;
    const { photo, assumptions, ...nutrition } = pendingFoodAnalysis; // Foto/Annahmen nicht persistieren
    const newMeal = {
      id: Date.now(),
      time: manualMealTime,
      ...nutrition,
    };
    // Eine echte Mahlzeit hebt eine evtl. vorhandene "nicht erfasst"-Markierung auf.
    saveHistory({ ...history, [selectedDate]: [...currentMeals.filter(m => !m.isExcluded), newMeal] });
    setPendingFoodAnalysis(null);
    setInput('');
    setSavedFlash(true);
    setTimeout(() => setSavedFlash(false), 2000);
  };

  // ── Body Tracking handlers ───────────────────────────────────────────────────
  const handleBodyScreenshot = async (file) => {
    if (!file) return;
    setLoadingBody(true);
    const reader = new FileReader();
    reader.onload = async (e) => {
      const dataUrl = e.target.result;
      setBodyScreenshotPreview(dataUrl);
      const base64 = dataUrl.split(',')[1];
      const mimeType = file.type || 'image/jpeg';
      try {
        const res = await fetch('/.netlify/functions/analyze-body', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ imageBase64: base64, mimeType }),
        });
        if (!res.ok) { const err = await res.json(); throw new Error(err.error || 'Fehler'); }
        const extracted = await res.json();
        setBodyDraft(prev => ({
          ...prev,
          weight:      extracted.weight      != null ? String(extracted.weight)      : prev.weight,
          fatPct:      extracted.fatPct      != null ? String(extracted.fatPct)      : prev.fatPct,
          musclePct:   extracted.musclePct   != null ? String(extracted.musclePct)   : prev.musclePct,
          muscleMassKg:extracted.muscleMassKg!= null ? String(extracted.muscleMassKg): prev.muscleMassKg,
          visceralFat: extracted.visceralFat != null ? String(extracted.visceralFat) : prev.visceralFat,
          bmi:         extracted.bmi         != null ? String(extracted.bmi)         : prev.bmi,
        }));
      } catch (err) {
        alert('Fehler beim Auslesen: ' + err.message);
      } finally {
        setLoadingBody(false);
      }
    };
    reader.readAsDataURL(file);
  };

  const addBodyMeasurement = () => {
    const entry = {
      date: bodyDraft.date || toDateKey(new Date()),
      weight:       bodyDraft.weight       ? parseFloat(bodyDraft.weight)       : null,
      fatPct:       bodyDraft.fatPct       ? parseFloat(bodyDraft.fatPct)       : null,
      musclePct:    bodyDraft.musclePct    ? parseFloat(bodyDraft.musclePct)    : null,
      muscleMassKg: bodyDraft.muscleMassKg ? parseFloat(bodyDraft.muscleMassKg) : null,
      visceralFat:  bodyDraft.visceralFat  ? parseFloat(bodyDraft.visceralFat)  : null,
      bmi:          bodyDraft.bmi          ? parseFloat(bodyDraft.bmi)          : null,
    };
    const updated = [...bodyMeasurements.filter(m => m.date !== entry.date), entry]
      .sort((a, b) => a.date.localeCompare(b.date));
    saveBodyMeasurements(updated);
    setShowBodyModal(false);
    setBodyScreenshotPreview(null);
    setBodyDraft({ date: toDateKey(new Date()), weight: '', fatPct: '', musclePct: '', muscleMassKg: '', visceralFat: '', bmi: '' });
  };

  const runCoachAnalysis = async () => {
    setLoadingCoach(true);
    setCoachAnalysis(null);
    try {
      const last14 = [];
      for (let i = 13; i >= 0; i--) {
        const d = new Date();
        d.setDate(d.getDate() - i);
        const key = toDateKey(d);
        const meals = history[key] || [];
        const realMeals = meals.filter(m => !m.isAutoCorrection);
        if (realMeals.length > 0) {
          const totals = realMeals.reduce((a, m) => ({
            kcal: a.kcal + (m.kcal || 0), protein: a.protein + (m.protein || 0),
            carbs: a.carbs + (m.carbs || 0), fat: a.fat + (m.fat || 0), fiber: a.fiber + (m.fiber || 0),
          }), { kcal: 0, protein: 0, carbs: 0, fat: 0, fiber: 0 });
          last14.push({ date: key, ...Object.fromEntries(Object.entries(totals).map(([k, v]) => [k, Math.round(v)])), mealCount: realMeals.length });
        }
      }
      const res = await fetch('/.netlify/functions/coach-analysis', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ nutritionSummary: last14, bodyMeasurements, bodyGoals }),
      });
      if (!res.ok) { const err = await res.json(); throw new Error(err.error || 'Fehler'); }
      const analysis = await res.json();
      setCoachAnalysis({ ...analysis, generatedAt: new Date().toLocaleString('de-DE') });
    } catch (err) {
      alert('Coach-Analyse Fehler: ' + err.message);
    } finally {
      setLoadingCoach(false);
    }
  };

  // ── Coach Chat ───────────────────────────────────────────────────────────────
  const sendChatMessage = async (overrideText) => {
    const text = (overrideText ?? chatInput).trim();
    if (!text || loadingChat) return;
    setChatInput('');

    const userMsg = { role: 'user', content: text };
    const updatedMessages = [...chatMessages, userMsg];
    setChatMessages(updatedMessages);
    setLoadingChat(true);

    // Scroll to bottom
    setTimeout(() => chatEndRef.current?.scrollIntoView({ behavior: 'smooth' }), 50);

    try {
      // Ernährungskontext letzte 14 Tage aufbauen
      // Auto-Korrektur-Tage werden als "geschätzt" markiert (Makros fehlen)
      const last14 = [];
      for (let i = 13; i >= 0; i--) {
        const d = new Date(); d.setDate(d.getDate() - i);
        const key = toDateKey(d);
        const meals = history[key] || [];
        const realMeals = meals.filter(m => !m.isAutoCorrection);
        const isCorrected = meals.some(m => m.isAutoCorrection);
        if (realMeals.length > 0) {
          const t = realMeals.reduce((a, m) => ({
            kcal: a.kcal + (m.kcal || 0), protein: a.protein + (m.protein || 0),
            carbs: a.carbs + (m.carbs || 0), fat: a.fat + (m.fat || 0), fiber: a.fiber + (m.fiber || 0),
          }), { kcal: 0, protein: 0, carbs: 0, fat: 0, fiber: 0 });
          last14.push({ date: key, ...Object.fromEntries(Object.entries(t).map(([k, v]) => [k, Math.round(v)])) });
        } else if (isCorrected) {
          // Tag nicht erfasst – nur Kaloriengeschätzwert, keine Makros
          const corrKcal = meals.find(m => m.isAutoCorrection)?.kcal || 0;
          last14.push({ date: key, kcal: corrKcal, protein: null, carbs: null, fat: null, fiber: null, estimated: true });
        }
      }
      const todayMeals = history[todayKey]?.filter(m => !m.isAutoCorrection) || [];

      const res = await fetch('/.netlify/functions/coach-chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          messages: updatedMessages,
          context: {
            nutritionHistory: last14,
            bodyMeasurements,
            bodyGoals,
            trainingDays,
            calorieGoalRest: capDailyGoal(rules.kcalRestBase),
            macroGoals: kiResult,
            todayDate: todayKey,
            todayMeals,
            rules,
          },
        }),
      });
      if (!res.ok) { const err = await res.json(); throw new Error(err.error || 'Fehler'); }
      const { reply } = await res.json();
      setChatMessages(prev => [...prev, { role: 'assistant', content: reply }]);
      setTimeout(() => chatEndRef.current?.scrollIntoView({ behavior: 'smooth' }), 50);
    } catch (err) {
      setChatMessages(prev => [...prev, { role: 'assistant', content: `⚠️ Fehler: ${err.message}` }]);
    } finally {
      setLoadingChat(false);
    }
  };

  // ── Cycling Nutrition ────────────────────────────────────────────────────────
  const calcCyclingNutrition = async () => {
    if (cyclingBlocks.length === 0 || cyclingBlocks.every(b => !b.minutes)) return;
    setLoadingCycling(true);
    setCyclingError(null);
    setCyclingResult(null);
    try {
      const latest = bodyMeasurements[bodyMeasurements.length - 1];
      const weightKg = cyclingWeight ? +cyclingWeight : (latest?.weight || 75);
      const res = await fetch('/.netlify/functions/cycling-nutrition', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          blocks: cyclingBlocks.filter(b => b.minutes > 0),
          weightKg,
          ftpWatts: cyclingFtp ? +cyclingFtp : undefined,
          rules,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Fehler');
      setCyclingResult(data);
    } catch (err) {
      setCyclingError(err.message);
    } finally {
      setLoadingCycling(false);
    }
  };

  // Holt die zuletzt absolvierte Strava-Rad-Einheit und passt den Recovery-Plan
  // an die tatsächlichen Daten an.
  const syncRideFromStrava = async () => {
    setLoadingRideSync(true);
    setCyclingError(null);
    try {
      const rideRes = await fetch('/.netlify/functions/sync-ride', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(rules),
      });
      const ride = await rideRes.json();
      if (!rideRes.ok) throw new Error(ride.error || 'Strava-Sync fehlgeschlagen');
      if (!ride.found) {
        setCyclingError(ride.message || 'Keine Rad-Einheit gefunden.');
        return;
      }

      // UI mit tatsächlichen Blöcken aktualisieren
      if (Array.isArray(ride.blocks) && ride.blocks.length > 0) {
        setCyclingBlocks(ride.blocks);
      }
      setSyncedRide(ride.activity);

      // Recovery-Plan auf Basis der echten Daten berechnen
      const latest   = bodyMeasurements[bodyMeasurements.length - 1];
      const weightKg = cyclingWeight ? +cyclingWeight : (latest?.weight || 75);

      setLoadingCycling(true);
      setCyclingResult(null);
      const res = await fetch('/.netlify/functions/cycling-nutrition', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          blocks:   ride.blocks,
          weightKg,
          ftpWatts: cyclingFtp ? +cyclingFtp : undefined,
          actual: {
            kcal:       ride.activity.calories,
            avgHR:      ride.activity.avgHR,
            maxHR:      ride.activity.maxHR,
            avgWatts:   ride.activity.avgWatts,
            distanceKm: ride.activity.distanceKm,
            name:       ride.activity.name,
            zoneSource: ride.zoneSource,
          },
          rules,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Fehler bei Ernährungsberechnung');
      setCyclingResult(data);
    } catch (err) {
      setCyclingError(err.message);
    } finally {
      setLoadingRideSync(false);
      setLoadingCycling(false);
    }
  };

  // ── Calculator ───────────────────────────────────────────────────────────────
  const calculateCalorieGoal = () => {
    const { gender, age, weight, height, activity, goal } = calculatorData;
    if (!age || !weight || !height) { alert('Bitte fülle alle Felder aus!'); return; }
    let bmr = gender === 'male'
      ? 10 * +weight + 6.25 * +height - 5 * +age + 5
      : 10 * +weight + 6.25 * +height - 5 * +age - 161;
    let tdee = bmr * +activity;
    if (goal === 'lose') tdee -= 500;
    else if (goal === 'gain') tdee += 500;
    setCalculatedGoal(Math.round(tdee));
    localStorage.setItem('calculator-data', JSON.stringify(calculatorData));
  };

  // ── Stats helpers ────────────────────────────────────────────────────────────
  // Rollierendes 7-Tage-Fenster, offset 0 = bis heute, -1 = die 7 Tage davor, ...
  const getWeekDays = (offset = 0) =>
    Array.from({ length: 7 }, (_, i) => {
      const d = new Date();
      d.setDate(d.getDate() + offset * 7 - (6 - i));
      return toDateKey(d);
    });

  // Aggregiert Körpermessungen je Woche/Monat (jüngste Messung pro Bucket gewinnt),
  // für den Gewichtsverlauf-Chart im Coach-Tab.
  const getBodyTrend = (granularity) => {
    if (bodyMeasurements.length === 0) return [];
    const sorted = [...bodyMeasurements].sort((a, b) => a.date.localeCompare(b.date));
    const bucketKey = (dateStr) => {
      const d = new Date(dateStr + 'T12:00:00');
      if (granularity === 'weeks') {
        const dow = d.getDay() || 7; // Sonntag(0) -> 7
        const monday = new Date(d);
        monday.setDate(d.getDate() - dow + 1);
        return toDateKey(monday);
      }
      return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-01`;
    };
    const buckets = {};
    sorted.forEach(m => { buckets[bucketKey(m.date)] = m; });
    const keys = Object.keys(buckets).sort();
    const numBuckets = granularity === 'weeks' ? 12 : 9;
    return keys.slice(-numBuckets).map(k => buckets[k]);
  };

  // offset: 0 = aktueller Monat, -1 = Vormonat, -2 = vorletzter Monat, ...
  const getMonthDays = (offset = 0) => {
    const now = new Date();
    const year  = now.getFullYear();
    const month = now.getMonth() + offset;
    const isCurrentMonth = offset === 0;
    const daysInMonth = new Date(year, month + 1, 0).getDate();
    const lastDay = isCurrentMonth ? now.getDate() : daysInMonth;
    return Array.from({ length: lastDay }, (_, i) =>
      toDateKey(new Date(year, month, i + 1))
    );
  };

  // offset: 0 = letzte 3 Kalendermonate (bis heute), -1 = die 3 Monate davor, ...
  // (new Date() normalisiert Monate außerhalb 0-11 automatisch über Jahresgrenzen hinweg)
  const getQuarterDays = (offset = 0) => {
    const now = new Date();
    const year = now.getFullYear();
    const endMonth   = now.getMonth() + offset * 3;
    const startMonth = endMonth - 2;
    const isCurrentPeriod = offset === 0;
    const days = [];
    for (let m = startMonth; m < endMonth; m++) {
      const daysInMonth = new Date(year, m + 1, 0).getDate();
      for (let d = 1; d <= daysInMonth; d++) days.push(toDateKey(new Date(year, m, d)));
    }
    const daysInEndMonth = new Date(year, endMonth + 1, 0).getDate();
    const lastDay = isCurrentPeriod ? now.getDate() : daysInEndMonth;
    for (let d = 1; d <= lastDay; d++) days.push(toDateKey(new Date(year, endMonth, d)));
    return days;
  };

  const calcStats = (days) => {
    // Vergessene Tage (< 1500 kcal echte Einträge, außer heute) → Tagesziel als Wert.
    // Korrektureinträge (isAutoCorrection) werden automatisch per Backfill gesetzt und
    // hier nur zur Erkennung genutzt – der kcal-Wert steckt bereits in den meals.
    const restBase    = rules.kcalRestBase;
    // Erhaltungskalorien-Basis (ohne Sport) für die Defizit-Anzeige
    const tdeeNoSport = rules.maintenanceBase;

    // Bewusst ausgeschlossene Tage (z.B. Urlaub, siehe toggleExcludeDay) fließen
    // NICHT in Summen/Durchschnitte ein – anders als "vergessene" Tage, die als
    // Schätzung das Tagesziel bekommen. Sie zählen auch nicht zum Nenner (n).
    const tracked = days.filter(d => !isDayExcluded(history[d] || []));
    const excludedDays = days.length - tracked.length;
    if (tracked.length === 0) return null;

    const sums = tracked.reduce((acc, d) => {
      const meals        = history[d] || [];
      const hasCorrEntry = meals.some(m => m.isAutoCorrection);
      const kcalLogged   = meals.reduce((s, m) => s + (m.kcal || 0), 0);
      const realKcal     = hasCorrEntry ? meals.filter(m => !m.isAutoCorrection).reduce((s, m) => s + (m.kcal || 0), 0) : kcalLogged;
      const isToday_     = d === todayKey;
      const training     = trainingDays.find(t => t.date === d);
      const dayGoal      = dailyGoalFor(training, restBase);
      // Fallback display-only (no backfill entry yet, day < 1500)
      const useGoal      = !isToday_ && !hasCorrEntry && realKcal < 1500;
      const kcalEff      = useGoal ? dayGoal : kcalLogged;
      if (useGoal) {
        return { ...acc, kcal: acc.kcal + kcalEff, sport: acc.sport + (training?.totalCalories || 0) };
      }
      // Correction entries contribute only kcal (macros = 0 for untracked days)
      const mealSums = meals.reduce((a, m) => ({
        kcal:    a.kcal    + (m.kcal    || 0),
        protein: a.protein + (!m.isAutoCorrection ? (m.protein || 0) : 0),
        carbs:   a.carbs   + (!m.isAutoCorrection ? (m.carbs   || 0) : 0),
        fat:     a.fat     + (!m.isAutoCorrection ? (m.fat     || 0) : 0),
        fiber:   a.fiber   + (!m.isAutoCorrection ? (m.fiber   || 0) : 0),
      }), acc);
      return { ...mealSums, sport: acc.sport + (training?.totalCalories || 0) };
    }, { kcal: 0, protein: 0, carbs: 0, fat: 0, fiber: 0, sport: 0 });

    const n = tracked.length;
    const waterDays = days.filter(d => (waterHistory[d] || 0) > 0);
    const waterSum = waterDays.reduce((acc, d) => acc + (waterHistory[d] || 0), 0);

    const dayData = days.map(d => {
      const meals        = history[d] || [];
      const excluded     = isDayExcluded(meals);
      const training     = trainingDays.find(t => t.date === d);
      const dayGoal      = dailyGoalFor(training, restBase);
      const kcalLogged   = Math.round(meals.reduce((a, m) => a + (m.kcal || 0), 0));
      const isToday_     = d === todayKey;
      const hasCorrEntry = meals.some(m => m.isAutoCorrection);
      const realKcal     = hasCorrEntry ? Math.round(meals.filter(m => !m.isAutoCorrection).reduce((s, m) => s + (m.kcal || 0), 0)) : kcalLogged;
      const useGoal      = !isToday_ && !hasCorrEntry && realKcal < 1500;
      const kcalDisplay  = excluded ? null : (useGoal ? dayGoal : kcalLogged);
      const sportKcal    = training?.totalCalories || 0;
      const net          = excluded ? null : Math.round(kcalDisplay - sportKcal);
      // Erhaltungskalorien = tdeeNoSport (maintenanceBase) + sportKcal = tdeeNoSport - net (äquivalent umgestellt)
      const erhaltung    = tdeeNoSport + sportKcal;
      const deficit      = excluded ? null : Math.round(tdeeNoSport - net);
      const plannedDeficit = Math.round(erhaltung - dayGoal);
      return {
        date:        d,
        excluded,
        kcal:        kcalLogged,
        kcalDisplay,
        untracked:   !excluded && (hasCorrEntry || useGoal),
        protein: Math.round(meals.filter(m => !m.isAutoCorrection).reduce((a, m) => a + (m.protein || 0), 0)),
        carbs:   Math.round(meals.filter(m => !m.isAutoCorrection).reduce((a, m) => a + (m.carbs   || 0), 0)),
        fat:     Math.round(meals.filter(m => !m.isAutoCorrection).reduce((a, m) => a + (m.fat     || 0), 0)),
        fatSaturated:   Math.round(meals.filter(m => !m.isAutoCorrection).reduce((a, m) => a + (m.fatSaturated   || 0), 0)),
        fatUnsaturated: Math.round(meals.filter(m => !m.isAutoCorrection).reduce((a, m) => a + (m.fatUnsaturated || 0), 0)),
        satFatMaxG: rules.satFatGoal,
        fiber:   Math.round(meals.filter(m => !m.isAutoCorrection).reduce((a, m) => a + (m.fiber   || 0), 0)),
        // Makros ab 18 Uhr – für die Ernährung×Schlaf-Auswertung in der Historie.
        eveningKcal:    Math.round(meals.filter(m => !m.isAutoCorrection && m.time >= '18:00').reduce((a, m) => a + (m.kcal    || 0), 0)),
        eveningProtein: Math.round(meals.filter(m => !m.isAutoCorrection && m.time >= '18:00').reduce((a, m) => a + (m.protein || 0), 0)),
        eveningCarbsComplex: Math.round(meals.filter(m => !m.isAutoCorrection && m.time >= '18:00').reduce((a, m) => a + (m.carbsComplex || 0), 0)),
        eveningCarbsSimple:  Math.round(meals.filter(m => !m.isAutoCorrection && m.time >= '18:00').reduce((a, m) => a + (m.carbsSimple  || 0), 0)),
        eveningFat:     Math.round(meals.filter(m => !m.isAutoCorrection && m.time >= '18:00').reduce((a, m) => a + (m.fat     || 0), 0)),
        water:   waterHistory[d] || 0,
        goal:    dayGoal,
        erhaltung,
        plannedDeficit,
        sport:   sportKcal,
        net,
        deficit,
      };
    });

    const maxKcal = Math.max(...dayData.filter(d => !d.excluded).map(d => Math.max(d.kcalDisplay || d.kcal, d.goal)), 1);
    // Heute ist noch nicht abgeschlossen (Essen/Sport ggf. noch nicht vollständig erfasst) →
    // aus Netto-/Defizit-Berechnungen ausschließen, sonst verzerrt der unvollständige Tag den Schnitt.
    // Ausgeschlossene Tage (excluded) fließen ebenfalls nicht ein.
    const statDays     = dayData.filter(d => !d.excluded);
    const netDays      = statDays.filter(d => d.date !== todayKey);
    const deficitDays  = statDays.filter(d => d.deficit !== null && d.date !== todayKey);
    const deficitSum   = deficitDays.length ? Math.round(deficitDays.reduce((s, d) => s + d.deficit, 0)) : null;
    // Geplantes Defizit basiert auf dem Tagesziel (nicht der tatsächlichen Aufnahme) und ist
    // daher auch für den laufenden Tag gültig – kein Ausschluss von "heute" nötig.
    const plannedDeficitSum = statDays.length ? Math.round(statDays.reduce((s, d) => s + d.plannedDeficit, 0)) : 0;

    return {
      avg: {
        kcal: Math.round(sums.kcal / n),
        protein: Math.round(sums.protein / n),
        carbs: Math.round(sums.carbs / n),
        fat: Math.round(sums.fat / n),
        fiber: Math.round(sums.fiber / n),
        sport: Math.round(sums.sport / n),
        net: netDays.length ? Math.round(netDays.reduce((s, d) => s + d.net, 0) / netDays.length) : null,
        deficit: deficitDays.length ? Math.round(deficitSum / deficitDays.length) : null,
        erhaltung: statDays.length ? Math.round(statDays.reduce((s, d) => s + d.erhaltung, 0) / statDays.length) : 0,
        plannedDeficit: statDays.length ? Math.round(plannedDeficitSum / statDays.length) : 0,
      },
      trackedDays: n,
      totalDays: days.length,
      excludedDays,
      avgWater: waterDays.length > 0 ? (waterSum / waterDays.length).toFixed(1) : '0.0',
      dayData,
      maxKcal,
      tdeeNoSport,
      deficitSum,
      deficitDaysCount: deficitDays.length,
      plannedDeficitSum,
    };
  };

  // ── Ernährung × Schlaf/Recovery ──────────────────────────────────────────────
  const loadSickDays = async () => {
    // `type` existiert erst ab Migration 026 — fehlt sie, ohne die Spalte
    // laden und alles als 'sick' werten, damit die App vorher weiterläuft.
    let { data, error } = await sbClient.from('sick_days')
      .select('date, note, type').order('date', { ascending: false });
    if (error) {
      const fb = await sbClient.from('sick_days').select('date, note').order('date', { ascending: false });
      data = (fb.data || []).map(r => ({ ...r, type: 'sick' }));
    }
    const markers = (data || []).map(r => ({ date: r.date, type: r.type || 'sick', note: r.note }));
    setDayMarkers(markers);
    return markers;
  };

  // Marker für einen Tag an-/abschalten — für die Chips in der Tagesansicht.
  const toggleDayMarker = async (date, type) => {
    const exists = dayMarkers.some(m => m.date === date && m.type === type);
    setMarkerBusy(`${date}-${type}`);
    try {
      if (exists) {
        await sbClient.from('sick_days').delete()
          .eq('user_id', NUTRITION_USER_ID).eq('date', date).eq('type', type);
      } else {
        await sbClient.from('sick_days').upsert(
          { user_id: NUTRITION_USER_ID, date, type, note: null },
          { onConflict: 'user_id,date,type' }
        );
      }
      await loadSickDays();
    } finally { setMarkerBusy(null); }
  };

  const runSleepQuick = async () => {
    setLoadingSleepQuick(true); setSleepQuickError(null);
    try {
      const res = await fetch('/.netlify/functions/nutrition-sleep-quick', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' });
      if (!res.ok) { const d = await res.json().catch(() => ({})); throw new Error(d.error || `Fehler ${res.status}`); }
      setSleepQuick(await res.json());
    } catch (err) { setSleepQuickError(err.message); }
    setLoadingSleepQuick(false);
  };

  const addSickDay = async () => {
    if (!sickDraftDate) return;
    setSavingSick(true);
    try {
      await sbClient.from('sick_days').upsert(
        { user_id: NUTRITION_USER_ID, date: sickDraftDate, type: sickDraftType, note: sickDraftNote || null },
        { onConflict: 'user_id,date,type' }
      );
      setSickDraftNote('');
      await loadSickDays();
      runSleepQuick();
    } finally { setSavingSick(false); }
  };

  const removeSickDay = async (date, type = 'sick') => {
    await sbClient.from('sick_days').delete()
      .eq('user_id', NUTRITION_USER_ID).eq('date', date).eq('type', type);
    await loadSickDays();
    runSleepQuick();
  };

  const startDeepSleepAnalysis = async () => {
    setDeepStatus('running'); setDeepError(null); setDeepResult(null);
    try {
      const jobId = crypto.randomUUID();
      await sbClient.from('analysis_jobs').insert({
        id: jobId, user_id: NUTRITION_USER_ID, status: 'pending',
        created_at: new Date().toISOString(), updated_at: new Date().toISOString(),
      });
      const trigger = await fetch('/.netlify/functions/correlate-nutrition-sleep-background', {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ jobId }),
      });
      if (!trigger.ok && trigger.status !== 202) throw new Error(`Server-Fehler (${trigger.status})`);

      const started = Date.now();
      while (Date.now() - started < 5 * 60 * 1000) {
        await new Promise(r => setTimeout(r, 2500));
        const { data: job } = await sbClient.from('analysis_jobs').select('status, result, error').eq('id', jobId).single();
        if (!job || job.status === 'pending' || job.status === 'processing') continue;
        if (job.status === 'error') throw new Error(job.error || 'Analyse fehlgeschlagen');
        if (job.status === 'done') { setDeepResult(job.result); setDeepStatus('done'); return; }
      }
      throw new Error('Zeitüberschreitung — die Analyse dauert ungewöhnlich lange.');
    } catch (err) {
      setDeepError(err.message); setDeepStatus('error');
    }
  };

  useEffect(() => {
    if (activeTab === 'schlaf' && !sleepQuick && !loadingSleepQuick) {
      loadSickDays().then(() => runSleepQuick());
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeTab]);

  // ── Ernährungsberater ─────────────────────────────────────────────────────
  const loadAdvisorLatest = async () => {
    setAdvisorLoadingInitial(true);
    try {
      const { data } = await sbClient.from('nutrition_advisor_results')
        .select('result, generated_at, trigger').eq('user_id', NUTRITION_USER_ID).maybeSingle();
      if (data) {
        setAdvisorResult(data.result);
        setAdvisorMeta({ generatedAt: data.generated_at, trigger: data.trigger });
      }
    } finally { setAdvisorLoadingInitial(false); }
  };

  const runAdvisor = async () => {
    setAdvisorStatus('running'); setAdvisorError(null);
    try {
      const jobId = crypto.randomUUID();
      await sbClient.from('analysis_jobs').insert({
        id: jobId, user_id: NUTRITION_USER_ID, status: 'pending',
        created_at: new Date().toISOString(), updated_at: new Date().toISOString(),
      });
      const trigger = await fetch('/.netlify/functions/nutrition-advisor-background', {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ jobId }),
      });
      if (!trigger.ok && trigger.status !== 202) throw new Error(`Server-Fehler (${trigger.status})`);

      const started = Date.now();
      while (Date.now() - started < 5 * 60 * 1000) {
        await new Promise(r => setTimeout(r, 2500));
        const { data: job } = await sbClient.from('analysis_jobs').select('status, result, error').eq('id', jobId).single();
        if (!job || job.status === 'pending' || job.status === 'processing') continue;
        if (job.status === 'error') throw new Error(job.error || 'Bewertung fehlgeschlagen');
        if (job.status === 'done') {
          setAdvisorResult(job.result);
          setAdvisorMeta({ generatedAt: new Date().toISOString(), trigger: 'manual' });
          setAdvisorStatus(null);
          return;
        }
      }
      throw new Error('Zeitüberschreitung — die Bewertung dauert ungewöhnlich lange.');
    } catch (err) {
      setAdvisorError(err.message); setAdvisorStatus('error');
    }
  };

  useEffect(() => {
    if (activeTab === 'berater' && !advisorResult && !advisorLoadingInitial) {
      loadAdvisorLatest();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeTab]);

  // ── Water UI ─────────────────────────────────────────────────────────────────
  const waterPct = Math.min((currentWater / 3) * 100, 100);
  const waterBarColor =
    currentWater >= 3 ? 'from-emerald-400 to-green-500' :
    currentWater >= 2 ? 'from-yellow-400 to-amber-400' :
    currentWater >= 1 ? 'from-orange-400 to-amber-500' :
    'from-red-400 to-orange-400';
  const waterStatusText =
    currentWater >= 3 ? '🎉 Idealziel erreicht!' :
    currentWater >= 2
      ? `✓ Minimum erreicht · Noch ${(3 - currentWater).toFixed(2).replace(/\.?0+$/, '')}L bis Ideal (3L)`
      : `Noch ${(2 - currentWater).toFixed(2).replace(/\.?0+$/, '')}L bis Minimum (2L)`;
  const waterStatusColor =
    currentWater >= 3 ? 'text-green-600' :
    currentWater >= 2 ? 'text-amber-600' :
    'text-orange-600';

  if (loadingInitial) {
    return (
      <div className="min-h-screen bg-gradient-to-br from-emerald-50 via-teal-50 to-cyan-50 flex items-center justify-center">
        <Loader2 className="w-8 h-8 animate-spin text-emerald-600" />
      </div>
    );
  }

  const weekDays = getWeekDays(weekOffset);
  const monthDays = getMonthDays(monthOffset);
  const quarterDays = getQuarterDays(quarterOffset);
  const weekStats = calcStats(weekDays);
  const monthStats = calcStats(monthDays);
  const quarterStats = calcStats(quarterDays);

  // ── Health score label ───────────────────────────────────────────────────────
  const healthLabel = (s) =>
    ['', 'Sehr gesund', 'Gesund', 'Okay', 'Weniger gesund', 'Ungesund', 'Sehr ungesund'][s] || '';

  const healthColors = (s) =>
    s <= 2
      ? { bg: 'bg-green-50 border-green-200', circle: 'bg-gradient-to-br from-green-500 to-emerald-500', title: 'text-green-800', text: 'text-green-700', badge: 'bg-gradient-to-r from-green-500 to-emerald-500' }
      : s <= 4
      ? { bg: 'bg-yellow-50 border-yellow-200', circle: 'bg-gradient-to-br from-yellow-500 to-amber-500', title: 'text-yellow-800', text: 'text-yellow-700', badge: 'bg-gradient-to-r from-yellow-500 to-amber-500' }
      : { bg: 'bg-red-50 border-red-200', circle: 'bg-gradient-to-br from-red-500 to-rose-500', title: 'text-red-800', text: 'text-red-700', badge: 'bg-gradient-to-r from-red-500 to-rose-500' };

  // ── Claude Export ────────────────────────────────────────────────────────────
  const buildClaudeExport = (mode = 'data') => {
    const now = new Date();
    const days14 = Array.from({ length: 14 }, (_, i) => {
      const d = new Date(now);
      d.setDate(d.getDate() - 13 + i);
      return toDateKey(d);
    });

    // Ernährung letzte 14 Tage
    const nutritionLines = days14.map(dateKey => {
      const meals   = (history[dateKey] || []).filter(m => !m.isAutoCorrection);
      const strava  = trainingDays.find(t => t.date === dateKey);
      const kcal    = Math.round(meals.reduce((s, m) => s + (m.kcal    || 0), 0));
      const prot    = Math.round(meals.reduce((s, m) => s + (m.protein || 0), 0));
      const carbs   = Math.round(meals.reduce((s, m) => s + (m.carbs   || 0), 0));
      const fat     = Math.round(meals.reduce((s, m) => s + (m.fat     || 0), 0));
      const label   = new Date(dateKey + 'T12:00:00').toLocaleDateString('de-DE', { weekday: 'short', day: '2-digit', month: '2-digit' });
      const trainStr = strava ? ` | Training: ${strava.totalCalories} kcal, ${strava.totalMinutes} min (${(strava.types||[]).join('+')})` : '';
      return kcal > 0
        ? `${label}: ${kcal} kcal | P ${prot}g | C ${carbs}g | F ${fat}g${trainStr}`
        : `${label}: nicht erfasst${trainStr}`;
    }).join('\n');

    // Körperdaten (letzte 8 Messungen)
    const bodyLines = [...bodyMeasurements].slice(-8).map(m =>
      `${m.date}: ${m.weight ?? '-'} kg | KFA ${m.fatPct ?? '-'}% | Muskeln ${m.musclePct ?? '-'}% | Viszeral ${m.visceralFat ?? '-'}`
    ).join('\n') || 'Keine Körperdaten vorhanden';

    // Ziele
    const goalLine = bodyGoals.weight
      ? `Ziel: ${bodyGoals.weight} kg | KFA ${bodyGoals.fatPct ?? '-'}% | Muskeln ${bodyGoals.musclePct ?? '-'}%`
      : 'Keine Körperziele definiert';

    // Makroziele
    const macroLine = kiResult?.macroGoalsRestDay
      ? `Ruhetag: ${capDailyGoal(kiResult.kcalGoalRestDay)} kcal (immer ${rules.kcalMinDaily}) | P ${kiResult.macroGoalsRestDay.proteinG}g | C ${kiResult.macroGoalsRestDay.carbsG}g | F ${kiResult.macroGoalsRestDay.fatG}g
Trainingstag (Basis): ${kiResult.kcalGoalRestDay} kcal Basis + volle (−${rules.stravaDeflation}% korrigierte) Strava-kcal (Ziel min. ${rules.kcalMinDaily} kcal, keine Obergrenze)
Krafttraining (ohne Cardio): P ${rules.macroTrain.protein}g | C ${rules.macroTrain.carbs}g | F ${rules.macroTrain.fat}g
Cardio-Tag (Laufen/Rad, ≤60min): C ${rules.macroCardio.carbs}g | F ${rules.macroCardio.fat}g
Cardio-Einheit >60min: C ${rules.macroCardioLong.carbs}g | F ${rules.macroCardioLong.fat}g
VO2max-Rad (unabhängig von Dauer): C ${rules.macroCycle.carbs}g | F ${rules.macroCycle.fat}g`
      : `Kalorienziel: ${calorieGoal} kcal`;

    const header = mode === 'training'
      ? `Du bist mein persönlicher Fitness- und Ernährungscoach. Analysiere meine Daten der letzten 2 Wochen und optimiere meinen Trainings- und Ernährungsplan für die nächsten 4 Wochen.

Berücksichtige dabei:
- Mein primäres Ziel ist Fettreduktion bei Erhalt der Muskelmasse und Regenerationsfähigkeit
- Ich fahre hauptsächlich Radsport (Strava) mit gelegentlichem Kraft- und Lauftraining
- Ruhetag: immer ${rules.kcalMinDaily} kcal | Sporttage: Basis ${rules.kcalRestBase} kcal + volle (−${rules.stravaDeflation}% korrigierte) Strava-kcal, kein zusätzlicher Eat-back-Abschlag
- Tagesziel-Untergrenze ${rules.kcalMinDaily} kcal (Schlaf/Regeneration), keine Obergrenze mehr
- Strava-Kalorien werden pauschal um ${rules.stravaDeflation}% nach unten korrigiert (Überschätzung) – diese Korrektur dient nur der Genauigkeit, nicht dem Defizit
- Das Defizit ergibt sich ausschließlich aus Erhaltungskalorien (${rules.maintenanceBase} + Sport-kcal) minus Tagesziel und bleibt dadurch konstant ~${rules.maintenanceBase - rules.kcalRestBase} kcal (Ruhetag ~${rules.maintenanceBase - rules.kcalMinDaily} kcal)
- RED-S-Risiko vermeiden: kein extremes Defizit an Intensivtagen

Erstelle einen konkreten Wochenplan mit:
1. Trainingsstruktur (Intensität, Dauer, Erholung)
2. Ernährungsstrategie pro Trainingstyp
3. Konkrete Mahlzeitenbeispiele
4. Anpassungen basierend auf den Trends in meinen Daten

`
      : `Hier sind meine aktuellen Fitness- und Ernährungsdaten der letzten 2 Wochen:\n\n`;

    return `${header}═══ KÖRPERDATEN ═══
${bodyLines}

${goalLine}

═══ KALORIE- & MAKROZIELE ═══
${macroLine}

═══ ERNÄHRUNG & TRAINING – LETZTE 14 TAGE ═══
${nutritionLines}

═══ STRAVA-TRAINING (letzte 14 Tage) ═══
${trainingDays.filter(d => {
  const diff = (now - new Date(d.date + 'T12:00:00')) / 86400000;
  return diff >= 0 && diff <= 14;
}).map(d => `${d.date}: ${d.totalCalories} kcal, ${d.totalMinutes} min, ${(d.types||[]).join('+')}`).join('\n') || 'Keine Strava-Daten'}`;
  };

  const shareWithClaude = async (mode = 'data') => {
    const text = buildClaudeExport(mode);
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      // Fallback: textarea-Trick
      const ta = document.createElement('textarea');
      ta.value = text;
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      document.body.removeChild(ta);
    }
    setClaudeCopied(mode);
    setTimeout(() => setClaudeCopied(null), 3000);
    window.open('https://claude.ai/new', '_blank');
  };

  // ── Render ───────────────────────────────────────────────────────────────────
  return (
    <div className="min-h-screen bg-gradient-to-br from-emerald-50 via-teal-50 to-cyan-50 p-4 md:p-8 font-sans">
      <style>{`
        @import url('https://fonts.googleapis.com/css2?family=Outfit:wght@400;500;600;700&family=Space+Mono:wght@400;700&display=swap');
        * { font-family: 'Outfit', sans-serif; }
        .mono { font-family: 'Space Mono', monospace; }
        .glass {
          background: rgba(255,255,255,0.7);
          backdrop-filter: blur(20px);
          -webkit-backdrop-filter: blur(20px);
          border: 1px solid rgba(255,255,255,0.5);
        }
        .stat-card { transition: all 0.3s ease; }
        .stat-card:hover { transform: translateY(-2px); box-shadow: 0 8px 16px rgba(0,0,0,0.1); }
        .meal-card { animation: slideIn 0.4s ease-out forwards; opacity: 0; }
        @keyframes slideIn { from { opacity: 0; transform: translateY(20px); } to { opacity: 1; transform: translateY(0); } }
        .input-glow:focus { box-shadow: 0 0 0 3px rgba(16,185,129,0.1); }
      `}</style>

      <div className="max-w-4xl mx-auto">

        {/* ── Header ── */}
        <div className="text-center mb-6">
          <div className="inline-flex items-center gap-3 mb-3">
            <div className="w-12 h-12 rounded-2xl bg-gradient-to-br from-emerald-500 to-teal-500 flex items-center justify-center shadow-lg">
              <Flame className="w-7 h-7 text-white" />
            </div>
            <h1 className="text-4xl md:text-5xl font-bold bg-gradient-to-r from-emerald-600 to-teal-600 bg-clip-text text-transparent">
              Kalorienzähler V2
            </h1>
          </div>
          <p className="text-slate-500 text-sm">KI-gestützte Nährwertanalyse mit Google Gemini (Kostenlos!)</p>
          <div className="flex gap-3 justify-center mt-4 flex-wrap">
            <button
              onClick={clearDay}
              className="px-4 py-2 rounded-xl bg-slate-200 hover:bg-slate-300 text-slate-700 text-sm font-medium transition-colors"
            >
              Tag leeren
            </button>
            <button
              onClick={() => setShowCalculator(true)}
              className="px-4 py-2 rounded-xl bg-gradient-to-r from-blue-500 to-indigo-500 hover:from-blue-600 hover:to-indigo-600 text-white text-sm font-medium transition-all shadow-md flex items-center gap-2"
            >
              <Calculator className="w-4 h-4" />
              Kalorienziel
            </button>
            <button
              onClick={() => { setMacroDraft({ ...macroGoals }); setShowMacroGoals(true); }}
              className="px-4 py-2 rounded-xl bg-gradient-to-r from-violet-500 to-purple-500 hover:from-violet-600 hover:to-purple-600 text-white text-sm font-medium transition-all shadow-md flex items-center gap-2"
            >
              <Target className="w-4 h-4" />
              Makroziele
            </button>
            <button
              onClick={() => { setRulesDraft(JSON.parse(JSON.stringify(rules))); setRulesErrors([]); setRulesWarnings([]); setShowRulesSettings(true); }}
              className="px-4 py-2 rounded-xl bg-gradient-to-r from-slate-600 to-slate-700 hover:from-slate-700 hover:to-slate-800 text-white text-sm font-medium transition-all shadow-md flex items-center gap-2"
            >
              <Settings className="w-4 h-4" />
              Regeln
            </button>
            <button
              onClick={manualNutritionSync}
              disabled={nutritionSyncStatus === 'syncing'}
              className="px-4 py-2 rounded-xl bg-gradient-to-r from-orange-500 to-amber-500 hover:from-orange-600 hover:to-amber-600 text-white text-sm font-medium transition-all shadow-md flex items-center gap-2 disabled:opacity-50"
              title="Ernährungsdaten zu Blood Analytics synchronisieren"
            >
              {nutritionSyncStatus === 'syncing' ? <Loader2 className="w-4 h-4 animate-spin" />
               : nutritionSyncStatus === 'ok' ? <Check className="w-4 h-4" />
               : nutritionSyncStatus === 'error' ? <CloudOff className="w-4 h-4" />
               : <Cloud className="w-4 h-4" />}
              {nutritionSyncStatus === 'syncing' ? 'Sync…'
               : nutritionSyncStatus === 'ok' ? 'Gesynct!'
               : nutritionSyncStatus === 'error' ? 'Sync-Fehler'
               : 'Blood Analytics Sync'}
            </button>
          </div>
          {lastNutritionSyncAt && !nutritionSyncStatus && (
            <p className="text-slate-400 text-xs mt-2">Letzter Sync: {lastNutritionSyncAt}</p>
          )}
        </div>

        {/* ── Tab bar ── */}
        <div className="glass rounded-2xl p-1.5 mb-5 shadow-md flex gap-1">
          {[
            { key: 'day',   icon: <Calendar  className="w-4 h-4" />, label: 'Tag'   },
            { key: 'week',    icon: <BarChart2    className="w-4 h-4" />, label: 'Woche' },
            { key: 'month',   icon: <TrendingUp   className="w-4 h-4" />, label: 'Monat' },
            { key: 'quarter', icon: <CalendarRange className="w-4 h-4" />, label: 'Quartal' },
            { key: 'coach', icon: <Brain      className="w-4 h-4" />, label: 'Coach' },
            { key: 'rad',   icon: <Bike       className="w-4 h-4" />, label: 'Rad'   },
            { key: 'schlaf', icon: <Moon      className="w-4 h-4" />, label: 'Schlaf' },
            { key: 'berater', icon: <Stethoscope className="w-4 h-4" />, label: 'Berater' },
          ].map(tab => (
            <button
              key={tab.key}
              onClick={() => setActiveTab(tab.key)}
              className={`flex-1 py-2.5 rounded-xl text-sm font-semibold flex items-center justify-center gap-2 transition-all ${
                activeTab === tab.key
                  ? 'bg-white shadow-md text-emerald-700'
                  : 'text-slate-500 hover:text-slate-700'
              }`}
            >
              {tab.icon}
              {tab.label}
            </button>
          ))}
        </div>

        {/* ════════════════════════════════════════════════════════════════════ */}
        {/* DAY VIEW                                                             */}
        {/* ════════════════════════════════════════════════════════════════════ */}
        {activeTab === 'day' && (
          <>
            {/* Date nav */}
            <div className="flex items-center justify-between mb-4">
              <button
                onClick={() => navigateDay(-1)}
                className="p-2.5 rounded-xl hover:bg-white/70 text-slate-600 transition-colors"
              >
                <ChevronLeft className="w-5 h-5" />
              </button>
              <div className="text-center">
                <h2 className="text-xl font-bold text-slate-800">{formatDisplayDate(selectedDate)}</h2>
                {!isToday && (
                  <button
                    onClick={() => setSelectedDate(todayKey)}
                    className="text-xs text-emerald-600 hover:underline mt-0.5"
                  >
                    → Zurück zu Heute
                  </button>
                )}
                {isToday && (
                  <p className="text-slate-400 text-xs mt-0.5">
                    {new Date().toLocaleDateString('de-DE', { day: 'numeric', month: 'long', year: 'numeric' })}
                  </p>
                )}
              </div>
              <button
                onClick={() => navigateDay(1)}
                disabled={isToday}
                className="p-2.5 rounded-xl hover:bg-white/70 text-slate-600 transition-colors disabled:opacity-30 disabled:cursor-not-allowed"
              >
                <ChevronRight className="w-5 h-5" />
              </button>
            </div>

            {/* ── Störfaktor-Marker für diesen Tag ──
                Markierte Tage fliegen aus den Ernährung×Schlaf-Korrelationen
                raus, damit ihre Wirkung nicht der Ernährung zugerechnet wird. */}
            <div className="flex items-center justify-center gap-2 mb-4">
              {MARKER_TYPES.map(t => {
                const active = dayMarkers.some(m => m.date === selectedDate && m.type === t.type);
                const busy = markerBusy === `${selectedDate}-${t.type}`;
                return (
                  <button
                    key={t.type}
                    onClick={() => toggleDayMarker(selectedDate, t.type)}
                    disabled={busy}
                    title={active ? 'Marker entfernen — Tag zählt wieder in den Auswertungen' : 'Tag markieren — wird aus den Ernährung×Schlaf-Auswertungen ausgeschlossen'}
                    className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-medium border transition-all disabled:opacity-50 ${
                      active ? t.chipActive : 'bg-white/60 border-slate-200 text-slate-400 hover:border-slate-300 hover:text-slate-600'
                    }`}
                  >
                    <span>{t.icon}</span>
                    {t.label}
                    {busy && <Loader2 className="w-3 h-3 animate-spin" />}
                  </button>
                );
              })}
            </div>

            {/* ── Preset buttons ── */}
            <div className="glass rounded-2xl p-4 mb-4 shadow-md">
              <div className="flex items-center justify-between mb-3">
                <h3 className="text-sm font-bold text-slate-600 uppercase tracking-wide">Tages-Typ</h3>
                <button
                  onClick={() => { setPresetDraft(JSON.parse(JSON.stringify(presets))); setEditingPresetKey('rest'); setShowPresetSettings(true); }}
                  className="p-1.5 rounded-lg hover:bg-slate-100 text-slate-400 hover:text-slate-600 transition-colors"
                  title="Presets anpassen"
                >
                  <Settings className="w-4 h-4" />
                </button>
              </div>
              <div className="flex gap-2">
                {Object.entries(presets).map(([key, p]) => {
                  const isActive = activePreset === key;
                  return (
                    <button
                      key={key}
                      onClick={() => applyPreset(key)}
                      className={`flex-1 py-3 px-2 rounded-xl flex flex-col items-center gap-0.5 transition-all ${
                        isActive
                          ? 'bg-gradient-to-br from-emerald-500 to-teal-500 text-white shadow-md scale-[1.02]'
                          : 'bg-slate-100 hover:bg-slate-200 text-slate-600 hover:scale-[1.01]'
                      }`}
                    >
                      <span className="text-xl">{p.emoji}</span>
                      <span className="text-xs font-bold leading-tight">{p.label}</span>
                      <span className={`text-xs mono font-medium ${isActive ? 'text-white/80' : 'text-slate-400'}`}>
                        {p.kcal} kcal
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Summary card */}
            {(() => {
              // Formel: Ruhetag immer kcalMinDaily (2200) kcal, Sporttag: Basis 1800 kcal + Strava-Kalorien
              const dayStrava = trainingDays.find(d => d.date === selectedDate);
              const restBase = rules.kcalRestBase;
              const effectiveGoal = isToday ? effectiveTodayGoal : dailyGoalFor(dayStrava, restBase);
              const isOver = totals.kcal > effectiveGoal;
              return (
            <div className="glass rounded-3xl p-6 mb-4 shadow-xl">
              <div className="flex items-center justify-between mb-5">
                <div>
                  <h2 className="text-xl font-bold text-slate-800">Übersicht</h2>
                  {isToday && (
                    <p className={`mt-1 flex items-center gap-1 text-xs font-semibold ${
                      todayTrainingBonus > 0 ? 'text-emerald-600' : 'text-slate-400'
                    }`}>
                      <Sparkles className="w-3 h-3" />
                      {todayTrainingBonus > 0
                        ? `Trainingstag · +${todayTrainingBonus} kcal einberechnet`
                        : (kiResult ? 'Ruhetag-Ziel aktiv' : 'Kalorienziel aus Einstellungen')}
                    </p>
                  )}
                </div>
                <div className="flex items-end gap-4">
                  {/* Remaining – most important, largest */}
                  <div className="text-right">
                    <p className={`text-5xl font-bold mono ${isOver ? 'bg-gradient-to-r from-red-500 to-rose-600 bg-clip-text text-transparent' : 'bg-gradient-to-r from-emerald-400 to-teal-500 bg-clip-text text-transparent'}`}>
                      {isOver ? `+${Math.round(totals.kcal - effectiveGoal)}` : Math.round(effectiveGoal - totals.kcal)}
                    </p>
                    <p className={`text-xs font-semibold uppercase tracking-wide ${isOver ? 'text-red-400' : 'text-emerald-500'}`}>
                      {isOver ? 'über ziel' : 'verbleibend'}
                    </p>
                  </div>
                  <div className="w-px h-14 bg-slate-200 self-center" />
                  {/* Consumed + Goal stacked on right */}
                  <div className="text-right">
                    <p className="text-2xl font-bold mono bg-gradient-to-r from-orange-500 to-rose-500 bg-clip-text text-transparent">
                      {Math.round(totals.kcal)}
                    </p>
                    <p className="text-slate-400 text-xs font-semibold uppercase tracking-wide">verbraucht</p>
                    <p className="text-slate-400 text-xs mt-2">Tagesziel <span className="font-bold text-slate-600">{effectiveGoal}</span> kcal</p>
                  </div>
                </div>
              </div>

              {/* Energieverfügbarkeit: (Aufnahme − Sport) ÷ Magermasse, eigener Kasten mit Ampel
                  <26 rot (Risiko), 26–30 gelb (knapp), ≥30 grün (Ziel erreicht) */}
              {(() => {
                const ffm = computeFfm(bodyMeasurements);
                if (ffm == null) return null;
                const EA_MID     = 26; // unterhalb: akutes RED-S-Risiko statt nur "knapp"
                const dayBurn    = dayStrava?.totalCalories || 0;
                const eaNow      = (totals.kcal - dayBurn) / ffm;
                const tier       = eaNow < EA_MID ? 'red' : eaNow < EA_LOW ? 'yellow' : 'green';
                const kcalToGoal = Math.max(0, Math.ceil(EA_LOW * ffm - (totals.kcal - dayBurn)));
                const fmt1 = (v) => v.toFixed(1).replace('.', ',');
                const styles = {
                  red:    { box: 'bg-red-50 border-red-300',       text: 'text-red-700',     num: 'text-red-900' },
                  yellow: { box: 'bg-amber-50 border-amber-300',   text: 'text-amber-700',   num: 'text-amber-900' },
                  green:  { box: 'bg-emerald-50 border-emerald-300', text: 'text-emerald-700', num: 'text-emerald-900' },
                }[tier];
                return (
                  <div className={`flex items-center justify-between gap-3 mb-3 px-4 py-3 rounded-xl border-2 ${styles.box}`}>
                    <div>
                      <p className={`text-[10px] font-semibold uppercase tracking-wide ${styles.text}`}>Energieverfügbarkeit</p>
                      <p className={`text-2xl font-bold mono ${styles.num}`}>{fmt1(eaNow)} <span className="text-sm font-medium">kcal/kg</span></p>
                      <p className={`text-[10px] ${styles.text} opacity-80`}>Magermasse {fmt1(ffm)} kg · &lt;{EA_MID} Risiko · {EA_MID}–{EA_LOW} knapp · ≥{EA_LOW} Ziel</p>
                    </div>
                    <div className="text-right whitespace-nowrap">
                      {tier === 'green'
                        ? <span className={`text-xs font-bold ${styles.text}`}>✓ Ziel erreicht</span>
                        : <span className={`text-xs font-bold ${styles.text}`}>noch {kcalToGoal} kcal</span>}
                    </div>
                  </div>
                );
              })()}

              {/* Auto-adjustment info strip */}
              {(() => {
                const dayBonus = isToday ? todayTrainingBonus : sportKcalCredit(dayStrava);
                const dayBurn  = dayStrava?.totalCalories || 0;
                if (dayBonus <= 0) return null;
                if (isFullRefuelDay(dayStrava)) {
                  return (
                    <div className="flex items-center gap-2 mb-3 px-3 py-2 bg-violet-50 border border-violet-200 rounded-xl text-xs text-violet-700">
                      <Activity className="w-3.5 h-3.5 flex-shrink-0" />
                      <span className="leading-tight">
                        Intervall-Volltag erkannt (VO2max/Schwelle) · kein Defizit, volles Auffüllen auf Erhaltungsniveau ({dayBurn} kcal verbrannt)
                      </span>
                    </div>
                  );
                }
                return (
                  <div className="flex items-center gap-2 mb-3 px-3 py-2 bg-emerald-50 border border-emerald-200 rounded-xl text-xs text-emerald-700">
                    <Activity className="w-3.5 h-3.5 flex-shrink-0" />
                    <span className="leading-tight">
                      Trainingstag erkannt · Ziel automatisch um +{dayBonus} kcal erhöht
                      {dayBurn > 0 && ` (${dayBurn} kcal verbrannt)`}
                    </span>
                  </div>
                );
              })()}

              {/* Erhaltungskalorien, geplantes & aktuelles Defizit */}
              {(() => {
                const dayBurn        = dayStrava?.totalCalories || 0;
                const erhaltung      = rules.maintenanceBase + dayBurn;
                const plannedDeficit = Math.round(erhaltung - effectiveGoal);
                const actualDeficit  = Math.round(erhaltung - Math.round(totals.kcal));
                const tone = (d) => d >= rules.referenceDeficit
                  ? 'text-emerald-700'
                  : d > 0
                    ? 'text-amber-700'
                    : 'text-rose-700';
                return (
                  <div className="mb-3">
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                      <div className="bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-center">
                        <p className="text-[10px] text-slate-400 uppercase tracking-wide">Erhaltung ohne Sport</p>
                        <p className="text-sm font-bold text-slate-700 mono">{rules.maintenanceBase}</p>
                        <p className="text-[10px] text-slate-400">{rules.bmrBase} + {rules.neatBase} NEAT</p>
                      </div>
                      <div className="bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-center">
                        <p className="text-[10px] text-slate-400 uppercase tracking-wide">Erhaltung mit Sport</p>
                        <p className="text-sm font-bold text-slate-700 mono">{erhaltung}</p>
                        <p className="text-[10px] text-slate-400">+{dayBurn} Sport</p>
                      </div>
                      <div className="bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-center">
                        <p className="text-[10px] text-slate-400 uppercase tracking-wide">Defizit im Tagesziel</p>
                        <p className={`text-sm font-bold mono ${tone(plannedDeficit)}`}>
                          {plannedDeficit >= 0 ? '−' : '+'}{Math.abs(plannedDeficit)}
                        </p>
                      </div>
                      <div className="bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-center">
                        <p className="text-[10px] text-slate-400 uppercase tracking-wide">Aktuelles Defizit</p>
                        <p className={`text-sm font-bold mono ${tone(actualDeficit)}`}>
                          {actualDeficit >= 0 ? '−' : '+'}{Math.abs(actualDeficit)}
                        </p>
                      </div>
                    </div>
                    <p className="text-[10px] text-slate-400 text-center mt-1.5">
                      Tagesziel {effectiveGoal} = Erhaltung mit Sport {erhaltung} {plannedDeficit >= 0 ? '−' : '+'} {Math.abs(plannedDeficit)} {plannedDeficit >= 0 ? 'Defizit' : 'Überschuss'}
                    </p>
                  </div>
                );
              })()}

              {/* Gewichts-Monitor */}
              {(() => {
                const wm = weightMonitor;
                const ea = energyAvailability;
                const redS = wm.redSRisk || ea.redSRisk;
                const style = ea.redSRisk ? 'bg-rose-50 border-rose-200 text-rose-800' : {
                  on_track:     'bg-emerald-50 border-emerald-200 text-emerald-800',
                  stalled:      'bg-amber-50 border-amber-200 text-amber-800',
                  gaining:      'bg-orange-50 border-orange-200 text-orange-800',
                  too_fast:     'bg-rose-50 border-rose-200 text-rose-800',
                  lean_loss:    'bg-rose-50 border-rose-200 text-rose-800',
                  insufficient: 'bg-slate-50 border-slate-200 text-slate-600',
                }[wm.status];
                const kg = (v) => `${v >= 0 ? '+' : '−'}${Math.abs(v).toFixed(2).replace('.', ',')}`;
                return (
                  <div className={`mb-3 px-3 py-2 rounded-xl border text-xs ${style}`}>
                    <p className="font-semibold flex items-center gap-1.5">
                      <Scale className="w-3.5 h-3.5 flex-shrink-0" />
                      Gewichts-Monitor (4 Wochen){redS ? ' · RED-S-Warnung' : ''}
                    </p>
                    <p className="mt-0.5 leading-snug">{wm.message}</p>
                    {wm.status !== 'insufficient' && (
                      <p className="mt-0.5 opacity-75">
                        Soll bei {rules.referenceDeficit} kcal Defizit ≈ {kg(wm.expectedKgWeek)} kg/Woche · Korridor bis −{(wm.avgWeight * MONITOR_MAX_LOSS_PCT / 100).toFixed(1).replace('.', ',')} kg/Woche
                        {wm.fatKgWeek != null && ` · Fett ${kg(wm.fatKgWeek)}, Magermasse ${kg(wm.leanKgWeek)} kg/Woche`}
                      </p>
                    )}
                    <div className="mt-2 pt-2 border-t border-current/20">
                      <p className="font-semibold">Energieverfügbarkeit (7 Tage)</p>
                      <p className="mt-0.5 leading-snug">{ea.message}</p>
                      {ea.days?.length > 0 && ea.status !== 'insufficient' && (
                        <div className="mt-1 flex flex-wrap gap-1">
                          {[...ea.days].reverse().map(d => (
                            <span
                              key={d.date}
                              className={`px-1.5 py-0.5 rounded mono text-[10px] ${d.ea < EA_LOW ? 'bg-rose-100 text-rose-700' : 'bg-white/70 text-slate-600'}`}
                              title={`${d.intake} kcal gegessen − ${d.sport} kcal Sport`}
                            >
                              {d.date.slice(8)}.{d.date.slice(5, 7)}. {Math.round(d.ea)}
                            </span>
                          ))}
                        </div>
                      )}
                      {ea.ffm && (
                        <p className="mt-0.5 opacity-75">(Aufnahme − Sport) ÷ Magermasse {ea.ffm.toFixed(1).replace('.', ',')} kg · Sportkalorien enthalten den Grundumsatz während des Trainings, der Wert ist eher vorsichtig</p>
                      )}
                    </div>
                  </div>
                );
              })()}

              {/* SIBO-Tagesindex + 30-Tage-Analyse */}
              {(() => {
                const si = siboDayIndex(currentMeals);
                const st = si ? siboStyle(si.index) : null;
                const bf = siboBackfill;
                const triggerNames = si ? [...new Set(si.triggers.map(t => t.name))].slice(0, 3) : [];
                return (
                  <div className={`mb-3 px-3 py-2 rounded-xl border text-xs ${st ? st.soft : 'bg-slate-50 border-slate-200 text-slate-600'}`}>
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2 min-w-0">
                        <span className={`px-2.5 py-1 rounded-lg text-base font-bold mono flex-shrink-0 ${st ? `${st.badge} text-white` : 'bg-slate-200 text-slate-500'}`}>
                          {si ? siboFmt(si.index) : '–'}
                        </span>
                        <div className="min-w-0">
                          <p className="font-semibold">SIBO-Tagesindex{si ? ` · ${st.label}` : ''}</p>
                          <p className="opacity-80 leading-snug">
                            {!si
                              ? 'Noch keine bewerteten Lebensmittel an diesem Tag.'
                              : triggerNames.length
                                ? `Auslöser: ${triggerNames.join(', ')}`
                                : `${si.count} Lebensmittel bewertet, keine Auslöser`}
                          </p>
                        </div>
                      </div>
                      <button
                        onClick={() => {
                          if (showSiboAnalysis) setShowSiboAnalysis(false);
                          else if (siboAnalysis || siboAnalysisStatus) setShowSiboAnalysis(true);
                          else startSiboAnalysis();
                        }}
                        className="flex-shrink-0 px-2.5 py-1.5 rounded-lg bg-white/70 border border-current/20 font-semibold flex items-center gap-1 hover:bg-white transition-colors"
                      >
                        {siboAnalysisStatus === 'running' ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Sparkles className="w-3.5 h-3.5" />}
                        30-Tage-Analyse
                        <ChevronDown className={`w-3.5 h-3.5 transition-transform ${showSiboAnalysis ? 'rotate-180' : ''}`} />
                      </button>
                    </div>
                    {bf?.status === 'running' && (
                      <p className="mt-1.5 opacity-80">Bewerte Lebensmittel der letzten 30 Tage … {bf.done}/{bf.total}</p>
                    )}
                    {bf?.status === 'error' && (
                      <p className="mt-1.5 opacity-80">{bf.failed} Lebensmittel konnten nicht bewertet werden – neuer Versuch beim nächsten Öffnen.</p>
                    )}

                    {showSiboAnalysis && (
                      <div className="mt-2 pt-2 border-t border-current/20 text-slate-700 space-y-2">
                        {siboAnalysisStatus === 'running' && (
                          <p className="flex items-center gap-1.5"><Loader2 className="w-3.5 h-3.5 animate-spin" /> Analysiere die letzten 30 Tage … (dauert bis zu einer Minute)</p>
                        )}
                        {siboAnalysisStatus === 'error' && (
                          <p className="text-rose-700">Analyse fehlgeschlagen: {siboAnalysisError}</p>
                        )}
                        {siboAnalysis && (
                          <>
                            <p className="leading-snug">{siboAnalysis.summary}</p>
                            {siboAnalysis.problemFoods?.length > 0 && (
                              <div className="space-y-1.5">
                                <p className="font-semibold text-slate-800">Problematischste Lebensmittel</p>
                                {siboAnalysis.problemFoods.map((f, i) => (
                                  <div key={i} className="bg-white rounded-lg border border-slate-200 p-2">
                                    <div className="flex items-center gap-1.5">
                                      <SiboBadge score={f.score} prefix="" />
                                      <span className="font-semibold text-slate-800">{f.name}</span>
                                      <span className="text-slate-400">· {f.occurrences}× in 30 Tagen</span>
                                    </div>
                                    <p className="mt-0.5 text-slate-600 leading-snug">{f.why}</p>
                                    {f.alternatives?.length > 0 && (
                                      <p className="mt-0.5 text-emerald-700 leading-snug">Besser: {f.alternatives.join(' · ')}</p>
                                    )}
                                  </div>
                                ))}
                              </div>
                            )}
                            {siboAnalysis.tips?.length > 0 && (
                              <div>
                                <p className="font-semibold text-slate-800">Tipps</p>
                                <ul className="list-disc pl-4 space-y-0.5">
                                  {siboAnalysis.tips.map((t, i) => <li key={i} className="leading-snug">{t}</li>)}
                                </ul>
                              </div>
                            )}
                            <div className="flex items-center justify-between gap-2 pt-1">
                              <span className="text-slate-400">
                                Stand {siboAnalysis.generatedAt ? new Date(siboAnalysis.generatedAt).toLocaleDateString('de-DE') : '–'} · Orientierung, keine ärztliche Beratung
                              </span>
                              <button
                                onClick={startSiboAnalysis}
                                disabled={siboAnalysisStatus === 'running'}
                                className="flex-shrink-0 px-2 py-1 rounded-lg bg-white border border-slate-200 font-semibold flex items-center gap-1 disabled:opacity-50"
                              >
                                <RefreshCw className="w-3 h-3" /> Neu analysieren
                              </button>
                            </div>
                          </>
                        )}
                        <button
                          onClick={() => setShowSiboAnalysis(false)}
                          className="w-full py-1.5 rounded-lg bg-white/70 border border-slate-200 font-semibold text-slate-600 flex items-center justify-center gap-1 hover:bg-white transition-colors"
                        >
                          <ChevronDown className="w-3.5 h-3.5 rotate-180" /> Einklappen
                        </button>
                      </div>
                    )}
                  </div>
                );
              })()}

              {/* Progress bar */}
              <div className="mb-5">
                <div className="h-3 bg-slate-200 rounded-full overflow-hidden">
                  <div
                    className={`h-full bg-gradient-to-r transition-all duration-500 ease-out rounded-full ${
                      isOver ? 'from-red-500 to-rose-500' : 'from-emerald-500 to-teal-500'
                    }`}
                    style={{ width: `${Math.min((totals.kcal / effectiveGoal) * 100, 100)}%` }}
                  />
                </div>
                <div className="flex justify-between mt-1.5">
                  <span className="text-xs text-slate-500">
                    {isOver
                      ? `${Math.round(totals.kcal - effectiveGoal)} kcal über Ziel`
                      : `${Math.round(effectiveGoal - totals.kcal)} kcal verbleibend`}
                  </span>
                  <span className="text-xs text-slate-500">
                    Ziel: {effectiveGoal} kcal
                    {isToday && todayTrainingBonus > 0 && (
                      <span className="text-emerald-600 ml-1">(+{todayTrainingBonus} Training)</span>
                    )}
                  </span>
                </div>
              </div>

              {/* Meal suggestion button — only today, only when not over goal */}
              {isToday && !isOver && (
                <button
                  onClick={() => {
                    const remKcal    = Math.max(0, effectiveGoal - totals.kcal);
                    const remProtein = Math.max(0, macroGoalGrams.protein - totals.protein);
                    const remCarbs   = Math.max(0, macroGoalGrams.carbs   - totals.carbs);
                    const remFat     = Math.max(0, macroGoalGrams.fat     - totals.fat);
                    const remFiber   = Math.max(0, macroGoalGrams.fiber   - totals.fiber);
                    suggestMeals(remKcal, { protein: remProtein, carbs: remCarbs, fat: remFat, fiber: remFiber });
                  }}
                  className="w-full mb-5 flex items-center justify-center gap-2 py-3 px-4 rounded-2xl bg-gradient-to-r from-violet-500 to-purple-600 text-white font-semibold text-sm shadow-md hover:shadow-lg hover:scale-[1.01] active:scale-[0.99] transition-all"
                >
                  <Sparkles className="w-4 h-4" />
                  Mahlzeit vorschlagen · noch {Math.round(Math.max(0, effectiveGoal - totals.kcal))} kcal verbleibend
                </button>
              )}

              {/* Macro cards with progress */}
              {(() => {
                // LDL-Ziel: gesättigte Fettsäuren sollen unter der festen Tagesgrenze bleiben.
                const satFatMaxG = rules.satFatGoal;
                const satFatOver = totals.fatSaturated > satFatMaxG;
                const fiberSolubleUnder = totals.fiberSoluble < rules.fiberSolubleGoal;
                const cards = [
                  { label: 'Protein',       value: totals.protein, goal: macroGoalGrams.protein, bar: 'bg-blue-500',   from: 'from-blue-50',   to: 'to-blue-100',   border: 'border-blue-200',   color: 'text-blue-600',   num: 'text-blue-900',   barBg: 'bg-blue-200'   },
                  { label: 'Kohlenhydrate', value: totals.carbs,   goal: macroGoalGrams.carbs,   bar: 'bg-amber-500',  from: 'from-amber-50',  to: 'to-amber-100',  border: 'border-amber-200',  color: 'text-amber-600',  num: 'text-amber-900',  barBg: 'bg-amber-200',  sub: `${Math.round(totals.carbsComplex)}g komplex · ${Math.round(totals.carbsSimple)}g einfach`,
                    // Cardio-Tag (Laufen/Rad): auffälliger Warnhinweis, solange das (gegenüber
                    // Ruhe-/Krafttagen erhöhte) Carb-Ziel noch nicht erreicht ist.
                    warnIfUnmet: todayHasCardio },
                  // Ungesättigte Fette: ersetzt die frühere generische "Fett"-Karte. Ziel = Fett-Ziel
                  // minus Gesättigt-Grenze, also der Fett-Anteil, der übrig bleibt, wenn man sowohl
                  // das Fett-Ziel erreicht als auch unter der Gesättigt-Grenze bleibt.
                  (() => {
                    const unsatGoal = Math.max(macroGoalGrams.fat - satFatMaxG, 1);
                    const unsatPctOfFat = totals.fat > 0 ? Math.round((totals.fatUnsaturated / totals.fat) * 100) : 0;
                    return {
                      label: 'Ungesättigte Fette', value: totals.fatUnsaturated, goal: unsatGoal,
                      bar: 'bg-purple-500', from: 'from-purple-50', to: 'to-purple-100', border: 'border-purple-200',
                      color: 'text-purple-600', num: 'text-purple-900', barBg: 'bg-purple-200',
                      sub: `${unsatPctOfFat}% des bisherigen Fetts`,
                    };
                  })(),
                  // Eigene Karte für gesättigte Fette gegen die feste Tagesgrenze (rules.satFatGoal) –
                  // isCeiling: true, da hier NICHT das Erreichen des Ziels gut ist, sondern das
                  // Unterschreiten (umgekehrte Logik ggü. Protein/Carbs/Ballaststoffe).
                  {
                    label: 'Gesättigte Fette', value: totals.fatSaturated, goal: satFatMaxG, isCeiling: true,
                    bar: 'bg-rose-500', from: satFatOver ? 'from-rose-50' : 'from-teal-50', to: satFatOver ? 'to-rose-100' : 'to-teal-100',
                    border: satFatOver ? 'border-rose-300' : 'border-teal-200',
                    color: satFatOver ? 'text-rose-600' : 'text-teal-600', num: satFatOver ? 'text-rose-900' : 'text-teal-900',
                    barBg: satFatOver ? 'bg-rose-200' : 'bg-teal-200',
                    sub: 'für niedriges LDL',
                  },
                  { label: 'Ballaststoffe', value: totals.fiber,   goal: macroGoalGrams.fiber,   bar: 'bg-green-500',  from: 'from-green-50',  to: 'to-green-100',  border: 'border-green-200',  color: fiberSolubleUnder ? 'text-amber-600' : 'text-green-600',   num: 'text-green-900',  barBg: 'bg-green-200',
                    sub: `${Math.round(totals.fiberSoluble)}g löslich (Ziel ≥${rules.fiberSolubleGoal}g) · ${Math.round(totals.fiberInsoluble)}g unlöslich` },
                ];
                return (
                  <div className="grid grid-cols-2 md:grid-cols-5 gap-3">
                    {cards.map(s => {
                      const pct = Math.min((s.value / s.goal) * 100, 100);
                      // Bei isCeiling-Karten (z.B. gesättigte Fette) ist UNTERSCHREITEN gut, nicht
                      // Erreichen/Überschreiten wie bei den übrigen Makros – Logik daher umgekehrt.
                      const reached = s.isCeiling ? s.value <= s.goal : s.value >= s.goal;
                      const remaining = Math.round(s.goal - s.value);
                      // Cardio-Tag mit noch nicht erreichtem (erhöhtem) Carb-Ziel: eigenes,
                      // auffälliges Rot statt der normalen Amber-Darstellung.
                      const alert = s.warnIfUnmet && !reached;
                      return (
                        <div key={s.label} className={`stat-card bg-gradient-to-br ${alert ? 'from-red-50 to-red-100' : `${s.from} ${s.to}`} rounded-xl p-4 border ${alert ? 'border-red-400 ring-2 ring-red-300' : s.border}`}>
                          <div className="flex items-center justify-between mb-1">
                            <p className={`${alert ? 'text-red-700' : s.color} text-xs font-semibold uppercase tracking-wide flex items-center gap-1`}>
                              {alert && <span>⚠️</span>}{s.label}
                            </p>
                            {reached
                              ? <span className="text-xs text-green-600 font-bold">✓</span>
                              : s.isCeiling
                                ? <span className="text-xs text-rose-600 font-bold">+{Math.abs(remaining)}g über</span>
                                : <span className={`text-xs ${alert ? 'text-red-600 font-bold' : `${s.color} opacity-70`}`}>-{remaining}g</span>
                            }
                          </div>
                          <p className={`text-2xl font-bold ${alert ? 'text-red-900' : s.num} mono`}>{Math.round(s.value)}g</p>
                          <p className={`text-xs ${alert ? 'text-red-600' : `${s.color} opacity-60`} mb-2`}>{s.isCeiling ? 'Grenze' : 'Ziel'}: {s.goal}g{s.sub ? ` · ${s.sub}` : ''}{alert ? ' · Cardio-Tag!' : ''}</p>
                          <div className={`h-1.5 ${alert ? 'bg-red-200' : s.barBg} rounded-full overflow-hidden`}>
                            <div
                              className={`h-full rounded-full transition-all duration-500 ${reached ? 'bg-green-500' : alert ? 'bg-red-500' : s.bar}`}
                              style={{ width: `${pct}%` }}
                            />
                          </div>
                        </div>
                      );
                    })}
                  </div>
                );
              })()}

              {/* Makros ab 18 Uhr — für die Ernährung×Schlaf-Auswertung: zeigt, wie viel und
                  welche Makros abends gegessen wurden, unabhängig vom Tagesgesamtwert oben. */}
              {(() => {
                const eveningMeals = currentMeals.filter(m => !m.isAutoCorrection && m.time >= '18:00');
                const eveningTotals = eveningMeals.reduce((acc, m) => ({
                  kcal:    acc.kcal    + (m.kcal    || 0),
                  protein: acc.protein + (m.protein || 0),
                  carbsComplex: acc.carbsComplex + (m.carbsComplex || 0),
                  carbsSimple:  acc.carbsSimple  + (m.carbsSimple  || 0),
                  fat:     acc.fat     + (m.fat     || 0),
                  fiber:   acc.fiber   + (m.fiber   || 0),
                }), { kcal: 0, protein: 0, carbsComplex: 0, carbsSimple: 0, fat: 0, fiber: 0 });
                const eveningCarbsTotal = eveningTotals.carbsComplex + eveningTotals.carbsSimple;
                return (
                  <div className="mt-4 pt-4 border-t border-slate-100">
                    <div className="flex items-center gap-1.5 mb-2">
                      <Moon className="w-3.5 h-3.5 text-indigo-500" />
                      <h3 className="text-xs font-bold text-slate-600 uppercase tracking-wide">Makros ab 18 Uhr</h3>
                      <span className="text-[10px] text-slate-400">({eveningMeals.length} {eveningMeals.length === 1 ? 'Mahlzeit' : 'Mahlzeiten'})</span>
                    </div>
                    <div className="grid grid-cols-3 sm:grid-cols-4 gap-2">
                      {[
                        { label: 'Kcal',  value: Math.round(eveningTotals.kcal), unit: '' },
                        { label: 'P',     value: Math.round(eveningTotals.protein), unit: 'g' },
                        { label: 'K komplex', value: Math.round(eveningTotals.carbsComplex), unit: 'g' },
                        { label: 'K einfach', value: Math.round(eveningTotals.carbsSimple), unit: 'g' },
                        { label: 'K gesamt', value: Math.round(eveningCarbsTotal), unit: 'g' },
                        { label: 'F',     value: Math.round(eveningTotals.fat), unit: 'g' },
                        { label: 'Ballast', value: Math.round(eveningTotals.fiber), unit: 'g' },
                      ].map(s => (
                        <div key={s.label} className="bg-indigo-50 border border-indigo-100 rounded-lg px-2 py-1.5 text-center">
                          <p className="text-[10px] text-indigo-400 uppercase tracking-wide">{s.label}</p>
                          <p className="text-sm font-bold text-indigo-700 mono">{s.value}{s.unit}</p>
                        </div>
                      ))}
                    </div>
                  </div>
                );
              })()}

              {/* Koffein: gesamt sowie vor/nach 13 Uhr — spät konsumiertes Koffein kann den
                  Schlaf stärker beeinträchtigen, daher separat ausgewiesen. Zusätzlich
                  mg/kg Körpergewicht (aktuellstes Körpergewicht aus Blood Analytics), da
                  Einordnung/Richtwerte für Koffein üblicherweise pro kg angegeben werden. */}
              {totals.caffeine > 0 && (() => {
                const latestWeight = bodyMeasurements.length > 0 ? bodyMeasurements[bodyMeasurements.length - 1]?.weight : null;
                const mgPerKg = latestWeight > 0 ? Math.round((totals.caffeine / latestWeight) * 10) / 10 : null;
                return (
                  <div className="mt-4 pt-4 border-t border-slate-100">
                    <div className="flex items-center gap-1.5 mb-2">
                      <span className="text-sm">☕</span>
                      <h3 className="text-xs font-bold text-slate-600 uppercase tracking-wide">Koffein</h3>
                    </div>
                    <div className="grid grid-cols-3 gap-2">
                      {[
                        { label: 'Gesamt',   value: Math.round(totals.caffeine) },
                        { label: 'Vor 13 Uhr', value: Math.round(totals.caffeineBefore13) },
                        { label: 'Nach 13 Uhr', value: Math.round(totals.caffeineAfter13) },
                      ].map(s => (
                        <div key={s.label} className="bg-stone-50 border border-stone-200 rounded-lg px-2 py-1.5 text-center">
                          <p className="text-[10px] text-stone-400 uppercase tracking-wide">{s.label}</p>
                          <p className="text-sm font-bold text-stone-700 mono">{s.value}mg</p>
                        </div>
                      ))}
                    </div>
                    <p className="text-[11px] text-stone-400 mt-1.5 text-center">
                      {mgPerKg != null
                        ? `${mgPerKg} mg/kg Körpergewicht (${latestWeight}kg)`
                        : 'mg/kg Körpergewicht: kein Körpergewicht hinterlegt'}
                    </p>
                  </div>
                );
              })()}

              {/* Obst & Gemüse: getrennt und in Summe, Ampel ab 750g gesamt (grün). */}
              {(totals.fruit > 0 || totals.vegetable > 0) && (() => {
                const sum = Math.round(totals.fruit + totals.vegetable);
                const reached = sum >= 750;
                return (
                  <div className="mt-4 pt-4 border-t border-slate-100">
                    <div className={`flex items-center justify-between rounded-xl px-4 py-3 border bg-gradient-to-br ${
                      reached ? 'from-emerald-50 to-teal-50 border-emerald-200' : 'from-slate-50 to-stone-50 border-slate-200'
                    }`}>
                      <div className="flex items-center gap-3">
                        <span className="text-lg">🥦</span>
                        <div>
                          <p className="text-xs font-bold text-slate-600 uppercase tracking-wide">Obst &amp; Gemüse heute</p>
                          <p className={`text-xs font-medium ${reached ? 'text-emerald-700' : 'text-slate-400'}`}>
                            {reached ? '✓ 750g-Ziel erreicht' : `noch ${750 - sum}g bis 750g`}
                          </p>
                        </div>
                      </div>
                      <p className={`text-2xl font-bold mono ${reached ? 'text-emerald-700' : 'text-slate-700'}`}>{sum}g</p>
                    </div>
                    <div className="grid grid-cols-2 gap-2 mt-2">
                      <div className="bg-orange-50 border border-orange-100 rounded-lg px-2 py-1.5 text-center">
                        <p className="text-[10px] text-orange-400 uppercase tracking-wide">Obst</p>
                        <p className="text-sm font-bold text-orange-700 mono">{Math.round(totals.fruit)}g</p>
                      </div>
                      <div className="bg-green-50 border border-green-100 rounded-lg px-2 py-1.5 text-center">
                        <p className="text-[10px] text-green-500 uppercase tracking-wide">Gemüse</p>
                        <p className="text-sm font-bold text-green-700 mono">{Math.round(totals.vegetable)}g</p>
                      </div>
                    </div>
                  </div>
                );
              })()}

              {/* Gesättigte Fettsäuren: prominente Tages-Ampel gegen die feste Tagesgrenze
                  (rules.satFatGoal, aktuell 17g) — bewusst absolut in Gramm statt prozentual
                  wie früher, damit auf einen Blick klar ist, ob der Tag kritisch ist. Darunter
                  Beitrag pro Mahlzeit, damit erkennbar ist, welche Mahlzeit den Wert treibt. */}
              {totals.fatSaturated > 0 && (() => {
                const satFat = Math.round(totals.fatSaturated * 10) / 10;
                const goal = rules.satFatGoal;
                const tone = satFat > goal
                  ? { bg: 'from-rose-50 to-red-50', border: 'border-rose-300', dot: 'bg-rose-500', text: 'text-rose-700', label: `Über dem Ziel von ${goal}g` }
                  : satFat >= goal * 0.85
                    ? { bg: 'from-amber-50 to-yellow-50', border: 'border-amber-300', dot: 'bg-amber-500', text: 'text-amber-700', label: `Nah am Ziel von ${goal}g` }
                    : { bg: 'from-emerald-50 to-teal-50', border: 'border-emerald-200', dot: 'bg-emerald-500', text: 'text-emerald-700', label: `Im Ziel (< ${goal}g)` };
                const contributors = currentMeals
                  .filter(m => !m.isAutoCorrection && !m.isExcluded && (m.fatSaturated || 0) > 0)
                  .slice()
                  .sort((a, b) => (b.fatSaturated || 0) - (a.fatSaturated || 0));
                return (
                  <div className="mt-4 pt-4 border-t border-slate-100">
                    <div className={`flex items-center justify-between rounded-xl px-4 py-3 border bg-gradient-to-br ${tone.bg} ${tone.border}`}>
                      <div className="flex items-center gap-3">
                        <span className={`w-3 h-3 rounded-full flex-shrink-0 ${tone.dot} ${satFat > goal ? 'animate-pulse' : ''}`} />
                        <div>
                          <p className="text-xs font-bold text-slate-600 uppercase tracking-wide">Gesättigte Fettsäuren heute</p>
                          <p className={`text-xs font-medium ${tone.text}`}>{tone.label}</p>
                        </div>
                      </div>
                      <p className={`text-2xl font-bold mono ${tone.text}`}>{satFat}g</p>
                    </div>
                    {contributors.length > 0 && (
                      <div className="mt-2 bg-white/60 border border-slate-100 rounded-xl p-3">
                        <p className="text-[11px] font-semibold text-slate-500 uppercase tracking-wide mb-2">Beitrag pro Mahlzeit</p>
                        <div className="space-y-1.5">
                          {contributors.map((m, i) => (
                            <div key={m.id ?? i} className="flex items-center justify-between text-xs gap-2">
                              <span className="text-slate-600 truncate">{m.time ? `${m.time} · ` : ''}{m.name}</span>
                              <span className="font-semibold text-slate-700 mono flex-shrink-0">{Math.round((m.fatSaturated || 0) * 10) / 10}g</span>
                            </div>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>
                );
              })()}

              {/* Ballaststoffe: Gesamt- und lösliche Ballaststoffe gegen Ziel (40g, davon
                  ≥10g löslich), plus Beitrag pro Mahlzeit. */}
              {totals.fiber > 0 && (() => {
                const fiberTotal = Math.round(totals.fiber * 10) / 10;
                const fiberSoluble = Math.round(totals.fiberSoluble * 10) / 10;
                const totalGoal = rules.fiberGoal;
                const solubleGoal = rules.fiberSolubleGoal;
                const totalMet = fiberTotal >= totalGoal;
                const solubleMet = fiberSoluble >= solubleGoal;
                const tone = (totalMet && solubleMet)
                  ? { bg: 'from-emerald-50 to-teal-50', border: 'border-emerald-200', dot: 'bg-emerald-500', text: 'text-emerald-700' }
                  : (totalMet || solubleMet)
                    ? { bg: 'from-amber-50 to-yellow-50', border: 'border-amber-300', dot: 'bg-amber-500', text: 'text-amber-700' }
                    : { bg: 'from-slate-50 to-stone-50', border: 'border-slate-200', dot: 'bg-slate-400', text: 'text-slate-500' };
                const contributors = currentMeals
                  .filter(m => !m.isAutoCorrection && !m.isExcluded && (m.fiber || 0) > 0)
                  .slice()
                  .sort((a, b) => (b.fiber || 0) - (a.fiber || 0));
                return (
                  <div className="mt-4 pt-4 border-t border-slate-100">
                    <div className={`flex items-center justify-between rounded-xl px-4 py-3 border bg-gradient-to-br ${tone.bg} ${tone.border}`}>
                      <div className="flex items-center gap-3">
                        <span className={`w-3 h-3 rounded-full flex-shrink-0 ${tone.dot}`} />
                        <div>
                          <p className="text-xs font-bold text-slate-600 uppercase tracking-wide">Ballaststoffe heute</p>
                          <p className={`text-xs font-medium ${tone.text}`}>
                            {totalMet ? '✓' : `noch ${Math.round((totalGoal - fiberTotal) * 10) / 10}g`} bis {totalGoal}g gesamt
                            {' · '}
                            {solubleMet ? '✓' : `noch ${Math.round((solubleGoal - fiberSoluble) * 10) / 10}g`} bis {solubleGoal}g löslich
                          </p>
                        </div>
                      </div>
                      <div className="text-right">
                        <p className={`text-2xl font-bold mono ${tone.text}`}>{fiberTotal}g</p>
                        <p className="text-[10px] text-slate-400">{fiberSoluble}g löslich · {Math.round((totals.fiberInsoluble || 0) * 10) / 10}g unlöslich</p>
                      </div>
                    </div>
                    {contributors.length > 0 && (
                      <div className="mt-2 bg-white/60 border border-slate-100 rounded-xl p-3">
                        <p className="text-[11px] font-semibold text-slate-500 uppercase tracking-wide mb-2">Beitrag pro Mahlzeit</p>
                        <div className="space-y-1.5">
                          {contributors.map((m, i) => (
                            <div key={m.id ?? i} className="flex items-center justify-between text-xs gap-2">
                              <span className="text-slate-600 truncate">{m.time ? `${m.time} · ` : ''}{m.name}</span>
                              <span className="font-semibold text-slate-700 mono flex-shrink-0">
                                {Math.round((m.fiber || 0) * 10) / 10}g
                                <span className="text-slate-400 font-normal"> ({Math.round((m.fiberSoluble || 0) * 10) / 10}/{Math.round((m.fiberInsoluble || 0) * 10) / 10})</span>
                              </span>
                            </div>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>
                );
              })()}
            </div>
            );
            })()}

            {/* ── Netto-Kalorien & Defizit ── */}
            {(() => {
              const dayStrava   = trainingDays.find(d => d.date === selectedDate);
              const sportKcal   = dayStrava?.totalCalories || 0;
              const netKcal     = Math.round(totals.kcal - sportKcal);
              const erhaltung   = rules.maintenanceBase + sportKcal;
              const restBase_   = rules.kcalRestBase;
              const goal_       = isToday ? effectiveTodayGoal : dailyGoalFor(dayStrava, restBase_);
              const plannedDeficit = Math.round(erhaltung - goal_);
              const deficit     = Math.round(erhaltung - Math.round(totals.kcal));
              const REFERENCE_DEFICIT = rules.referenceDeficit;
              const deficitTone = deficit === null
                ? { bg: 'bg-slate-50 border-slate-200', text: 'text-slate-600', num: 'text-slate-700' }
                : deficit >= REFERENCE_DEFICIT
                  ? { bg: 'bg-emerald-50 border-emerald-200', text: 'text-emerald-600', num: 'text-emerald-700' }
                  : deficit > 0
                    ? { bg: 'bg-amber-50 border-amber-200', text: 'text-amber-600', num: 'text-amber-700' }
                    : { bg: 'bg-rose-50 border-rose-200', text: 'text-rose-600', num: 'text-rose-700' };
              return (
                <div className="glass rounded-3xl p-5 mb-4 shadow-xl">
                  <h3 className="text-base font-bold text-slate-700 mb-4 flex items-center gap-2">
                    <Flame className="w-4 h-4 text-rose-500" /> Netto-Kalorien & Defizit
                  </h3>
                  <div className="grid grid-cols-2 gap-3 mb-3">
                    <div className="bg-slate-50 border border-slate-200 rounded-xl p-4 text-center">
                      <p className="text-xs text-slate-500 mb-1">Erhaltungskalorien</p>
                      <p className="text-2xl font-bold text-slate-700 mono">{erhaltung}</p>
                      <p className="text-xs text-slate-400 mt-1">{rules.maintenanceBase} + {sportKcal} Sport</p>
                    </div>
                    <div className="bg-slate-50 border border-slate-200 rounded-xl p-4 text-center">
                      <p className="text-xs text-slate-500 mb-1">Netto-Kalorien</p>
                      <p className="text-2xl font-bold text-slate-700 mono">{netKcal}</p>
                      <p className="text-xs text-slate-400 mt-1">{Math.round(totals.kcal)} Essen − {sportKcal} Sport</p>
                    </div>
                  </div>
                  <div className="grid grid-cols-2 gap-3">
                    <div className="bg-indigo-50 border border-indigo-200 rounded-xl p-4 text-center">
                      <p className="text-xs text-indigo-600 mb-1">Geplantes Defizit</p>
                      <p className="text-2xl font-bold mono text-indigo-800">
                        {plannedDeficit >= 0 ? '−' : '+'}{Math.abs(plannedDeficit)}
                      </p>
                      <p className="text-xs text-indigo-400 mt-1">Erhaltung {erhaltung} − Tagesziel {goal_}</p>
                    </div>
                    <div className={`border rounded-xl p-4 text-center ${deficitTone.bg}`}>
                      <p className={`text-xs mb-1 ${deficitTone.text}`}>{deficit === null ? 'Defizit' : deficit >= 0 ? 'Defizit' : 'Überschuss'} (aktuell)</p>
                      <p className={`text-2xl font-bold mono ${deficitTone.num}`}>
                        {deficit === null ? '–' : `${deficit >= 0 ? '−' : '+'}${Math.abs(deficit)}`}
                      </p>
                      <p className="text-xs text-slate-400 mt-1">
                        Erhaltung {erhaltung} − Essen {Math.round(totals.kcal)} · Ziel ~{REFERENCE_DEFICIT} kcal
                      </p>
                    </div>
                  </div>
                </div>
              );
            })()}

            {/* ── Mikronährstoffe ── */}
            <div className="glass rounded-3xl p-5 mb-4 shadow-xl">
              <button
                onClick={() => setShowMicronutrients(v => !v)}
                className="w-full flex items-center justify-between"
              >
                <div className="flex items-center gap-2">
                  <span className="text-lg">🔬</span>
                  <h3 className="text-lg font-bold text-slate-800">Mikronährstoffe</h3>
                  {hasMicroData && (
                    <span className="text-xs bg-teal-100 text-teal-700 font-semibold px-2 py-0.5 rounded-full">
                      {MICRO_TARGETS.filter(t => totals[t.key] >= t.goal).length}/{MICRO_TARGETS.length} erreicht
                    </span>
                  )}
                  {!hasMicroData && currentMeals.length > 0 && (
                    <span className="text-xs bg-slate-100 text-slate-500 font-medium px-2 py-0.5 rounded-full">
                      Nur für neue Mahlzeiten
                    </span>
                  )}
                </div>
                <span className="text-slate-400 text-sm">{showMicronutrients ? '▲' : '▼'}</span>
              </button>

              {showMicronutrients && (
                <div className="mt-4">
                  {!hasMicroData && currentMeals.length > 0 && (
                    <p className="text-sm text-slate-500 mb-4 text-center">
                      Mikronährstoffe werden bei neu hinzugefügten Mahlzeiten automatisch erfasst.
                    </p>
                  )}
                  {currentMeals.length === 0 && (
                    <p className="text-sm text-slate-500 text-center">Noch keine Mahlzeiten heute.</p>
                  )}
                  <div className="grid grid-cols-1 gap-2">
                    {MICRO_TARGETS.map(t => {
                      const val  = totals[t.key] || 0;
                      const pct  = Math.min((val / t.goal) * 100, 100);
                      const done = val >= t.goal;
                      const statusColor = done
                        ? 'text-emerald-600' : pct >= 50
                        ? 'text-amber-600'   : 'text-red-500';
                      const barColor = done
                        ? 'bg-emerald-500' : pct >= 50
                        ? 'bg-amber-500'   : 'bg-red-400';
                      const precision = t.unit === 'µg' ? 1 : (t.goal < 20 ? 1 : 0);
                      return (
                        <div key={t.key} className="flex items-center gap-3">
                          <span className="text-base w-6 text-center flex-shrink-0">{t.emoji}</span>
                          <div className="w-24 flex-shrink-0">
                            <p className="text-xs font-semibold text-slate-700 truncate">{t.label}</p>
                          </div>
                          <div className="flex-1 relative">
                            <div className="h-2 bg-slate-100 rounded-full overflow-hidden">
                              <div
                                className={`h-full rounded-full transition-all duration-500 ${barColor}`}
                                style={{ width: `${pct}%` }}
                              />
                            </div>
                          </div>
                          <div className="w-28 text-right flex-shrink-0">
                            <span className={`text-xs font-bold mono ${statusColor}`}>
                              {val.toFixed(precision)}{t.unit}
                            </span>
                            <span className="text-xs text-slate-400"> / {t.goal}{t.unit}</span>
                          </div>
                          {done && <span className="text-emerald-500 text-xs flex-shrink-0">✓</span>}
                          {!done && <span className="text-xs text-slate-400 flex-shrink-0 w-4"></span>}
                        </div>
                      );
                    })}
                  </div>
                  <p className="text-xs text-slate-400 mt-3 text-center">
                    Referenzwerte: DGE (Deutsche Gesellschaft für Ernährung)
                  </p>
                </div>
              )}
            </div>

            {/* ── Water tracker ── */}
            <div className="glass rounded-3xl p-5 mb-4 shadow-xl">
              <div className="flex items-center justify-between mb-4">
                <div className="flex items-center gap-2">
                  <Droplets className="w-5 h-5 text-blue-500" />
                  <h3 className="text-lg font-bold text-slate-800">Wasserzähler</h3>
                </div>
                <div className="flex items-center gap-2">
                  <span className="text-2xl font-bold mono text-blue-700">{currentWater.toFixed(1)} L</span>
                  <button
                    onClick={resetWater}
                    className="p-1.5 rounded-lg hover:bg-red-50 text-slate-400 hover:text-red-500 transition-colors"
                    title="Zurücksetzen"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
              </div>

              {/* Progress bar with markers */}
              <div className="relative mb-2">
                <div className="h-5 bg-slate-200 rounded-full overflow-hidden">
                  <div
                    className={`h-full bg-gradient-to-r ${waterBarColor} transition-all duration-500 rounded-full`}
                    style={{ width: `${waterPct}%` }}
                  />
                </div>
                {/* 2L marker at 66.67% */}
                <div
                  className="absolute top-0 h-5 w-0.5 bg-slate-400 opacity-60"
                  style={{ left: '66.67%' }}
                />
              </div>

              {/* Scale labels */}
              <div className="flex justify-between text-xs text-slate-400 mb-3">
                <span>0</span>
                <span style={{ marginLeft: '60%' }} className="text-orange-500 font-semibold">2L Min.</span>
                <span className="text-green-500 font-semibold">3L Ideal</span>
              </div>

              <p className={`text-sm font-medium mb-4 ${waterStatusColor}`}>{waterStatusText}</p>

              {/* Quick-add buttons */}
              <div className="flex gap-2">
                {[0.25, 0.5, 1.0].map(amount => (
                  <button
                    key={amount}
                    onClick={() => addWater(amount)}
                    className="flex-1 py-2.5 rounded-xl bg-gradient-to-r from-blue-500 to-cyan-500 hover:from-blue-600 hover:to-cyan-600 text-white text-sm font-semibold transition-all shadow-sm hover:shadow-md"
                  >
                    +{amount < 1 ? `${amount * 1000}ml` : `${amount}L`}
                  </button>
                ))}
                <button
                  onClick={() => addWater(-0.25)}
                  className="px-4 py-2.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-600 text-sm font-semibold transition-colors"
                >
                  −250ml
                </button>
              </div>
            </div>

            {/* ── Body snapshot ── */}
            {bodyMeasurements.length > 0 && (() => {
              const latest = bodyMeasurements[bodyMeasurements.length - 1];
              // Nicht jede Messung enthält jeden Wert (z.B. Schnellwiegung ohne Körperanalyse,
              // oder ein Gerät liefert manche Felder nur unregelmäßig). Pro Kennzahl daher die
              // jeweils letzten beiden Messungen suchen, die DIESEN Wert tatsächlich enthalten,
              // statt pauschal von der insgesamt letzten Messung auszugehen – sonst verschwindet
              // eine Kachel komplett, nur weil die neueste Messung dieses eine Feld nicht hatte.
              const lastWithKey = (key, count) => {
                const found = [];
                for (let i = bodyMeasurements.length - 1; i >= 0 && found.length < count; i--) {
                  if (bodyMeasurements[i][key] != null) found.push(bodyMeasurements[i]);
                }
                return found;
              };

              const trend = (cur, prv, key, lowerIsBetter = false) => {
                if (!prv) return null;
                const diff = cur[key] - prv[key];
                if (Math.abs(diff) < 0.05) return { arrow: '→', color: 'text-slate-400' };
                const good = lowerIsBetter ? diff < 0 : diff > 0;
                return { arrow: diff > 0 ? '↑' : '↓', color: good ? 'text-emerald-500' : 'text-rose-500' };
              };

              const goalDelta = (val, key, unit = '', lowerIsBetter = false) => {
                const goal = bodyGoals[key];
                if (val == null || goal == null) return null;
                const diff = val - goal;
                if (Math.abs(diff) < 0.05) return { label: '✓', color: 'text-emerald-600' };
                const good = lowerIsBetter ? diff < 0 : diff > 0;
                return {
                  label: `${diff > 0 ? '+' : ''}${diff.toFixed(1)}${unit}`,
                  color: good ? 'text-emerald-600' : 'text-rose-500',
                };
              };

              // Muskeln: Muskelmasse (kg) statt Muskel-%, da das Gerät/die Waage des Nutzers
              // musclePct nicht liefert (immer null), muscleMassKg aber schon.
              const items = [
                { key: 'weight',        label: 'Gewicht',  unit: 'kg', lower: false },
                { key: 'fatPct',        label: 'Fett',     unit: '%',  lower: true  },
                { key: 'muscleMassKg',  label: 'Muskeln',  unit: 'kg', lower: false },
                { key: 'visceralFat',   label: 'VF',       unit: '',   lower: true  },
              ].map(def => {
                const [cur, prv] = lastWithKey(def.key, 2);
                return cur ? { ...def, cur, prv } : null;
              }).filter(Boolean);

              if (items.length === 0) return null;

              return (
                <div className="glass rounded-2xl px-4 py-3 mb-4 shadow-md">
                  <div className="flex items-center justify-between mb-2">
                    <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-500 uppercase tracking-wide">
                      <Scale className="w-3.5 h-3.5" />
                      Körper · {new Date(latest.date + 'T12:00:00').toLocaleDateString('de-DE', { day: 'numeric', month: 'short' })}
                    </div>
                    <button
                      onClick={() => setActiveTab('coach')}
                      className="text-xs text-violet-500 hover:text-violet-700 font-semibold transition-colors"
                    >
                      Details →
                    </button>
                  </div>
                  <div className="grid grid-cols-4 gap-2">
                    {items.map(({ key, label, unit, lower, cur, prv }) => {
                      const val = cur[key];
                      const t = trend(cur, prv, key, lower);
                      const d = goalDelta(val, key, unit, lower);
                      return (
                        <div key={key} className="text-center">
                          <p className="text-xs text-slate-400 font-medium mb-0.5">{label}</p>
                          <div className="flex items-center justify-center gap-0.5">
                            <span className="text-base font-bold text-slate-800 mono">{val}</span>
                            <span className="text-xs text-slate-400">{unit}</span>
                            {t && <span className={`text-xs font-bold ${t.color}`}>{t.arrow}</span>}
                          </div>
                          {d && <p className={`text-xs font-semibold ${d.color} mt-0.5`}>{d.label}</p>}
                        </div>
                      );
                    })}
                  </div>
                </div>
              );
            })()}

            {/* ── Meals list ── */}
            <div className="glass rounded-3xl p-6 mb-4 shadow-xl min-h-[180px] max-h-[500px] overflow-y-auto">
              <div className="flex items-center justify-between mb-4">
                <h3 className="text-xl font-bold text-slate-800">
                  Mahlzeiten{currentMeals.length > 0 && !isDayExcluded(currentMeals) && (
                    <span className="text-slate-400 text-base font-normal ml-2">({currentMeals.length})</span>
                  )}
                </h3>
                {!isToday && (
                  <button
                    onClick={toggleExcludeDay}
                    className={`text-xs font-medium px-2.5 py-1.5 rounded-lg transition-colors ${
                      isDayExcluded(currentMeals)
                        ? 'bg-amber-100 text-amber-700 hover:bg-amber-200'
                        : 'text-slate-400 hover:bg-slate-100 hover:text-slate-600'
                    }`}
                    title="Tag bewusst nicht erfasst (z.B. Urlaub) – aus Ø-Statistiken ausschließen, statt mit dem Tagesziel zu schätzen"
                  >
                    {isDayExcluded(currentMeals) ? '↩ Markierung aufheben' : 'Als nicht erfasst markieren'}
                  </button>
                )}
              </div>

              {isDayExcluded(currentMeals) ? (
                <div className="text-center py-10">
                  <div className="w-16 h-16 rounded-full bg-amber-100 mx-auto mb-3 flex items-center justify-center">
                    <X className="w-8 h-8 text-amber-500" />
                  </div>
                  <p className="text-slate-500">Als nicht erfasst markiert</p>
                  <p className="text-slate-400 text-sm mt-1">Fließt nicht in Durchschnitte/Statistiken ein</p>
                </div>
              ) : currentMeals.length === 0 ? (
                <div className="text-center py-10">
                  <div className="w-16 h-16 rounded-full bg-gradient-to-br from-emerald-100 to-teal-100 mx-auto mb-3 flex items-center justify-center">
                    <Plus className="w-8 h-8 text-emerald-600" />
                  </div>
                  <p className="text-slate-500">Keine Mahlzeiten erfasst</p>
                  <p className="text-slate-400 text-sm mt-1">Gib unten ein Lebensmittel ein</p>
                </div>
              ) : (
                <div className="space-y-3">
                  {currentMeals.map((meal, index) => {
                    // ── Auto-correction entry (backfilled day goal) ──────────
                    if (meal.isAutoCorrection) {
                      return (
                        <div key={meal.id} className="meal-card bg-slate-50 rounded-xl border border-dashed border-slate-300"
                          style={{ animationDelay: `${index * 0.05}s` }}>
                          <div className="p-3 flex items-center justify-between">
                            <div className="flex items-center gap-2">
                              <span className="text-lg">📊</span>
                              <div>
                                <p className="text-sm font-medium text-slate-500">{meal.name}</p>
                                <p className="text-xs text-slate-400">Automatisch · Tag nicht vollständig erfasst</p>
                              </div>
                            </div>
                            <span className="px-3 py-1 rounded-full bg-slate-200 text-slate-600 text-sm font-semibold mono">
                              {Math.round(meal.kcal)} kcal
                            </span>
                          </div>
                        </div>
                      );
                    }
                    // ── Regular meal card ────────────────────────────────────
                    const isExpanded = expandedMealId === meal.id;
                    const hc = healthColors(meal.healthScore);
                    return (
                      <div
                        key={meal.id ?? `meal-${index}`}
                        className="meal-card bg-white rounded-xl shadow-sm hover:shadow-md transition-all border border-slate-100"
                        style={{ animationDelay: `${index * 0.05}s` }}
                      >
                        <div className="p-4 cursor-pointer" onClick={() => setExpandedMealId(isExpanded ? null : meal.id)}>
                          <div className="flex items-start justify-between mb-3">
                            <div className="flex-1">
                              <div className="flex items-center gap-2 mb-1">
                                <span className="text-xs font-semibold mono text-slate-500">{meal.time}</span>
                                <span className="text-xs px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-700 font-medium">
                                  #{currentMeals.length - index}
                                </span>
                              </div>
                              <div className="flex items-center gap-2">
                                <h4 className="font-semibold text-slate-800">{meal.name}</h4>
                                {(meal.fatSaturated || 0) > 7 && (
                                  <span
                                    className="flex-shrink-0 w-4 h-4 rounded-full bg-red-500 text-white text-[11px] font-bold flex items-center justify-center"
                                    title={`${Math.round((meal.fatSaturated || 0) * 10) / 10}g gesättigte Fettsäuren – viel für eine einzelne Mahlzeit`}
                                  >
                                    !
                                  </span>
                                )}
                                <ChevronDown className={`w-4 h-4 text-slate-400 transition-transform ${isExpanded ? 'rotate-180' : ''}`} />
                              </div>
                            </div>
                            <button
                              onClick={(e) => { e.stopPropagation(); deleteMeal(meal.id); }}
                              className="p-2 rounded-lg hover:bg-red-50 text-slate-400 hover:text-red-600 transition-colors"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          </div>
                          <div className="flex flex-wrap gap-2">
                            <span className="px-3 py-1 rounded-full bg-gradient-to-r from-orange-500 to-rose-500 text-white text-sm font-semibold mono">
                              {Math.round(meal.kcal)} kcal
                            </span>
                            {meal.healthScore && (
                              <span className={`px-3 py-1 rounded-full text-white text-sm font-bold flex items-center gap-1 ${hc.badge}`}>
                                <span className="text-xs">❤️</span>{meal.healthScore}/6
                              </span>
                            )}
                            {(() => {
                              const ms = siboIndexOf(siboItemsOfMeal(meal));
                              if (!ms) return null;
                              const st = siboStyle(ms.index);
                              return (
                                <span
                                  className={`px-3 py-1 rounded-full text-white text-sm font-bold mono ${st.badge}`}
                                  title={`SIBO: ${st.label}${ms.triggers.length ? ` – Auslöser: ${ms.triggers.map(t => t.name).join(', ')}` : ''}`}
                                >
                                  SIBO {siboFmt(ms.index)}
                                </span>
                              );
                            })()}
                            <span className="px-3 py-1 rounded-full bg-blue-100 text-blue-700 text-xs font-medium mono">P: {Math.round(meal.protein)}g</span>
                            <span className="px-3 py-1 rounded-full bg-amber-100 text-amber-700 text-xs font-medium mono" title={`komplex ${Math.round(meal.carbsComplex || 0)}g · einfach ${Math.round(meal.carbsSimple || 0)}g`}>K: {Math.round(meal.carbs)}g</span>
                            <span className="px-3 py-1 rounded-full bg-purple-100 text-purple-700 text-xs font-medium mono flex items-center gap-1" title={`ungesättigt ${Math.round(meal.fatUnsaturated || 0)}g`}>
                              F: {Math.round(meal.fat)}g
                              {meal.fatSaturated > 0 && (
                                <span className={meal.fatSaturated > 10 ? 'text-red-600 font-bold' : 'text-purple-500'}>
                                  · {Math.round(meal.fatSaturated)}g ges.
                                </span>
                              )}
                            </span>
                            {meal.fiber > 0 && (
                              <span className="px-3 py-1 rounded-full bg-green-100 text-green-700 text-xs font-medium mono" title={`löslich ${Math.round(meal.fiberSoluble || 0)}g · unlöslich ${Math.round(meal.fiberInsoluble || 0)}g`}>
                                Bal: {Math.round(meal.fiber)}g
                              </span>
                            )}
                            {meal.caffeine > 0 && (
                              <span className="px-3 py-1 rounded-full bg-stone-200 text-stone-700 text-xs font-medium mono">☕ {Math.round(meal.caffeine)}mg</span>
                            )}
                          </div>
                        </div>

                        {isExpanded && (
                          <div className="border-t border-slate-100 p-4 pt-3 bg-slate-50 rounded-b-xl">
                            {meal.healthExplanation && (
                              <div className={`rounded-xl p-4 mb-4 border ${hc.bg}`}>
                                <div className="flex items-start gap-3">
                                  <div className={`w-10 h-10 rounded-full flex items-center justify-center text-xl font-bold text-white flex-shrink-0 ${hc.circle}`}>
                                    {meal.healthScore}
                                  </div>
                                  <div>
                                    <h6 className={`font-bold text-sm mb-1 ${hc.title}`}>
                                      Gesundheits-Bewertung: {healthLabel(meal.healthScore)}
                                    </h6>
                                    <p className={`text-sm ${hc.text}`}>{meal.healthExplanation}</p>
                                  </div>
                                </div>
                              </div>
                            )}

                            {!(meal.components?.length > 0) && meal.siboScore >= 1 && (
                              <div className={`rounded-xl px-3 py-2 mb-3 border text-xs ${siboStyle(meal.siboScore).soft}`}>
                                SIBO: {siboStyle(meal.siboScore).label}{meal.siboReason ? ` · ${meal.siboReason}` : ''}
                              </div>
                            )}
                            {meal.components?.length > 0 && (
                              <>
                                <h5 className="text-xs font-semibold text-slate-500 mb-2 uppercase tracking-wide">Bestandteile</h5>
                                <div className="space-y-2">
                                  {meal.components.map((c, i) => (
                                    <div key={i} className="bg-white rounded-lg p-3 border border-slate-200">
                                      <div className="flex items-start justify-between mb-1">
                                        <div>
                                          <p className="font-medium text-slate-800 text-sm">{c.name}</p>
                                          <p className="text-xs text-slate-400">{c.amount}</p>
                                        </div>
                                        <span className="px-2 py-0.5 rounded-md bg-orange-100 text-orange-700 text-xs font-semibold mono">
                                          {Math.round(c.kcal)} kcal
                                        </span>
                                      </div>
                                      <div className="flex flex-wrap gap-1">
                                        <span className="px-2 py-0.5 rounded bg-blue-50 text-blue-600 text-xs mono">P: {Math.round(c.protein)}g</span>
                                        <span className="px-2 py-0.5 rounded bg-amber-50 text-amber-600 text-xs mono">K: {Math.round(c.carbs)}g</span>
                                        <span className="px-2 py-0.5 rounded bg-purple-50 text-purple-600 text-xs mono">F: {Math.round(c.fat)}g</span>
                                        <span className="px-2 py-0.5 rounded bg-green-50 text-green-600 text-xs mono">Bal: {Math.round(c.fiber)}g</span>
                                        {c.siboScore >= 1 ? (
                                          <span
                                            className={`px-2 py-0.5 rounded text-white text-xs font-bold mono ${siboStyle(c.siboScore).badge}`}
                                            title={`SIBO: ${siboStyle(c.siboScore).label}${c.siboReason ? ` – ${c.siboReason}` : ''}`}
                                          >
                                            SIBO: {c.siboScore}
                                          </span>
                                        ) : (
                                          <span className="px-2 py-0.5 rounded bg-slate-100 text-slate-400 text-xs mono" title="Wird beim nächsten Öffnen der App bewertet">SIBO: –</span>
                                        )}
                                      </div>
                                      {c.siboScore >= 1 && c.siboReason && (
                                        <p className="text-[11px] text-slate-500 mt-1">SIBO: {siboStyle(c.siboScore).label} · {c.siboReason}</p>
                                      )}
                                    </div>
                                  ))}
                                </div>
                              </>
                            )}
                          </div>
                        )}
                      </div>
                    );
                  })}
                  <div ref={messagesEndRef} />
                </div>
              )}
            </div>

            {/* Input – auch für vergangene Tage, damit vergessene/falsche Einträge
                nachträglich korrigiert bzw. ergänzt werden können. Uhrzeit ist immer
                anpassbar, da Mahlzeiten oft erst später eingetragen werden, als
                tatsächlich gegessen wurde (wichtig für Abend-Makro-/Koffein-Auswertung). */}
            <div className="glass rounded-3xl p-4 shadow-xl">
              <div className="flex items-center gap-2 mb-3">
                <span className="text-xs text-slate-500 flex-shrink-0">
                  Uhrzeit der Mahlzeit{!isToday ? ' (rückwirkend)' : ''}
                </span>
                <input
                  type="time"
                  value={manualMealTime}
                  onChange={(e) => setManualMealTime(e.target.value)}
                  className="px-3 py-1.5 rounded-lg border border-slate-200 text-sm text-slate-700 focus:border-emerald-500 focus:outline-none"
                />
              </div>
              <div className="flex gap-3">
                <input
                  type="text"
                  value={input}
                  onChange={(e) => setInput(e.target.value)}
                  onKeyPress={handleKeyPress}
                  placeholder="z.B. 2 Äpfel, 100g Haferflocken mit Milch, Chicken Burger..."
                  disabled={loading}
                  className="flex-1 px-5 py-4 rounded-2xl border-2 border-slate-200 focus:border-emerald-500 focus:outline-none input-glow disabled:opacity-50 text-slate-700 placeholder-slate-400"
                />
                {/* Foto-Analyse: Kamera/Galerie → KI-Schätzung → Freigabe-Dialog */}
                <input
                  ref={foodPhotoRef}
                  type="file"
                  accept="image/*"
                  capture="environment"
                  className="hidden"
                  onChange={(e) => { analyzeFoodPhoto(e.target.files?.[0]); e.target.value = ''; }}
                />
                <button
                  onClick={() => foodPhotoRef.current?.click()}
                  disabled={loading || loadingFoodPhoto}
                  title="Foto vom Essen aufnehmen – KI schätzt die Nährwerte"
                  className="px-4 py-4 rounded-2xl bg-gradient-to-r from-violet-500 to-purple-500 hover:from-violet-600 hover:to-purple-600 text-white font-semibold disabled:opacity-50 transition-all shadow-lg flex items-center"
                >
                  {loadingFoodPhoto
                    ? <Loader2 className="w-5 h-5 animate-spin" />
                    : <Camera className="w-5 h-5" />
                  }
                </button>
                <button
                  onClick={handleSubmit}
                  disabled={loading || !input.trim()}
                  className="px-6 py-4 rounded-2xl bg-gradient-to-r from-emerald-500 to-teal-500 hover:from-emerald-600 hover:to-teal-600 text-white font-semibold disabled:opacity-50 transition-all shadow-lg flex items-center gap-2"
                >
                  {loading
                    ? <><Loader2 className="w-5 h-5 animate-spin" />Analysiere...</>
                    : <><Send className="w-5 h-5" />Hinzufügen</>
                  }
                </button>
              </div>
              {loadingFoodPhoto && (
                <p className="text-xs text-violet-500 font-medium mt-2 text-center animate-pulse">
                  📷 KI analysiert dein Foto…
                </p>
              )}
              {savedFlash && (
                <p className="text-xs text-emerald-600 font-medium mt-2 text-center animate-pulse">
                  ✓ Gespeichert
                </p>
              )}
              <p className="text-xs text-slate-500 mt-2 text-center">
                {isToday
                  ? 'KI-gestützte Analyse · Komplett kostenlos mit Google Gemini'
                  : 'Nacherfassung für vergangenen Tag – wird mit der oben gewählten Uhrzeit gespeichert'}
              </p>
            </div>
          </>
        )}

        {/* ════════════════════════════════════════════════════════════════════ */}
        {/* WEEK / MONTH / QUARTER VIEW                                          */}
        {/* ════════════════════════════════════════════════════════════════════ */}
        {(activeTab === 'week' || activeTab === 'month' || activeTab === 'quarter') && (() => {
          const isWeek = activeTab === 'week';
          const isQuarter = activeTab === 'quarter';
          const days = isWeek ? weekDays : isQuarter ? quarterDays : monthDays;
          const stats = isWeek ? weekStats : isQuarter ? quarterStats : monthStats;
          const offset    = isWeek ? weekOffset : isQuarter ? quarterOffset : monthOffset;
          const setOffset = isWeek ? setWeekOffset : isQuarter ? setQuarterOffset : setMonthOffset;
          const monthDate = new Date(new Date().getFullYear(), new Date().getMonth() + monthOffset, 1);
          const quarterRangeLabel = isQuarter
            ? `${new Date(quarterDays[0] + 'T12:00:00').toLocaleDateString('de-DE', { day: '2-digit', month: '2-digit' })} – ${new Date(quarterDays[quarterDays.length - 1] + 'T12:00:00').toLocaleDateString('de-DE', { day: '2-digit', month: '2-digit', year: 'numeric' })}`
            : '';
          const title = isWeek
            ? (weekOffset === 0
                ? 'Letzte 7 Tage'
                : `${new Date(weekDays[0] + 'T12:00:00').toLocaleDateString('de-DE', { day: '2-digit', month: '2-digit' })} – ${new Date(weekDays[6] + 'T12:00:00').toLocaleDateString('de-DE', { day: '2-digit', month: '2-digit', year: 'numeric' })}`)
            : isQuarter
              ? (quarterOffset === 0 ? 'Letzte 3 Monate' : quarterRangeLabel)
              : monthDate.toLocaleDateString('de-DE', { month: 'long', year: 'numeric' });

          return (
            <>
              <div className="flex items-center justify-between mb-4">
                <div className="flex items-center gap-2">
                  <button
                    onClick={() => setOffset(o => o - 1)}
                    className="p-1.5 rounded-lg hover:bg-slate-200/60 text-slate-500 transition-colors"
                    title={isWeek ? 'Vorherige Woche' : isQuarter ? 'Vorheriges Quartal' : 'Vorheriger Monat'}
                  >
                    <ChevronLeft className="w-5 h-5" />
                  </button>
                  <h2 className="text-2xl font-bold text-slate-800">{title}</h2>
                  <button
                    onClick={() => setOffset(o => Math.min(0, o + 1))}
                    disabled={offset >= 0}
                    className="p-1.5 rounded-lg hover:bg-slate-200/60 text-slate-500 transition-colors disabled:opacity-30 disabled:cursor-not-allowed"
                    title={isWeek ? 'Nächste Woche' : isQuarter ? 'Nächstes Quartal' : 'Nächster Monat'}
                  >
                    <ChevronRight className="w-5 h-5" />
                  </button>
                  {offset !== 0 && (
                    <button
                      onClick={() => setOffset(0)}
                      className="ml-1 text-xs font-semibold text-teal-600 hover:text-teal-700 underline"
                    >
                      Heute
                    </button>
                  )}
                </div>
                <div className="relative">
                  <button
                    onClick={() => setShowPdfMenu(v => !v)}
                    className="flex items-center gap-2 px-3 py-2 bg-teal-500 hover:bg-teal-600 text-white text-xs font-semibold rounded-xl transition-colors shadow-sm"
                  >
                    <FileDown className="w-3.5 h-3.5" />
                    PDF-Export
                    <ChevronDown className={`w-3.5 h-3.5 transition-transform ${showPdfMenu ? 'rotate-180' : ''}`} />
                  </button>
                  {showPdfMenu && (
                    <div className="absolute right-0 mt-1 w-60 bg-white rounded-xl shadow-lg border border-slate-200 overflow-hidden z-10">
                      {/* Schnellauswahl */}
                      {/* Detail-Option (gilt für alle Exporte) */}
                      <label className="flex items-start gap-2 px-3 pt-2.5 pb-2 cursor-pointer border-b border-slate-100 hover:bg-teal-50/50 transition-colors">
                        <input
                          type="checkbox"
                          checked={pdfDetailed}
                          onChange={e => setPdfDetailed(e.target.checked)}
                          className="mt-0.5 accent-teal-500"
                        />
                        <span>
                          <span className="block text-xs font-semibold text-slate-700">Alle Mahlzeiten im Detail</span>
                          <span className="block text-[10px] text-slate-400 leading-tight">Anhang mit jeder Mahlzeit inkl. Bestandteilen, Koffein, gesättigten/ungesättigten Fetten, Carb-Split, Obst/Gemüse, Tagesverteilung & Health Score</span>
                        </span>
                      </label>

                      <p className="px-3 pt-2 pb-1 text-[10px] font-bold text-slate-400 uppercase tracking-wide">Schnellauswahl</p>
                      {[
                        { days: 14, label: '14 Tage' },
                        { days: 28, label: '4 Wochen' },
                        { days: 84, label: '12 Wochen' },
                        { days: 91, label: '3 Monate' },
                      ].map(opt => (
                        <button
                          key={opt.days}
                          onClick={() => { exportPDF(opt.days, pdfDetailed); setShowPdfMenu(false); }}
                          className="w-full text-left px-3 py-2 text-xs font-medium text-slate-700 hover:bg-teal-50 transition-colors"
                        >
                          {opt.label}
                        </button>
                      ))}

                      {/* Tagegenauer Zeitraum */}
                      <div className="border-t border-slate-100 mt-1 pt-2 px-3 pb-3">
                        <p className="text-[10px] font-bold text-slate-400 uppercase tracking-wide mb-1.5">Eigener Zeitraum</p>
                        <label className="block text-[11px] text-slate-500 mb-0.5">Von</label>
                        <input
                          type="date"
                          value={pdfFrom}
                          max={pdfTo}
                          onChange={e => setPdfFrom(e.target.value)}
                          className="w-full mb-2 px-2 py-1.5 text-xs border border-slate-200 rounded-lg focus:outline-none focus:ring-1 focus:ring-teal-400"
                        />
                        <label className="block text-[11px] text-slate-500 mb-0.5">Bis</label>
                        <input
                          type="date"
                          value={pdfTo}
                          min={pdfFrom}
                          max={toDateKey(new Date())}
                          onChange={e => setPdfTo(e.target.value)}
                          className="w-full mb-2.5 px-2 py-1.5 text-xs border border-slate-200 rounded-lg focus:outline-none focus:ring-1 focus:ring-teal-400"
                        />
                        <button
                          onClick={() => { exportPDF({ from: pdfFrom, to: pdfTo }, pdfDetailed); setShowPdfMenu(false); }}
                          disabled={!pdfFrom || !pdfTo}
                          className="w-full py-1.5 bg-teal-500 hover:bg-teal-600 disabled:opacity-40 text-white text-xs font-semibold rounded-lg transition-colors"
                        >
                          Zeitraum exportieren
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              </div>

              {!stats ? (
                <div className="glass rounded-3xl p-12 shadow-xl text-center">
                  <p className="text-slate-500 text-lg">Noch keine Daten für diesen Zeitraum</p>
                  <p className="text-slate-400 text-sm mt-2">Tracke zuerst einige Mahlzeiten im Tages-Tab</p>
                </div>
              ) : (
                <>
                  {/* Strava-Sync-Lücke: der angezeigte Zeitraum beginnt vor dem, was bisher
                      synchronisiert wurde — Sport-Kalorien für diese Tage sind dann 0 statt
                      echt, was Defizit/Überschuss verfälscht. Gezielter Nachsync genau für
                      den angezeigten Zeitraum, ohne auf das Default-Fenster zu warten. */}
                  {trainingSyncCoverage && days[0] < trainingSyncCoverage.earliest && (
                    <div className="flex items-center gap-2 mb-4 px-4 py-2.5 bg-amber-50 border border-amber-200 rounded-xl text-xs text-amber-700">
                      <Activity className="w-3.5 h-3.5 flex-shrink-0" />
                      <span className="flex-1">
                        Sport-Kalorien für diesen Zeitraum teilweise noch nicht synchronisiert (bisher ab {trainingSyncCoverage.earliest}) — Defizit/Überschuss können dadurch verzerrt sein.
                      </span>
                      <button
                        onClick={async () => {
                          setSyncingRangeTraining(true);
                          await syncTrainingData(false, { from: days[0], to: days[days.length - 1] });
                          setSyncingRangeTraining(false);
                        }}
                        disabled={syncingRangeTraining}
                        className="flex-shrink-0 inline-flex items-center gap-1 px-2.5 py-1 bg-amber-500 hover:bg-amber-600 disabled:opacity-50 text-white font-semibold rounded-lg transition-colors"
                      >
                        {syncingRangeTraining ? <Loader2 className="w-3 h-3 animate-spin" /> : <RefreshCw className="w-3 h-3" />}
                        Zeitraum synchronisieren
                      </button>
                    </div>
                  )}

                  {/* Gewichtsentwicklung im Zeitraum — erste vs. letzte Körpergewichts-Messung
                      (aus Blood Analytics) innerhalb des aktuell gewählten Zeitraums. */}
                  {(() => {
                    const periodWeights = bodyMeasurements.filter(
                      m => m.weight != null && m.date >= days[0] && m.date <= days[days.length - 1]
                    );
                    if (periodWeights.length === 0) return null;
                    const first = periodWeights[0];
                    const last = periodWeights[periodWeights.length - 1];
                    const delta = Math.round((last.weight - first.weight) * 10) / 10;
                    const tone = delta < 0 ? 'bg-emerald-100 text-emerald-700' : delta > 0 ? 'bg-rose-100 text-rose-700' : 'bg-slate-100 text-slate-500';
                    return (
                      <div className="glass rounded-3xl p-5 mb-4 shadow-xl flex items-center justify-between flex-wrap gap-2">
                        <div className="flex items-center gap-2">
                          <Scale className="w-4 h-4 text-blue-500" />
                          <h3 className="text-sm font-bold text-slate-700">Gewichtsentwicklung</h3>
                          <span className="text-xs text-slate-400">({periodWeights.length} {periodWeights.length === 1 ? 'Messung' : 'Messungen'} im Zeitraum)</span>
                        </div>
                        <div className="flex items-center gap-3">
                          <span className="text-sm text-slate-500 mono">
                            {first.weight}kg{periodWeights.length > 1 ? ` → ${last.weight}kg` : ''}
                          </span>
                          {periodWeights.length > 1 && (
                            <span className={`text-sm font-bold mono px-2.5 py-1 rounded-lg ${tone}`}>
                              {delta > 0 ? '+' : ''}{delta}kg
                            </span>
                          )}
                        </div>
                      </div>
                    );
                  })()}

                  {/* Average stats */}
                  <div className="glass rounded-3xl p-6 mb-4 shadow-xl">
                    <div className="flex items-center justify-between mb-4">
                      <h3 className="text-lg font-bold text-slate-800">Ø Durchschnitt pro Tag</h3>
                      <span className="text-sm text-slate-500 bg-slate-100 px-3 py-1 rounded-full">
                        {stats.trackedDays} / {stats.totalDays} Tage
                        {stats.excludedDays > 0 && ` (${stats.excludedDays} ausgeschlossen)`}
                      </span>
                    </div>

                    <div className="grid grid-cols-2 md:grid-cols-3 gap-3">
                      {/* Calories – takes full width on small, 1 col on md */}
                      <div className="col-span-2 md:col-span-1 bg-gradient-to-br from-orange-50 to-rose-50 border border-orange-200 rounded-xl p-4">
                        <p className="text-orange-600 text-xs font-semibold uppercase tracking-wide mb-1">Kalorien</p>
                        <p className="text-3xl font-bold mono text-orange-900">{stats.avg.kcal}</p>
                        <p className="text-xs text-orange-400 mt-1">kcal/Tag · Ziel: {calorieGoal}</p>
                        <div className="mt-2 h-1.5 bg-orange-100 rounded-full overflow-hidden">
                          <div
                            className={`h-full rounded-full ${stats.avg.kcal > calorieGoal ? 'bg-red-400' : 'bg-emerald-400'}`}
                            style={{ width: `${Math.min((stats.avg.kcal / calorieGoal) * 100, 100)}%` }}
                          />
                        </div>
                      </div>

                      {[
                        { label: 'Protein',       value: stats.avg.protein, goal: macroGoalGrams.protein, bar: 'bg-blue-400',   barBg: 'bg-blue-100',   from: 'from-blue-50',   to: 'to-blue-100',   border: 'border-blue-200',   color: 'text-blue-600',   num: 'text-blue-900'   },
                        { label: 'Kohlenhydrate', value: stats.avg.carbs,   goal: macroGoalGrams.carbs,   bar: 'bg-amber-400',  barBg: 'bg-amber-100',  from: 'from-amber-50',  to: 'to-amber-100',  border: 'border-amber-200',  color: 'text-amber-600',  num: 'text-amber-900'  },
                        { label: 'Fett',          value: stats.avg.fat,     goal: macroGoalGrams.fat,     bar: 'bg-purple-400', barBg: 'bg-purple-100', from: 'from-purple-50', to: 'to-purple-100', border: 'border-purple-200', color: 'text-purple-600', num: 'text-purple-900' },
                        { label: 'Ballaststoffe', value: stats.avg.fiber,   goal: macroGoalGrams.fiber,   bar: 'bg-green-400',  barBg: 'bg-green-100',  from: 'from-green-50',  to: 'to-green-100',  border: 'border-green-200',  color: 'text-green-600',  num: 'text-green-900'  },
                      ].map(s => {
                        const pct = Math.min((s.value / s.goal) * 100, 100);
                        const reached = s.value >= s.goal;
                        return (
                          <div key={s.label} className={`bg-gradient-to-br ${s.from} ${s.to} border ${s.border} rounded-xl p-4`}>
                            <div className="flex items-center justify-between mb-1">
                              <p className={`${s.color} text-xs font-semibold uppercase tracking-wide`}>{s.label}</p>
                              {reached
                                ? <span className="text-xs text-emerald-600 font-bold">✓</span>
                                : <span className={`text-xs ${s.color} opacity-70`}>-{s.goal - s.value}g</span>
                              }
                            </div>
                            <p className={`text-2xl font-bold mono ${s.num}`}>{s.value}g</p>
                            <p className={`text-xs ${s.color} opacity-60 mb-1.5`}>Ziel: {s.goal}g</p>
                            <div className={`h-1.5 ${s.barBg} rounded-full overflow-hidden`}>
                              <div
                                className={`h-full rounded-full transition-all duration-500 ${reached ? 'bg-emerald-400' : s.bar}`}
                                style={{ width: `${pct}%` }}
                              />
                            </div>
                          </div>
                        );
                      })}

                      {/* Water average */}
                      <div className="bg-gradient-to-br from-cyan-50 to-blue-50 border border-cyan-200 rounded-xl p-4">
                        <p className="text-cyan-600 text-xs font-semibold uppercase tracking-wide mb-1 flex items-center gap-1">
                          <Droplets className="w-3 h-3" /> Wasser
                        </p>
                        <p className="text-2xl font-bold mono text-cyan-900">{stats.avgWater} L</p>
                        <p className="text-xs text-cyan-400 mt-1">Ziel: 2–3L</p>
                      </div>

                      {/* Sport calories average */}
                      <div className="bg-gradient-to-br from-emerald-50 to-teal-50 border border-emerald-200 rounded-xl p-4">
                        <p className="text-emerald-600 text-xs font-semibold uppercase tracking-wide mb-1 flex items-center gap-1">
                          <Activity className="w-3 h-3" /> Sport
                        </p>
                        <p className="text-2xl font-bold mono text-emerald-900">{stats.avg.sport}</p>
                        <p className="text-xs text-emerald-500 mt-1">kcal/Tag verbrannt</p>
                      </div>

                      {/* Net calories average */}
                      <div className="bg-gradient-to-br from-slate-50 to-slate-100 border border-slate-200 rounded-xl p-4">
                        <p className="text-slate-600 text-xs font-semibold uppercase tracking-wide mb-1">Netto-Kalorien</p>
                        <p className="text-2xl font-bold mono text-slate-800">{stats.avg.net ?? '–'}</p>
                        <p className="text-xs text-slate-400 mt-1">Ø Essen − Sport · ohne heute</p>
                      </div>

                      {/* Erhaltungskalorien average */}
                      <div className="bg-gradient-to-br from-orange-50 to-amber-50 border border-orange-200 rounded-xl p-4">
                        <p className="text-orange-600 text-xs font-semibold uppercase tracking-wide mb-1">Erhaltung</p>
                        <p className="text-2xl font-bold mono text-orange-900">{stats.avg.erhaltung}</p>
                        <p className="text-xs text-orange-400 mt-1">Ø {rules.maintenanceBase} + Sport/Tag</p>
                      </div>

                      {/* Geplantes Defizit – kumuliert + Ø */}
                      <div className="bg-gradient-to-br from-indigo-50 to-purple-50 border border-indigo-200 rounded-xl p-4">
                        <p className="text-indigo-600 text-xs font-semibold uppercase tracking-wide mb-1">Geplantes Defizit</p>
                        <p className="text-2xl font-bold mono text-indigo-900">
                          {stats.plannedDeficitSum >= 0 ? '−' : '+'}{Math.abs(stats.plannedDeficitSum)}
                        </p>
                        <p className="text-xs text-indigo-400 mt-1">
                          Ø {stats.avg.plannedDeficit >= 0 ? '−' : '+'}{Math.abs(stats.avg.plannedDeficit)}/Tag · Erhaltung − Tagesziel
                        </p>
                      </div>

                      {/* Deficit – kumuliert über den Zeitraum (aktuell, basierend auf realer Aufnahme) */}
                      {(() => {
                        const sum = stats.deficitSum;
                        const avgD = stats.avg.deficit;
                        const tone = sum === null
                          ? { bg: 'from-slate-50 to-slate-100', border: 'border-slate-200', text: 'text-slate-600', num: 'text-slate-800' }
                          : sum >= 0
                            ? { bg: 'from-emerald-50 to-teal-50', border: 'border-emerald-200', text: 'text-emerald-600', num: 'text-emerald-900' }
                            : { bg: 'from-rose-50 to-red-50', border: 'border-rose-200', text: 'text-rose-600', num: 'text-rose-900' };
                        return (
                          <div className={`bg-gradient-to-br ${tone.bg} border ${tone.border} rounded-xl p-4`}>
                            <p className={`${tone.text} text-xs font-semibold uppercase tracking-wide mb-1`}>
                              {sum === null ? 'Defizit (aktuell)' : sum >= 0 ? 'Defizit (aktuell)' : 'Überschuss (aktuell)'}
                            </p>
                            <p className={`text-2xl font-bold mono ${tone.num}`}>
                              {sum === null ? '–' : `${sum >= 0 ? '−' : '+'}${Math.abs(sum)}`}
                            </p>
                            <p className={`text-xs ${tone.text} opacity-70 mt-1`}>
                              {sum === null ? 'TDEE n/a' : `Ø ${avgD >= 0 ? '−' : '+'}${Math.abs(avgD)}/Tag · Ziel ~200/Tag · ohne heute`}
                            </p>
                          </div>
                        );
                      })()}
                    </div>
                  </div>

                  {/* Bar chart */}
                  <div className="glass rounded-3xl p-6 shadow-xl">
                    <h3 className="text-lg font-bold text-slate-800 mb-1">Kalorien pro Tag</h3>
                    <p className="text-xs text-slate-400 mb-4">Klick auf einen Balken → Tagesdetails öffnen</p>

                    <div className="flex items-end gap-1" style={{ height: '140px' }}>
                      {stats.dayData.map((day) => {
                        const displayKcal = day.untracked ? (day.kcalDisplay || 0) : day.kcal;
                        const pct = displayKcal > 0 ? (displayKcal / stats.maxKcal) * 100 : 0;
                        const goalPct = (day.goal / stats.maxKcal) * 100;
                        const isOver = displayKcal > day.goal;
                        const isSel = day.date === selectedDate;

                        return (
                          <div
                            key={day.date}
                            className="flex-1 flex flex-col items-center gap-1 cursor-pointer group"
                            onClick={() => { setSelectedDate(day.date); setActiveTab('day'); }}
                          >
                            <div className="w-full relative flex flex-col justify-end" style={{ height: '120px' }}>
                              {/* Goal dashed line */}
                              <div
                                className="absolute left-0 right-0 border-t border-dashed border-slate-300 pointer-events-none"
                                style={{ bottom: `${goalPct}%` }}
                              />
                              {/* Bar */}
                              {displayKcal > 0 ? (
                                <div
                                  className={`w-full rounded-t-md transition-all group-hover:opacity-75 ${
                                    day.untracked
                                      ? 'bg-slate-300 opacity-50 border border-dashed border-slate-400'
                                      : isOver
                                        ? 'bg-gradient-to-t from-red-500 to-rose-400'
                                        : 'bg-gradient-to-t from-emerald-500 to-teal-400'
                                  } ${isSel ? 'ring-2 ring-offset-1 ring-slate-500' : ''}`}
                                  style={{ height: `${pct}%` }}
                                  title={day.untracked
                                    ? `Nicht erfasst · geschätzt ${displayKcal} kcal (+10%)${day.sport > 0 ? ` · Sport: ${day.sport} kcal` : ''}`
                                    : `${day.kcal} kcal (Ziel: ${day.goal} kcal)${day.sport > 0 ? ` · Sport: ${day.sport} kcal` : ''}`}
                                />
                              ) : day.excluded ? (
                                <div className="w-full h-4 rounded-t-md flex items-center justify-center bg-[repeating-linear-gradient(45deg,#fde68a,#fde68a_3px,#fef3c7_3px,#fef3c7_6px)]" title="Nicht erfasst (ausgeschlossen) – zählt nicht in die Statistik" />
                              ) : (
                                <div className="w-full h-1 bg-slate-200 rounded-full" />
                              )}
                            </div>
                            <span
                              className="text-slate-500 text-center leading-tight select-none"
                              style={{ fontSize: isWeek ? '11px' : '9px' }}
                            >
                              {isWeek
                                ? new Date(day.date + 'T12:00:00').toLocaleDateString('de-DE', { weekday: 'short' })
                                : new Date(day.date + 'T12:00:00').getDate()
                              }
                            </span>
                          </div>
                        );
                      })}
                    </div>

                    {/* Legend */}
                    <div className="flex items-center gap-4 mt-3 flex-wrap">
                      <div className="flex items-center gap-1.5">
                        <div className="w-8 h-0 border-t-2 border-dashed border-slate-400" />
                        <span className="text-xs text-slate-400">Ziel ({calorieGoal} kcal)</span>
                      </div>
                      <div className="flex items-center gap-1.5">
                        <div className="w-3 h-3 rounded-sm bg-emerald-400" />
                        <span className="text-xs text-slate-400">Im Ziel</span>
                      </div>
                      <div className="flex items-center gap-1.5">
                        <div className="w-3 h-3 rounded-sm bg-red-400" />
                        <span className="text-xs text-slate-400">Über Ziel</span>
                      </div>
                      {stats.excludedDays > 0 && (
                        <div className="flex items-center gap-1.5">
                          <div className="w-3 h-3 rounded-sm bg-[repeating-linear-gradient(45deg,#fde68a,#fde68a_2px,#fef3c7_2px,#fef3c7_4px)]" />
                          <span className="text-xs text-slate-400">Nicht erfasst (ausgeschlossen)</span>
                        </div>
                      )}
                    </div>
                  </div>

                  {/* Sport calories per day */}
                  <div className="glass rounded-3xl p-6 shadow-xl mt-3">
                    <div className="flex items-center justify-between mb-1">
                      <h3 className="text-lg font-bold text-slate-800 flex items-center gap-2">
                        <Activity className="w-4 h-4 text-emerald-600" /> Sport-Kalorien pro Tag
                      </h3>
                      <span className="text-xs text-slate-400">Ø {stats.avg.sport} kcal/Tag</span>
                    </div>
                    <p className="text-xs text-slate-400 mb-4">verbrannte Kalorien laut Strava (inkl. −{rules.stravaDeflation}% Korrektur)</p>

                    <div className="flex items-end gap-1" style={{ height: '90px' }}>
                      {(() => {
                        const maxSport = Math.max(...stats.dayData.map(d => d.sport || 0), 1);
                        return stats.dayData.map((day) => {
                          const pct = day.sport > 0 ? (day.sport / maxSport) * 100 : 0;
                          const isSel = day.date === selectedDate;
                          return (
                            <div
                              key={day.date}
                              className="flex-1 flex flex-col items-center gap-1 cursor-pointer group"
                              onClick={() => { setSelectedDate(day.date); setActiveTab('day'); }}
                            >
                              <div className="w-full relative flex flex-col justify-end" style={{ height: '70px' }}>
                                {day.sport > 0 ? (
                                  <div
                                    className={`w-full rounded-t-md transition-all group-hover:opacity-75 bg-gradient-to-t from-emerald-500 to-teal-400 ${isSel ? 'ring-2 ring-offset-1 ring-slate-500' : ''}`}
                                    style={{ height: `${pct}%` }}
                                    title={`${day.sport} kcal verbrannt`}
                                  />
                                ) : (
                                  <div className="w-full h-1 bg-slate-200 rounded-full" />
                                )}
                              </div>
                              <span
                                className="text-slate-500 text-center leading-tight select-none"
                                style={{ fontSize: isWeek ? '11px' : '9px' }}
                              >
                                {isWeek
                                  ? new Date(day.date + 'T12:00:00').toLocaleDateString('de-DE', { weekday: 'short' })
                                  : new Date(day.date + 'T12:00:00').getDate()
                                }
                              </span>
                            </div>
                          );
                        });
                      })()}
                    </div>
                  </div>

                  {/* Deficit per day (TDEE ohne Sport − Netto-Kalorien). Heute ausgeschlossen (unvollständiger Tag). */}
                  {(() => {
                    const deficits = stats.dayData.filter(d => d.deficit !== null && d.date !== todayKey);
                    if (deficits.length === 0) return null;
                    const REFERENCE_DEFICIT = rules.referenceDeficit;
                    const maxD  = Math.max(...deficits.map(d => d.deficit), REFERENCE_DEFICIT, 0);
                    const minD  = Math.min(...deficits.map(d => d.deficit), 0);
                    const range = (maxD - minD) || 1;
                    const zeroPct = ((0 - minD) / range) * 100;
                    const refPct  = ((REFERENCE_DEFICIT - minD) / range) * 100;
                    const avgD    = stats.avg.deficit;
                    const sumD    = stats.deficitSum;
                    return (
                      <div className="glass rounded-3xl p-6 shadow-xl mt-3">
                        <div className="flex items-center justify-between mb-1">
                          <h3 className="text-lg font-bold text-slate-800 flex items-center gap-2">
                            <Flame className="w-4 h-4 text-rose-500" /> Defizit pro Tag
                          </h3>
                          <span className="text-xs text-slate-400 text-right">
                            Σ {sumD !== null ? `${sumD >= 0 ? '−' : '+'}${Math.abs(sumD)}` : '–'} kcal · Ø {avgD !== null ? `${avgD >= 0 ? '−' : '+'}${Math.abs(avgD)}` : '–'}/Tag
                          </span>
                        </div>
                        <p className="text-xs text-slate-400 mb-4">TDEE ohne Sport − Netto-Kalorien (Essen − Sport) · gestrichelt = Ziel 200 kcal</p>

                        <div className="flex items-end gap-1 relative" style={{ height: '110px' }}>
                          <div
                            className="absolute left-0 right-0 border-t border-dashed border-emerald-400 pointer-events-none z-10"
                            style={{ bottom: `${refPct}%` }}
                          />
                          <div
                            className="absolute left-0 right-0 border-t border-slate-300 pointer-events-none"
                            style={{ bottom: `${zeroPct}%` }}
                          />
                          {stats.dayData.map((day) => {
                            const isToday_ = day.date === todayKey;
                            if (day.deficit === null || isToday_) {
                              return (
                                <div
                                  key={day.date}
                                  className="flex-1 relative cursor-pointer group"
                                  style={{ height: '100%' }}
                                  onClick={() => { setSelectedDate(day.date); setActiveTab('day'); }}
                                  title={isToday_ ? 'Heute läuft noch · nicht in Ø/Σ enthalten' : undefined}
                                >
                                  {isToday_ && (
                                    <div
                                      className="absolute w-full border-t border-dashed border-slate-300"
                                      style={{ bottom: `${zeroPct}%` }}
                                    />
                                  )}
                                </div>
                              );
                            }
                            const isSel = day.date === selectedDate;
                            const barPct = (Math.abs(day.deficit) / range) * 100;
                            const isPositive = day.deficit >= 0;
                            return (
                              <div
                                key={day.date}
                                className="flex-1 relative cursor-pointer group"
                                style={{ height: '100%' }}
                                onClick={() => { setSelectedDate(day.date); setActiveTab('day'); }}
                              >
                                <div
                                  className={`absolute w-full rounded-sm transition-all group-hover:opacity-75 ${
                                    isPositive ? 'bg-emerald-400' : 'bg-rose-400'
                                  } ${isSel ? 'ring-2 ring-offset-1 ring-slate-500' : ''}`}
                                  style={{
                                    height: `${barPct}%`,
                                    bottom: isPositive ? `${zeroPct}%` : `${zeroPct - barPct}%`,
                                  }}
                                  title={`${isPositive ? 'Defizit' : 'Überschuss'}: ${Math.abs(day.deficit)} kcal`}
                                />
                              </div>
                            );
                          })}
                        </div>
                        <div className="flex gap-1 mt-1">
                          {stats.dayData.map(day => (
                            <span
                              key={day.date}
                              className="flex-1 text-center text-slate-400 select-none"
                              style={{ fontSize: isWeek ? '11px' : '9px' }}
                            >
                              {isWeek
                                ? new Date(day.date + 'T12:00:00').toLocaleDateString('de-DE', { weekday: 'short' })
                                : new Date(day.date + 'T12:00:00').getDate()}
                            </span>
                          ))}
                        </div>
                        <div className="flex items-center gap-4 mt-3 flex-wrap">
                          <div className="flex items-center gap-1.5">
                            <div className="w-8 h-0 border-t-2 border-dashed border-emerald-400" />
                            <span className="text-xs text-slate-400">Ziel ({REFERENCE_DEFICIT} kcal)</span>
                          </div>
                          <div className="flex items-center gap-1.5">
                            <div className="w-3 h-3 rounded-sm bg-emerald-400" />
                            <span className="text-xs text-slate-400">Defizit</span>
                          </div>
                          <div className="flex items-center gap-1.5">
                            <div className="w-3 h-3 rounded-sm bg-rose-400" />
                            <span className="text-xs text-slate-400">Überschuss</span>
                          </div>
                        </div>
                      </div>
                    );
                  })()}

                  {/* ── Macro charts 2×2 ── */}
                  <div className="grid grid-cols-2 gap-3 mt-3">
                    {[
                      { key: 'protein', label: 'Protein',       goal: macroGoalGrams.protein, unit: 'g', barOn: 'bg-blue-500',   barOff: 'bg-blue-300',   goalLine: 'border-blue-400',   bg: 'bg-blue-50',   border: 'border-blue-200',   title: 'text-blue-700'   },
                      { key: 'carbs',   label: 'Kohlenhydrate', goal: macroGoalGrams.carbs,   unit: 'g', barOn: 'bg-amber-500',  barOff: 'bg-amber-300',  goalLine: 'border-amber-400',  bg: 'bg-amber-50',  border: 'border-amber-200',  title: 'text-amber-700'  },
                      { key: 'fat',     label: 'Fett',          goal: macroGoalGrams.fat,     unit: 'g', barOn: 'bg-purple-500', barOff: 'bg-purple-300', goalLine: 'border-purple-400', bg: 'bg-purple-50', border: 'border-purple-200', title: 'text-purple-700' },
                      { key: 'fiber',   label: 'Ballaststoffe', goal: macroGoalGrams.fiber,   unit: 'g', barOn: 'bg-green-500',  barOff: 'bg-green-300',  goalLine: 'border-green-400',  bg: 'bg-green-50',  border: 'border-green-200',  title: 'text-green-700'  },
                    ].map(macro => {
                      const maxVal = Math.max(...stats.dayData.map(d => d[macro.key] || 0), macro.goal, 1);
                      const goalPct = (macro.goal / maxVal) * 100;
                      return (
                        <div key={macro.key} className={`glass rounded-2xl p-4 border ${macro.border}`}>
                          <div className="flex items-center justify-between mb-3">
                            <h4 className={`text-sm font-bold ${macro.title}`}>{macro.label}</h4>
                            <span className="text-xs text-slate-400">Ziel: {macro.goal}{macro.unit}</span>
                          </div>
                          <div className="flex items-end gap-0.5" style={{ height: '64px' }}>
                            {stats.dayData.map(day => {
                              const val  = day[macro.key] || 0;
                              const pct  = val > 0 ? (val / maxVal) * 100 : 0;
                              const over = val > macro.goal;
                              return (
                                <div
                                  key={day.date}
                                  className="flex-1 relative flex flex-col justify-end cursor-pointer group"
                                  style={{ height: '56px' }}
                                  onClick={() => { setSelectedDate(day.date); setActiveTab('day'); }}
                                >
                                  {/* goal line */}
                                  <div
                                    className={`absolute left-0 right-0 border-t border-dashed ${macro.goalLine} opacity-60 pointer-events-none`}
                                    style={{ bottom: `${goalPct}%` }}
                                  />
                                  {val > 0 ? (
                                    <div
                                      className={`w-full rounded-t-sm transition-all group-hover:opacity-70 ${over ? 'bg-red-400' : macro.barOn}`}
                                      style={{ height: `${pct}%` }}
                                      title={`${val}${macro.unit}`}
                                    />
                                  ) : (
                                    <div className="w-full h-0.5 bg-slate-200 rounded-full" />
                                  )}
                                </div>
                              );
                            })}
                          </div>
                          <div className="flex justify-between mt-1">
                            {stats.dayData.map((day, i) => (
                              <span
                                key={day.date}
                                className="flex-1 text-center text-slate-400 leading-tight select-none"
                                style={{ fontSize: isWeek ? '10px' : '8px' }}
                              >
                                {isWeek
                                  ? new Date(day.date + 'T12:00:00').toLocaleDateString('de-DE', { weekday: 'short' })
                                  : new Date(day.date + 'T12:00:00').getDate()
                                }
                              </span>
                            ))}
                          </div>
                        </div>
                      );
                    })}
                  </div>

                  {/* ── Gesättigte Fettsäuren pro Tag — LDL-Ziel ── */}
                  <div className="glass rounded-3xl p-6 shadow-xl mt-3">
                    <div className="flex items-center justify-between mb-1">
                      <h3 className="text-lg font-bold text-slate-800">Gesättigte Fettsäuren pro Tag</h3>
                      <span className="text-xs text-slate-400">Ø {Math.round(stats.dayData.reduce((s, d) => s + d.fatSaturated, 0) / stats.dayData.length)}g</span>
                    </div>
                    <p className="text-xs text-slate-400 mb-4">Für niedriges LDL-Cholesterin · gestrichelt = Tagesgrenze ({rules.satFatGoal}g) · Klick auf einen Tag → Tagesdetails öffnen</p>
                    <div className="flex items-end gap-1" style={{ height: '110px' }}>
                      {(() => {
                        const maxVal = Math.max(...stats.dayData.map(d => Math.max(d.fatSaturated, d.satFatMaxG)), 1);
                        return stats.dayData.map(day => {
                          const pct = (day.fatSaturated / maxVal) * 100;
                          const maxPct = (day.satFatMaxG / maxVal) * 100;
                          const over = day.fatSaturated > day.satFatMaxG;
                          const isSel = day.date === selectedDate;
                          return (
                            <div
                              key={day.date}
                              className="flex-1 flex flex-col items-center gap-1 cursor-pointer group"
                              onClick={() => { setSelectedDate(day.date); setActiveTab('day'); }}
                            >
                              <div className="w-full relative flex flex-col justify-end" style={{ height: '90px' }}>
                                <div
                                  className="absolute left-0 right-0 border-t border-dashed border-slate-400 pointer-events-none"
                                  style={{ bottom: `${maxPct}%` }}
                                />
                                {day.fatSaturated > 0 ? (
                                  <div
                                    className={`w-full rounded-t-md transition-all group-hover:opacity-75 ${
                                      over ? 'bg-gradient-to-t from-red-500 to-rose-400' : 'bg-gradient-to-t from-emerald-500 to-teal-400'
                                    } ${isSel ? 'ring-2 ring-offset-1 ring-slate-500' : ''}`}
                                    style={{ height: `${pct}%` }}
                                    title={`${day.fatSaturated}g gesättigt (Grenze ${day.satFatMaxG}g) · ${day.fatUnsaturated}g ungesättigt`}
                                  />
                                ) : (
                                  <div className="w-full h-1 bg-slate-200 rounded-full" />
                                )}
                              </div>
                              <span
                                className="text-slate-500 text-center leading-tight select-none"
                                style={{ fontSize: isWeek ? '11px' : '9px' }}
                              >
                                {isWeek
                                  ? new Date(day.date + 'T12:00:00').toLocaleDateString('de-DE', { weekday: 'short' })
                                  : new Date(day.date + 'T12:00:00').getDate()
                                }
                              </span>
                            </div>
                          );
                        });
                      })()}
                    </div>
                    <div className="flex items-center gap-4 mt-3 flex-wrap">
                      <div className="flex items-center gap-1.5">
                        <div className="w-8 h-0 border-t-2 border-dashed border-slate-400" />
                        <span className="text-xs text-slate-400">Tagesgrenze</span>
                      </div>
                      <div className="flex items-center gap-1.5">
                        <div className="w-3 h-3 rounded-sm bg-emerald-400" />
                        <span className="text-xs text-slate-400">Im Ziel</span>
                      </div>
                      <div className="flex items-center gap-1.5">
                        <div className="w-3 h-3 rounded-sm bg-red-400" />
                        <span className="text-xs text-slate-400">Über Ziel</span>
                      </div>
                    </div>
                  </div>

                  {/* ── Makros am Abend (ab 18 Uhr) pro Tag — Ernährung×Schlaf ── */}
                  <div className="glass rounded-3xl p-6 shadow-xl mt-3">
                    <div className="flex items-center gap-2 mb-1">
                      <Moon className="w-4 h-4 text-indigo-500" />
                      <h3 className="text-lg font-bold text-slate-800">Makros am Abend (ab 18 Uhr)</h3>
                    </div>
                    <p className="text-xs text-slate-400 mb-4">Zum Erkennen von Zusammenhängen zwischen Abend-Ernährung und Schlaf · Klick auf einen Tag → Tagesdetails öffnen</p>
                    <div className="grid grid-cols-2 gap-3">
                      {[
                        { key: 'eveningKcal',    label: 'Kalorien',       unit: '',  barOn: 'bg-indigo-500', barOff: 'bg-indigo-300', bg: 'bg-indigo-50', border: 'border-indigo-200', title: 'text-indigo-700' },
                        { key: 'eveningProtein', label: 'Protein',       unit: 'g', barOn: 'bg-blue-500',   barOff: 'bg-blue-300',   bg: 'bg-blue-50',   border: 'border-blue-200',   title: 'text-blue-700'   },
                        { key: 'eveningCarbsComplex', label: 'Carbs komplex', unit: 'g', barOn: 'bg-amber-500',  barOff: 'bg-amber-300',  bg: 'bg-amber-50',  border: 'border-amber-200',  title: 'text-amber-700'  },
                        { key: 'eveningCarbsSimple',  label: 'Carbs einfach', unit: 'g', barOn: 'bg-rose-500',   barOff: 'bg-rose-300',   bg: 'bg-rose-50',   border: 'border-rose-200',   title: 'text-rose-700'   },
                        { key: 'eveningCarbsTotal',   label: 'Carbs gesamt',  unit: 'g', barOn: 'bg-orange-500', barOff: 'bg-orange-300', bg: 'bg-orange-50', border: 'border-orange-200', title: 'text-orange-700',
                          getVal: d => (d.eveningCarbsComplex || 0) + (d.eveningCarbsSimple || 0) },
                        { key: 'eveningFat',     label: 'Fett',          unit: 'g', barOn: 'bg-purple-500', barOff: 'bg-purple-300', bg: 'bg-purple-50', border: 'border-purple-200', title: 'text-purple-700' },
                      ].map(macro => {
                        const getVal = macro.getVal || (d => d[macro.key] || 0);
                        const maxVal = Math.max(...stats.dayData.map(getVal), 1);
                        return (
                          <div key={macro.key} className={`rounded-2xl p-4 border ${macro.bg} ${macro.border}`}>
                            <div className="flex items-center justify-between mb-3">
                              <h4 className={`text-sm font-bold ${macro.title}`}>{macro.label}</h4>
                              <span className="text-xs text-slate-400">Ø {Math.round(stats.dayData.reduce((s, d) => s + getVal(d), 0) / stats.dayData.length)}{macro.unit}</span>
                            </div>
                            <div className="flex items-end gap-0.5" style={{ height: '64px' }}>
                              {stats.dayData.map(day => {
                                const val = getVal(day);
                                const pct = val > 0 ? (val / maxVal) * 100 : 0;
                                return (
                                  <div
                                    key={day.date}
                                    className="flex-1 relative flex flex-col justify-end cursor-pointer group"
                                    style={{ height: '56px' }}
                                    onClick={() => { setSelectedDate(day.date); setActiveTab('day'); }}
                                  >
                                    {val > 0 ? (
                                      <div
                                        className={`w-full rounded-t-sm transition-all group-hover:opacity-70 ${macro.barOn}`}
                                        style={{ height: `${pct}%` }}
                                        title={`${val}${macro.unit}`}
                                      />
                                    ) : (
                                      <div className="w-full h-0.5 bg-slate-200 rounded-full" />
                                    )}
                                  </div>
                                );
                              })}
                            </div>
                            <div className="flex justify-between mt-1">
                              {stats.dayData.map(day => (
                                <span
                                  key={day.date}
                                  className="flex-1 text-center text-slate-400 leading-tight select-none"
                                  style={{ fontSize: isWeek ? '10px' : '8px' }}
                                >
                                  {isWeek
                                    ? new Date(day.date + 'T12:00:00').toLocaleDateString('de-DE', { weekday: 'short' })
                                    : new Date(day.date + 'T12:00:00').getDate()
                                  }
                                </span>
                              ))}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                </>
              )}
            </>
          );
        })()}

        {/* ════════════════════════════════════════════════════════════════════ */}
        {/* COACH TAB                                                            */}
        {/* ════════════════════════════════════════════════════════════════════ */}
        {activeTab === 'coach' && (() => {
          const latest = bodyMeasurements.length > 0 ? bodyMeasurements[bodyMeasurements.length - 1] : null;
          // For body-comp KPIs use the last entry that actually has body-comp data
          // (avoids showing "–" when the most recent entry is weight-only)
          const latestBodyComp = [...bodyMeasurements].reverse().find(
            m => m.fatPct != null || m.visceralFat != null || m.muscleMassKg != null
          ) || latest;
          const nutritionDays = Object.keys(history).length;

          const deltaColor = (current, goal, lowerIsBetter = false) => {
            if (current == null || goal == null) return 'text-slate-400';
            const diff = current - goal;
            if (Math.abs(diff) < 0.1) return 'text-emerald-600';
            const good = lowerIsBetter ? diff < 0 : diff > 0;
            return good ? 'text-emerald-600' : 'text-rose-500';
          };

          const deltaLabel = (current, goal, unit = '') => {
            if (current == null || goal == null) return '–';
            const diff = current - goal;
            if (Math.abs(diff) < 0.1) return '✓ Ziel erreicht';
            return `${diff > 0 ? '+' : ''}${diff.toFixed(1)}${unit} zum Ziel`;
          };

          const metrics = [
            { key: 'weight',      label: 'Gewicht',     unit: 'kg', icon: <Scale     className="w-4 h-4" />, lowerIsBetter: false, color: 'from-blue-50 to-blue-100 border-blue-200',       textColor: 'text-blue-700' },
            { key: 'fatPct',      label: 'Fettanteil',  unit: '%',  icon: <Flame      className="w-4 h-4" />, lowerIsBetter: true,  color: 'from-orange-50 to-orange-100 border-orange-200', textColor: 'text-orange-700' },
            { key: 'muscleMassKg', label: 'Muskeln',     unit: 'kg', icon: <Dumbbell   className="w-4 h-4" />, lowerIsBetter: false, color: 'from-emerald-50 to-emerald-100 border-emerald-200', textColor: 'text-emerald-700' },
            { key: 'visceralFat', label: 'Viszerales Fett', unit: '', icon: <Target  className="w-4 h-4" />, lowerIsBetter: true,  color: 'from-rose-50 to-rose-100 border-rose-200',       textColor: 'text-rose-700' },
          ];

          const canRunCoach = nutritionDays >= 1 && bodyMeasurements.length >= 1;

          return (
            <>
              <h2 className="text-2xl font-bold text-slate-800 mb-4 text-center flex items-center justify-center gap-2">
                <Brain className="w-6 h-6 text-violet-600" /> KI Coach
              </h2>

              {/* ── Mit Claude teilen ── */}
              <div className="glass rounded-3xl p-4 mb-4 shadow-xl border border-amber-100">
                <p className="text-xs text-slate-500 mb-3 flex items-center gap-1.5">
                  <span className="text-amber-500">✦</span>
                  <span>Daten der letzten 14 Tage in Zwischenablage kopieren und Claude öffnen</span>
                </p>
                <div className="flex gap-2">
                  {/* Trainingsplan-Button (primär) */}
                  <button
                    onClick={() => shareWithClaude('training')}
                    className="flex-1 py-3 rounded-xl text-sm font-semibold flex items-center justify-center gap-2 transition-all shadow-md
                      bg-gradient-to-r from-amber-500 to-orange-500 hover:from-amber-600 hover:to-orange-600 text-white"
                  >
                    {claudeCopied === 'training' ? (
                      <><Check className="w-4 h-4" /> Kopiert! Claude öffnet sich…</>
                    ) : (
                      <><Zap className="w-4 h-4" /> Trainingsplan optimieren</>
                    )}
                  </button>
                  {/* Rohdaten-Button (sekundär) */}
                  <button
                    onClick={() => shareWithClaude('data')}
                    title="Alle Daten kopieren (ohne Prompt)"
                    className="px-4 py-3 rounded-xl text-sm font-semibold flex items-center justify-center gap-1.5 transition-all
                      bg-slate-100 hover:bg-slate-200 text-slate-700 border border-slate-200"
                  >
                    {claudeCopied === 'data' ? (
                      <><Check className="w-3.5 h-3.5" /> Kopiert!</>
                    ) : (
                      <><Upload className="w-3.5 h-3.5" /> Daten</>
                    )}
                  </button>
                </div>
                {(claudeCopied === 'training' || claudeCopied === 'data') && (
                  <p className="text-xs text-emerald-600 mt-2 text-center font-medium">
                    ✓ In Zwischenablage · Claude öffnet sich · einfach einfügen (⌘V)
                  </p>
                )}
              </div>

              {/* Body Dashboard */}
              <div className="glass rounded-3xl p-5 mb-4 shadow-xl">
                <div className="flex items-center justify-between mb-4">
                  <h3 className="text-base font-bold text-slate-700">Körperdaten</h3>
                  <div className="flex items-center gap-2">
                    {/* Sync status badge */}
                    {syncStatus === 'syncing' && (
                      <span className="flex items-center gap-1 text-xs text-violet-500">
                        <Loader2 className="w-3 h-3 animate-spin" /> Sync…
                      </span>
                    )}
                    {syncStatus === 'ok' && (
                      <span className="flex items-center gap-1 text-xs text-emerald-600 font-semibold">
                        <Check className="w-3 h-3" /> Synchronisiert
                      </span>
                    )}
                    {syncStatus === 'error' && (
                      <span className="text-xs text-rose-500" title={syncError}>⚠ Sync-Fehler</span>
                    )}
                    {/* Last sync time */}
                    {lastSyncAt && syncStatus !== 'syncing' && (
                      <span className="text-xs text-slate-400">
                        {new Date(lastSyncAt).toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' })}
                      </span>
                    )}
                    {/* Sync button */}
                    <button
                      onClick={() => syncBodyData(false)}
                      disabled={syncStatus === 'syncing'}
                      className="flex items-center gap-1 px-2.5 py-1 rounded-lg bg-violet-100 hover:bg-violet-200 text-violet-700 text-xs font-semibold transition-colors disabled:opacity-50"
                      title="Daten von Blood Analytics laden"
                    >
                      <RefreshCw className="w-3 h-3" /> Sync
                    </button>
                  </div>
                </div>
                {/* Source label */}
                {latest?.source === 'blood-analytics' && (
                  <p className="text-xs text-slate-400 mb-3 flex items-center gap-1">
                    <span className="w-2 h-2 rounded-full bg-violet-400 inline-block" />
                    Quelle: Blood Analytics · {latest ? new Date(latest.date + 'T12:00:00').toLocaleDateString('de-DE', { day: 'numeric', month: 'short', year: 'numeric' }) : ''}
                  </p>
                )}

                {!latest ? (
                  <div className="text-center py-6">
                    <Scale className="w-10 h-10 text-slate-300 mx-auto mb-2" />
                    <p className="text-slate-400 text-sm">Noch keine Messung vorhanden</p>
                    <button
                      onClick={() => { setBodyDraft({ date: toDateKey(new Date()), weight: '', fatPct: '', musclePct: '', muscleMassKg: '', visceralFat: '', bmi: '' }); setBodyInputMode('manual'); setBodyScreenshotPreview(null); setShowBodyModal(true); }}
                      className="mt-3 text-xs text-violet-600 font-semibold hover:underline"
                    >
                      Erste Messung hinzufügen →
                    </button>
                  </div>
                ) : (
                  <div className="grid grid-cols-2 gap-3">
                    {metrics.map(m => {
                      const src = m.key === 'weight' ? latest : latestBodyComp;
                      const val = src?.[m.key] ?? null;
                      const goal = bodyGoals[m.key];
                      const staleDate = m.key !== 'weight' && latestBodyComp?.date && latest?.date && latestBodyComp.date !== latest.date;
                      return (
                        <div key={m.key} className={`bg-gradient-to-br ${m.color} border rounded-xl p-3`}>
                          <div className={`flex items-center gap-1.5 ${m.textColor} text-xs font-semibold mb-1`}>
                            {m.icon} {m.label}
                            {staleDate && <span className="text-slate-400 font-normal">({new Date(latestBodyComp.date + 'T12:00:00').toLocaleDateString('de-DE', { day: 'numeric', month: 'short' })})</span>}
                          </div>
                          <div className="flex items-end gap-1">
                            <span className="text-2xl font-bold text-slate-800 mono">
                              {val != null ? val : '–'}
                            </span>
                            {val != null && <span className="text-sm text-slate-500 mb-0.5">{m.unit}</span>}
                          </div>
                          {goal != null && (
                            <p className="text-xs mt-1">
                              <span className="text-slate-400">Ziel: {goal}{m.unit} · </span>
                              <span className={`font-semibold ${deltaColor(val, goal, m.lowerIsBetter)}`}>
                                {deltaLabel(val, goal, m.unit)}
                              </span>
                            </p>
                          )}
                          {goal == null && <p className="text-xs text-slate-400 mt-1">Kein Ziel gesetzt</p>}
                        </div>
                      );
                    })}
                  </div>
                )}

                {latest?.bmi != null && (
                  <p className="text-center text-xs text-slate-400 mt-3">BMI: <span className="font-semibold text-slate-600">{latest.bmi}</span></p>
                )}
              </div>

              {/* Action row */}
              <div className="flex gap-2 mb-4">
                <button
                  onClick={() => { setBodyDraft({ date: toDateKey(new Date()), weight: '', fatPct: '', musclePct: '', muscleMassKg: '', visceralFat: '', bmi: '' }); setBodyInputMode('manual'); setBodyScreenshotPreview(null); setShowBodyModal(true); }}
                  className="flex-1 py-2.5 rounded-xl bg-gradient-to-r from-violet-500 to-purple-500 hover:from-violet-600 hover:to-purple-600 text-white text-sm font-semibold flex items-center justify-center gap-2 shadow-md transition-all"
                >
                  <Plus className="w-4 h-4" /> Messung
                </button>
                <button
                  onClick={() => { setBodyGoalsDraft({ weight: bodyGoals.weight ?? '', musclePct: bodyGoals.musclePct ?? '', fatPct: bodyGoals.fatPct ?? '', visceralFat: bodyGoals.visceralFat ?? '' }); setShowBodyGoalsModal(true); }}
                  className="flex-1 py-2.5 rounded-xl border-2 border-violet-300 text-violet-700 hover:bg-violet-50 text-sm font-semibold flex items-center justify-center gap-2 transition-all"
                >
                  <Target className="w-4 h-4" /> Zielwerte
                </button>
              </div>

              {/* ── Körper-Verlauf-Chart (Gewicht/KFA/Viszeral/Muskeln) ── */}
              {bodyMeasurements.length > 1 && (() => {
                const metric = BODY_METRICS.find(m => m.key === bodyChartMetric) || BODY_METRICS[0];
                const data = getBodyTrend(bodyChartRange);
                const values = data.map(d => d[metric.key]).filter(v => v != null);
                if (values.length < 2) return null;

                const goalVal = bodyGoals[metric.goalKey];
                const allVals = goalVal != null ? [...values, goalVal] : values;
                const pad  = (Math.max(...allVals) - Math.min(...allVals)) * 0.1 || 1;
                const minV = Math.min(...allVals) - pad;
                const maxV = Math.max(...allVals) + pad;
                const range = (maxV - minV) || 1;
                const W = 600, H = 200, padX = 28, padY = 32;
                const plotW = W - padX * 2, plotH = H - padY * 2;
                const xFor = (i) => padX + (data.length > 1 ? (i / (data.length - 1)) * plotW : plotW / 2);
                const yFor = (v) => padY + plotH - ((v - minV) / range) * plotH;
                const points = data
                  .map((d, i) => (d[metric.key] != null ? `${xFor(i)},${yFor(d[metric.key])}` : null))
                  .filter(Boolean)
                  .join(' ');
                const goalY = goalVal != null ? yFor(goalVal) : null;
                const labelStride = Math.max(1, Math.ceil(data.length / 6));
                const fmt = (v) => v.toFixed(metric.decimals);

                return (
                  <div className="glass rounded-3xl p-5 mb-4 shadow-xl">
                    <div className="flex items-center justify-between mb-3 flex-wrap gap-2">
                      <h3 className="text-base font-bold text-slate-700 flex items-center gap-2">
                        <Scale className="w-4 h-4" style={{ color: metric.color }} /> Körper-Verlauf
                      </h3>
                      <div className="flex gap-1 bg-slate-100 rounded-lg p-0.5">
                        {[{ key: 'weeks', label: 'Wochen' }, { key: 'months', label: 'Monate' }].map(r => (
                          <button
                            key={r.key}
                            onClick={() => setBodyChartRange(r.key)}
                            className={`px-2.5 py-1 rounded-md text-xs font-semibold transition-colors ${
                              bodyChartRange === r.key ? 'bg-white shadow text-blue-700' : 'text-slate-500'
                            }`}
                          >
                            {r.label}
                          </button>
                        ))}
                      </div>
                    </div>
                    <div className="flex gap-1 bg-slate-100 rounded-lg p-0.5 mb-3 w-fit">
                      {BODY_METRICS.map(m => (
                        <button
                          key={m.key}
                          onClick={() => setBodyChartMetric(m.key)}
                          className={`px-2.5 py-1 rounded-md text-xs font-semibold transition-colors ${
                            bodyChartMetric === m.key ? 'bg-white shadow' : 'text-slate-500'
                          }`}
                          style={bodyChartMetric === m.key ? { color: m.color } : undefined}
                        >
                          {m.label}
                        </button>
                      ))}
                    </div>
                    <svg viewBox={`0 0 ${W} ${H}`} className="w-full" style={{ height: '200px' }}>
                      {goalY != null && (
                        <>
                          <line x1={padX} y1={goalY} x2={W - padX} y2={goalY} stroke="#10b981" strokeDasharray="4 4" strokeWidth="1" />
                          <text x={W - padX} y={goalY - 4} textAnchor="end" fontSize="9" fill="#10b981">Ziel {fmt(goalVal)}{metric.unit}</text>
                        </>
                      )}
                      <polyline points={points} fill="none" stroke={metric.color} strokeWidth="2" />
                      {data.map((d, i) => d[metric.key] != null && (
                        <circle key={i} cx={xFor(i)} cy={yFor(d[metric.key])} r="3" fill={metric.color} />
                      ))}
                      {data.map((d, i) => {
                        const v = d[metric.key];
                        if (v == null) return null;
                        const cy = yFor(v);
                        const above = cy > padY + 14; // bei Bedarf unter den Punkt ausweichen
                        return (
                          <text
                            key={`v${i}`}
                            x={xFor(i)}
                            y={above ? cy - 8 : cy + 16}
                            textAnchor="middle"
                            fontSize="12"
                            fontWeight="700"
                            fill={metric.color}
                          >
                            {fmt(v)}
                          </text>
                        );
                      })}
                      {data.map((d, i) => (
                        (i === 0 || i === data.length - 1 || i % labelStride === 0) && (
                          <text key={`l${i}`} x={xFor(i)} y={H - 4} textAnchor="middle" fontSize="9" fill="#94a3b8">
                            {bodyChartRange === 'weeks'
                              ? new Date(d.date + 'T12:00:00').toLocaleDateString('de-DE', { day: '2-digit', month: '2-digit' })
                              : new Date(d.date + 'T12:00:00').toLocaleDateString('de-DE', { month: 'short' })}
                          </text>
                        )
                      ))}
                    </svg>
                    <div className="flex justify-between mt-1 text-xs text-slate-400">
                      <span>{fmt(values[0])}{metric.unit}</span>
                      <span className="font-semibold text-slate-600">{fmt(values[values.length - 1])}{metric.unit} aktuell</span>
                    </div>
                  </div>
                );
              })()}

              {/* ── Körper-Fotos (KI-Analyse) ── */}
              <div
                className={`glass rounded-3xl p-5 mb-4 shadow-xl transition-colors ${isDraggingPhoto ? 'ring-2 ring-pink-400 bg-pink-50/40' : ''}`}
                onDragOver={(e) => { e.preventDefault(); setIsDraggingPhoto(true); }}
                onDragLeave={() => setIsDraggingPhoto(false)}
                onDrop={(e) => {
                  e.preventDefault();
                  setIsDraggingPhoto(false);
                  if (e.dataTransfer.files?.length) analyzeBodyPhotos(e.dataTransfer.files);
                }}
              >
                <div className="flex items-center justify-between mb-3">
                  <h3 className="text-base font-bold text-slate-700 flex items-center gap-2">
                    <Camera className="w-4 h-4 text-pink-600" /> Foto-Verlauf
                  </h3>
                  <input
                    ref={photoFileRef}
                    type="file"
                    accept="image/*"
                    multiple
                    className="hidden"
                    onChange={(e) => {
                      if (e.target.files?.length) analyzeBodyPhotos(e.target.files);
                      e.target.value = '';
                    }}
                  />
                  <button
                    onClick={() => photoFileRef.current?.click()}
                    disabled={loadingPhotoAnalysis}
                    className="flex items-center gap-1.5 px-3 py-2 rounded-xl bg-gradient-to-r from-pink-500 to-rose-500 hover:from-pink-600 hover:to-rose-600 text-white text-xs font-bold shadow-md transition-all disabled:opacity-50"
                  >
                    {loadingPhotoAnalysis
                      ? <><Loader2 className="w-3.5 h-3.5 animate-spin" /> Analysiere…</>
                      : <><ImagePlus className="w-3.5 h-3.5" /> Foto(s) hochladen</>
                    }
                  </button>
                </div>

                {bodyPhotos.length === 0 && !loadingPhotoAnalysis && (
                  <p className="text-xs text-slate-400 mb-2">
                    Die Waage zeigt nicht immer die Wahrheit. Lade ein oder mehrere Fotos hoch (auch per Drag & Drop) —
                    die KI schätzt KFA & Co. unabhängig davon rein visuell und erkennt mit jedem weiteren Upload
                    Fortschritt oder Rückschritt.
                  </p>
                )}

                {photoAnalysisError && (
                  <p className="text-xs text-rose-500 bg-rose-50 border border-rose-200 rounded-lg px-3 py-2 mb-3">
                    ⚠ {photoAnalysisError}
                  </p>
                )}

                {/* Letzte Einschätzung */}
                {bodyPhotos.length > 0 && (() => {
                  const latest = bodyPhotos[bodyPhotos.length - 1];
                  const a = latest.assessment || {};
                  const tone = a.trend === 'progress'
                    ? { bg: 'bg-emerald-50 border-emerald-200', label: 'text-emerald-700', val: 'text-emerald-600' }
                    : a.trend === 'regression'
                      ? { bg: 'bg-rose-50 border-rose-200', label: 'text-rose-700', val: 'text-rose-600' }
                      : { bg: 'bg-slate-50 border-slate-200', label: 'text-slate-700', val: 'text-slate-600' };
                  return (
                    <div className={`border rounded-xl p-4 mb-3 ${tone.bg}`}>
                      <div className="flex items-center justify-between mb-2">
                        <span className={`text-xs font-bold ${tone.label}`}>{a.trendLabel || 'Einschätzung'}</span>
                        {a.kfaEstimateLow != null && (
                          <span className={`text-xs font-semibold ${tone.val}`}>
                            KFA geschätzt: {a.kfaEstimateLow}–{a.kfaEstimateHigh}%
                          </span>
                        )}
                      </div>
                      {a.summary && <p className="text-sm text-slate-700 leading-relaxed mb-2">{a.summary}</p>}
                      {a.observations?.length > 0 && (
                        <ul className="space-y-1">
                          {a.observations.map((o, i) => (
                            <li key={i} className="text-xs text-slate-500">• {o}</li>
                          ))}
                        </ul>
                      )}
                      <p className="text-xs text-slate-400 mt-2">
                        {latest.images.length > 1 ? `${latest.images.length} Fotos vom` : 'Foto vom'}{' '}
                        {new Date(latest.date + 'T12:00:00').toLocaleDateString('de-DE', { day: 'numeric', month: 'long' })}
                      </p>
                    </div>
                  );
                })()}

                {/* Thumbnail-Verlauf (eine Kachel pro Session) */}
                {bodyPhotos.length > 0 && (
                  <div className="flex gap-2 overflow-x-auto pb-1">
                    {[...bodyPhotos].reverse().map((p) => (
                      <button
                        key={p.id}
                        onClick={() => setViewingPhoto(p)}
                        className="flex-shrink-0 w-16 text-center relative"
                      >
                        <img src={p.images[0]} alt={p.date} className="w-16 h-16 object-cover rounded-lg border border-slate-200" />
                        {p.images.length > 1 && (
                          <span className="absolute top-0.5 right-0.5 bg-slate-800/80 text-white text-[9px] rounded-full px-1.5 py-0.5">
                            +{p.images.length - 1}
                          </span>
                        )}
                        <span className="text-[10px] text-slate-400 mt-0.5 block">
                          {new Date(p.date + 'T12:00:00').toLocaleDateString('de-DE', { day: '2-digit', month: '2-digit' })}
                        </span>
                      </button>
                    ))}
                  </div>
                )}
              </div>

              {/* ── Foto-Lightbox ── */}
              {viewingPhoto && (
                <div className="fixed inset-0 bg-black/70 backdrop-blur-sm flex items-center justify-center p-4 z-50" onClick={() => setViewingPhoto(null)}>
                  <div className="bg-white rounded-3xl shadow-2xl max-w-sm w-full overflow-hidden" onClick={(e) => e.stopPropagation()}>
                    {viewingPhoto.images.length > 1 ? (
                      <div className="flex gap-1 overflow-x-auto bg-slate-100">
                        {viewingPhoto.images.map((img, i) => (
                          <img key={i} src={img} alt={`${viewingPhoto.date}-${i}`} className="h-56 flex-shrink-0 object-contain bg-slate-100" />
                        ))}
                      </div>
                    ) : (
                      <img src={viewingPhoto.images[0]} alt={viewingPhoto.date} className="w-full max-h-[50vh] object-contain bg-slate-100" />
                    )}
                    <div className="p-4 space-y-2">
                      <div className="flex items-center justify-between">
                        <p className="text-sm font-bold text-slate-700">
                          {new Date(viewingPhoto.date + 'T12:00:00').toLocaleDateString('de-DE', { day: 'numeric', month: 'long', year: 'numeric' })}
                          {viewingPhoto.images.length > 1 && <span className="text-slate-400 font-normal"> · {viewingPhoto.images.length} Fotos</span>}
                        </p>
                        <button
                          onClick={async () => { await removeBodyPhoto(viewingPhoto.id); setViewingPhoto(null); }}
                          className="text-xs text-rose-500 hover:underline"
                        >
                          Löschen
                        </button>
                      </div>
                      {viewingPhoto.assessment?.summary && (
                        <p className="text-sm text-slate-600 leading-relaxed">{viewingPhoto.assessment.summary}</p>
                      )}
                      {viewingPhoto.assessment?.kfaEstimateLow != null && (
                        <p className="text-xs text-slate-400">
                          KFA geschätzt: {viewingPhoto.assessment.kfaEstimateLow}–{viewingPhoto.assessment.kfaEstimateHigh}%
                        </p>
                      )}
                      <button
                        onClick={() => setViewingPhoto(null)}
                        className="w-full mt-2 py-2 rounded-xl border-2 border-slate-200 text-slate-600 font-semibold hover:bg-slate-50 transition text-sm"
                      >
                        Schließen
                      </button>
                    </div>
                  </div>
                </div>
              )}

              {/* ── KI-Intelligenz ── */}
              <div className="glass rounded-3xl p-5 mb-4 shadow-xl border border-violet-100">
                {/* Header */}
                <div className="flex items-center justify-between mb-3">
                  <div className="flex items-center gap-2">
                    <div className="w-8 h-8 rounded-xl bg-gradient-to-br from-violet-500 to-purple-600 flex items-center justify-center shadow-md">
                      <Brain className="w-4 h-4 text-white" />
                    </div>
                    <div>
                      <h3 className="text-sm font-bold text-slate-800">KI-Intelligenz</h3>
                      <p className="text-xs text-slate-400">Körper · Ernährung · Bewegung</p>
                    </div>
                  </div>
                  <button
                    onClick={runKiAdjust}
                    disabled={loadingKi || bodyMeasurements.length === 0}
                    className="flex items-center gap-1.5 px-4 py-2 rounded-xl bg-gradient-to-r from-violet-600 to-purple-600 hover:from-violet-500 hover:to-purple-500 disabled:opacity-40 disabled:cursor-not-allowed text-white text-xs font-bold shadow-lg shadow-violet-500/20 transition-all"
                  >
                    {loadingKi
                      ? <><Loader2 className="w-3.5 h-3.5 animate-spin" /> Analysiere…</>
                      : <><Sparkles className="w-3.5 h-3.5" /> Jetzt optimieren</>
                    }
                  </button>
                </div>

                {/* Training summary strip */}
                {trainingDays.length > 0 && (() => {
                  const last7 = trainingDays.filter(d => (Date.now() - new Date(d.date + 'T12:00:00').getTime()) / 86400000 <= 7);
                  return (
                    <div className="flex items-center gap-3 mb-3 px-3 py-2 bg-slate-50 rounded-xl text-xs text-slate-500">
                      <Activity className="w-3.5 h-3.5 text-orange-500 flex-shrink-0" />
                      <span>
                        <span className="font-semibold text-slate-700">{last7.length} Trainingstage</span> letzte 7 Tage ·{' '}
                        {last7.reduce((s, d) => s + d.totalCalories, 0)} kcal verbrannt ·{' '}
                        {trainingSyncAt ? `Sync ${new Date(trainingSyncAt).toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' })}` : ''}
                        <button onClick={() => syncTrainingData(false)} className="ml-2 text-violet-500 hover:underline">↻</button>
                      </span>
                    </div>
                  );
                })()}

                {/* Training sync error */}
                {trainingSyncError && (
                  <div className="flex items-start gap-2 mb-3 px-3 py-2 bg-rose-50 border border-rose-200 rounded-xl text-xs text-rose-700">
                    <span className="flex-shrink-0 mt-0.5">⚠</span>
                    <span><span className="font-semibold">Training-Sync Fehler:</span> {trainingSyncError}</span>
                    <button onClick={() => setTrainingSyncError(null)} className="ml-auto flex-shrink-0 text-rose-400 hover:text-rose-600">✕</button>
                  </div>
                )}

                {/* No body data warning */}
                {bodyMeasurements.length === 0 && (
                  <p className="text-xs text-amber-600 bg-amber-50 rounded-lg px-3 py-2 mb-2">
                    ⚠ Bitte erst Körperdaten synchronisieren oder Messung hinzufügen.
                  </p>
                )}

                {/* KI Error */}
                {kiError && (
                  <p className="text-xs text-rose-600 bg-rose-50 rounded-lg px-3 py-2 mb-2">⚠ {kiError}</p>
                )}

                {/* KI Result */}
                {kiResult && !loadingKi && (
                  <div className="space-y-3">
                    {/* RED-S Alert – prominent */}
                    {kiResult.redSRisk && (
                      <div className="bg-red-50 border-2 border-red-400 rounded-xl px-4 py-3 space-y-1.5">
                        <p className="text-sm font-bold text-red-700">🚨 RED-S Risiko erkannt</p>
                        <p className="text-xs text-red-600">Muskelabbau bei hoher Trainingsbelastung. Das Kaloriendefizit bleibt bei −300 kcal — Muskelschutz erfolgt über erhöhtes Protein.</p>
                        {kiResult.proteinMinG && (
                          <div className="flex items-center justify-between bg-red-100 rounded-lg px-3 py-2 mt-1">
                            <span className="text-xs font-semibold text-red-700">Protein-Ziel (automatisch erhöht)</span>
                            <span className="text-sm font-bold text-red-800">{kiResult.proteinMinG} g/Tag</span>
                          </div>
                        )}
                        <p className="text-xs text-red-500">{kiResult.proteinPerKg} g/kg Körpergewicht · Makroziele wurden automatisch angepasst</p>
                      </div>
                    )}

                    {/* Warnings */}
                    {kiResult.warnings?.length > 0 && (
                      <div className="space-y-1">
                        {kiResult.warnings.map((w, i) => (
                          <div key={i} className="flex items-start gap-2 text-xs text-amber-700 bg-amber-50 border border-amber-200 rounded-lg px-3 py-2">
                            <span className="mt-0.5 flex-shrink-0">⚠</span><span>{w}</span>
                          </div>
                        ))}
                      </div>
                    )}

                    {/* Day-type calorie targets */}
                    {kiResult.kcalGoalRestDay && (() => {
                      const base = kiResult.kcalGoalRestDay;
                      const restGoal = capDailyGoal(base);
                      const todayT = trainingDays.find(d => d.date === todayKey);
                      const todayBurn = todayT?.totalCalories || 0;
                      const todayEatback = sportKcalCredit(todayT);
                      const todayFullRefuel = isFullRefuelDay(todayT);
                      const todayGoal = dailyGoalFor(todayT, base);
                      return (
                        <div className="grid grid-cols-2 gap-2">
                          <div className="bg-slate-50 border border-slate-200 rounded-xl p-3 text-center">
                            <p className="text-xs text-slate-500 mb-1">🛋️ Ruhetag</p>
                            <p className="text-xl font-bold text-slate-700">{restGoal}</p>
                            <p className="text-xs text-slate-400">kcal Basis</p>
                          </div>
                          <div className={`border rounded-xl p-3 text-center ${todayFullRefuel ? 'bg-violet-50 border-violet-200' : 'bg-emerald-50 border-emerald-200'}`}>
                            <p className={`text-xs mb-1 ${todayFullRefuel ? 'text-violet-600' : 'text-emerald-600'}`}>🏃 Heute</p>
                            <p className={`text-xl font-bold ${todayFullRefuel ? 'text-violet-700' : 'text-emerald-700'}`}>{todayGoal}</p>
                            <p className={`text-xs ${todayFullRefuel ? 'text-violet-500' : 'text-emerald-500'}`}>
                              {todayFullRefuel
                                ? `Intervall-Volltag · ${Math.max(rules.maintenanceBase, base)} + ${todayEatback} kcal Strava, kein Defizit`
                                : todayBurn > 0 ? `${base} + ${todayEatback} kcal Strava (−25% Überschätzungs-Korrektur)` : `${restGoal} kcal · kein Training`}
                            </p>
                          </div>
                        </div>
                      );
                    })()}

                    {/* Macros – fixed gram targets, shown per day type */}
                    {(kiResult.macroGoalsRestDay || kiResult.macroGoalsTrainDay) && (
                      <div className="space-y-1.5">
                        {[
                          { label: '🛋️ Ruhetag',     src: kiResult.macroGoalsRestDay  },
                          { label: '🏃 Trainingstag', src: kiResult.macroGoalsTrainDay },
                        ].filter(r => r.src).map(row => (
                          <div key={row.label} className="bg-slate-50 border border-slate-200 rounded-xl px-3 py-2">
                            <p className="text-xs font-semibold text-slate-500 mb-1.5">{row.label}</p>
                            <div className="grid grid-cols-4 gap-1.5">
                              {[
                                { label: 'Protein', value: row.src.proteinG, color: 'text-blue-700'   },
                                { label: 'Carbs',   value: row.src.carbsG,   color: 'text-amber-700'  },
                                { label: 'Fett',    value: row.src.fatG,     color: 'text-purple-700' },
                                { label: 'Faser',   value: row.src.fiberG,   color: 'text-green-700'  },
                              ].map(t => (
                                <div key={t.label} className="text-center">
                                  <p className={`text-sm font-bold ${t.color}`}>{t.value}g</p>
                                  <p className="text-xs text-slate-400">{t.label}</p>
                                </div>
                              ))}
                            </div>
                          </div>
                        ))}
                      </div>
                    )}

                    {/* BMR + NEAT + TEF transparency */}
                    {(kiResult.bmr || kiResult.tdeeRestDay) && (
                      <div className="text-xs text-slate-400 bg-slate-50 rounded-lg px-3 py-2 space-y-1">
                        <p className="font-semibold text-slate-500 mb-1">Berechnung Tagesziel</p>
                        {kiResult.bmr   && <div className="flex justify-between"><span>Grundumsatz (BMR)</span><span className="font-medium text-slate-600">+{kiResult.bmr} kcal</span></div>}
                        {kiResult.neat  && <div className="flex justify-between"><span>Alltagsbewegung (NEAT)</span><span className="font-medium text-slate-600">+{kiResult.neat} kcal</span></div>}
                        {kiResult.tef   && <div className="flex justify-between"><span>Nahrungswärme (TEF)</span><span className="font-medium text-slate-600">+{kiResult.tef} kcal</span></div>}
                        {kiResult.deficitApplied !== undefined && <div className="flex justify-between"><span>Defizit{kiResult.deficitApplied === 0 ? ' (RED-S: Erhaltung)' : ''}</span><span className="font-medium text-slate-600">−{kiResult.deficitApplied} kcal</span></div>}
                        <div className="flex justify-between border-t border-slate-200 pt-1 mt-1">
                          <span className="font-semibold text-slate-600">Basis Ruhetag</span>
                          <span className="font-bold text-slate-700">{capDailyGoal(kiResult.kcalGoalRestDay)} kcal</span>
                        </div>
                        {kiResult.kcalGoalRestDay < rules.kcalMinDaily && (
                          <div className="flex justify-between text-amber-600">
                            <span>↳ Sicherheits-Minimum angehoben</span>
                            <span className="font-medium">{kiResult.kcalGoalRestDay} → {rules.kcalMinDaily}</span>
                          </div>
                        )}
                        <div className="flex justify-between text-emerald-600">
                          <span>+ Strava-Kalorien (live)</span>
                          <span className="font-medium">= {effectiveTodayGoal} kcal heute</span>
                        </div>
                      </div>
                    )}

                    {/* Stats row */}
                    <div className="flex gap-2 text-xs text-slate-500">
                      {kiResult.weeklyDeficit && (
                        <span className="flex-1 text-center bg-slate-50 rounded-lg py-1.5 px-2">
                          Defizit <span className="font-semibold text-slate-700">{kiResult.weeklyDeficit} kcal/Wo</span>
                        </span>
                      )}
                      {kiResult.estimatedWeeksToGoal && (
                        <span className="flex-1 text-center bg-slate-50 rounded-lg py-1.5 px-2">
                          ~<span className="font-semibold text-slate-700">{kiResult.estimatedWeeksToGoal} Wochen</span> bis Ziel
                        </span>
                      )}
                      {false && kiResult.trainDayBonus > 0 && (
                        <span className="flex-1 text-center bg-emerald-50 rounded-lg py-1.5 px-2 text-emerald-700">
                          +<span className="font-semibold">{kiResult.trainDayBonus}</span> kcal Trainingstag
                        </span>
                      )}
                    </div>

                    {/* Reason */}
                    {kiResult.adjustmentReason && (
                      <p className="text-xs text-slate-500 bg-slate-50 rounded-lg px-3 py-2 leading-relaxed">
                        💡 {kiResult.adjustmentReason}
                      </p>
                    )}

                    <p className="text-xs text-slate-400 text-right">
                      ✓ Ziele wurden automatisch angepasst · {kiResult.analyzedAt ? new Date(kiResult.analyzedAt).toLocaleString('de-DE', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : ''}
                    </p>
                  </div>
                )}

                {/* Placeholder if no result yet */}
                {!kiResult && !loadingKi && bodyMeasurements.length > 0 && (
                  <p className="text-xs text-slate-400 text-center py-2">
                    Drücke „Jetzt optimieren" um Kalorien- und Makroziele KI-gestützt anzupassen.
                  </p>
                )}
              </div>

              {/* Measurement history */}
              {bodyMeasurements.length > 0 && (
                <div className="glass rounded-2xl p-4 mb-4 shadow-md">
                  <button
                    onClick={() => setShowBodyHistory(!showBodyHistory)}
                    className="w-full flex items-center justify-between text-sm font-semibold text-slate-700"
                  >
                    <span>Verlauf ({bodyMeasurements.length} Messungen)</span>
                    <ChevronDown className={`w-4 h-4 transition-transform ${showBodyHistory ? 'rotate-180' : ''}`} />
                  </button>
                  {showBodyHistory && (
                    <div className="mt-3 space-y-2 max-h-48 overflow-y-auto">
                      {[...bodyMeasurements].reverse().slice(0, 10).map((m, i) => (
                        <div key={i} className="flex items-center justify-between py-1.5 border-b border-slate-100 last:border-0">
                          <span className="text-xs font-medium text-slate-600">
                            {new Date(m.date + 'T12:00:00').toLocaleDateString('de-DE', { day: 'numeric', month: 'short' })}
                          </span>
                          <div className="flex gap-2 text-xs text-slate-500">
                            {m.weight      != null && <span className="bg-blue-50   text-blue-700   px-2 py-0.5 rounded-full">{m.weight}kg</span>}
                            {m.fatPct      != null && <span className="bg-orange-50 text-orange-700 px-2 py-0.5 rounded-full">{m.fatPct}%</span>}
                            {m.musclePct   != null && <span className="bg-emerald-50 text-emerald-700 px-2 py-0.5 rounded-full">{m.musclePct}% M</span>}
                            {m.visceralFat != null && <span className="bg-rose-50   text-rose-700   px-2 py-0.5 rounded-full">VF {m.visceralFat}</span>}
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}

              {/* AI Coach */}
              <div className="glass rounded-3xl p-5 shadow-xl">
                <div className="flex items-center gap-2 mb-3">
                  <Brain className="w-5 h-5 text-violet-600" />
                  <h3 className="text-base font-bold text-slate-700">KI-Analyse</h3>
                </div>

                {!canRunCoach && (
                  <p className="text-xs text-slate-400 mb-3">
                    Mindestens 1 Tag Ernährungsdaten und 1 Körpermessung erforderlich.
                  </p>
                )}

                <button
                  onClick={runCoachAnalysis}
                  disabled={!canRunCoach || loadingCoach}
                  className="w-full py-3 rounded-xl bg-gradient-to-r from-violet-500 to-indigo-500 hover:from-violet-600 hover:to-indigo-600 text-white font-semibold text-sm flex items-center justify-center gap-2 shadow-md transition-all disabled:opacity-40 disabled:cursor-not-allowed"
                >
                  {loadingCoach
                    ? <><Loader2 className="w-4 h-4 animate-spin" /> Analysiere...</>
                    : <><Brain className="w-4 h-4" /> Analyse starten</>
                  }
                </button>

                {coachAnalysis && (
                  <div className="mt-4 space-y-3">
                    <div className="bg-violet-50 border border-violet-200 rounded-xl p-4">
                      <p className="text-sm text-violet-900 leading-relaxed">{coachAnalysis.summary}</p>
                    </div>
                    <div className="space-y-2">
                      {coachAnalysis.recommendations?.map((rec, i) => {
                        const colors = {
                          high:   'border-l-rose-400   bg-rose-50   text-rose-800',
                          medium: 'border-l-amber-400  bg-amber-50  text-amber-800',
                          low:    'border-l-emerald-400 bg-emerald-50 text-emerald-800',
                        };
                        const cls = colors[rec.priority] || colors.medium;
                        return (
                          <div key={i} className={`border-l-4 rounded-r-xl p-3 ${cls}`}>
                            <p className="font-semibold text-sm">{rec.title}</p>
                            <p className="text-xs mt-1 leading-relaxed opacity-80">{rec.detail}</p>
                          </div>
                        );
                      })}
                    </div>
                    <p className="text-xs text-slate-400 text-right">Analyse vom {coachAnalysis.generatedAt}</p>
                  </div>
                )}
              </div>

              {/* ── Coach Chat ── */}
              <div className="glass rounded-3xl shadow-xl overflow-hidden">
                {/* Header */}
                <div className="bg-gradient-to-r from-violet-600 to-indigo-600 px-5 py-4 flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <Brain className="w-5 h-5 text-white" />
                    <h3 className="text-white font-bold text-base">Coach Chat</h3>
                    <span className="text-xs bg-white/20 text-white px-2 py-0.5 rounded-full">Zugriff auf alle Daten</span>
                  </div>
                  {chatMessages.length > 0 && (
                    <button
                      onClick={() => setChatMessages([])}
                      className="text-white/60 hover:text-white text-xs transition-colors"
                    >
                      Leeren
                    </button>
                  )}
                </div>

                {/* Messages */}
                <div className="px-4 py-3 max-h-[420px] overflow-y-auto space-y-3 bg-slate-50/50">
                  {chatMessages.length === 0 && (
                    <div className="py-6 text-center">
                      <p className="text-slate-500 text-sm mb-4">Frag deinen Coach – er kennt alle deine Daten.</p>
                      <div className="flex flex-wrap gap-2 justify-center">
                        {[
                          'Wie läuft mein Fortschritt?',
                          'Was sollte ich heute essen?',
                          'Analysiere meine letzte Woche',
                          'Bin ich im Kaloriendefizit?',
                        ].map(q => (
                          <button
                            key={q}
                            onClick={() => sendChatMessage(q)}
                            className="text-xs bg-white border border-violet-200 text-violet-700 hover:bg-violet-50 rounded-full px-3 py-1.5 transition-colors shadow-sm"
                          >
                            {q}
                          </button>
                        ))}
                      </div>
                    </div>
                  )}

                  {chatMessages.map((msg, i) => (
                    <div key={i} className={`flex ${msg.role === 'user' ? 'justify-end' : 'justify-start'}`}>
                      <div className={`max-w-[85%] rounded-2xl px-4 py-2.5 text-sm leading-relaxed shadow-sm ${
                        msg.role === 'user'
                          ? 'bg-gradient-to-br from-violet-500 to-indigo-500 text-white rounded-br-sm'
                          : 'bg-white border border-slate-200 text-slate-800 rounded-bl-sm'
                      }`}>
                        {msg.role === 'assistant' && (
                          <div className="flex items-center gap-1.5 mb-1">
                            <Brain className="w-3 h-3 text-violet-500" />
                            <span className="text-xs font-semibold text-violet-600">Coach</span>
                          </div>
                        )}
                        <p className="whitespace-pre-wrap">{msg.content}</p>
                      </div>
                    </div>
                  ))}

                  {loadingChat && (
                    <div className="flex justify-start">
                      <div className="bg-white border border-slate-200 rounded-2xl rounded-bl-sm px-4 py-3 shadow-sm">
                        <div className="flex items-center gap-2">
                          <Brain className="w-3 h-3 text-violet-500" />
                          <span className="text-xs text-slate-400">Coach tippt</span>
                          <div className="flex gap-0.5">
                            {[0,1,2].map(d => (
                              <div key={d} className="w-1.5 h-1.5 bg-violet-400 rounded-full animate-bounce" style={{ animationDelay: `${d*150}ms` }} />
                            ))}
                          </div>
                        </div>
                      </div>
                    </div>
                  )}
                  <div ref={chatEndRef} />
                </div>

                {/* Input */}
                <div className="px-4 py-3 border-t border-slate-200 bg-white">
                  <div className="flex gap-2 items-end">
                    <textarea
                      value={chatInput}
                      onChange={e => setChatInput(e.target.value)}
                      onKeyDown={e => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); sendChatMessage(); } }}
                      placeholder="Stell deinem Coach eine Frage..."
                      rows={1}
                      className="flex-1 resize-none rounded-2xl border border-slate-200 bg-slate-50 px-4 py-2.5 text-sm text-slate-800 placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-violet-400 focus:border-transparent max-h-28 overflow-auto"
                      style={{ lineHeight: '1.4' }}
                    />
                    <button
                      onClick={() => sendChatMessage()}
                      disabled={!chatInput.trim() || loadingChat}
                      className="flex-shrink-0 w-10 h-10 rounded-2xl bg-gradient-to-br from-violet-500 to-indigo-500 hover:from-violet-600 hover:to-indigo-600 text-white flex items-center justify-center shadow-md transition-all disabled:opacity-40 disabled:cursor-not-allowed"
                    >
                      {loadingChat ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}
                    </button>
                  </div>
                  <p className="text-xs text-slate-400 mt-1.5 text-center">Enter zum Senden · Shift+Enter für neue Zeile</p>
                </div>
              </div>
            </>
          );
        })()}
      </div>

      {/* ════════════════════════════════════════════════════════════════════════ */}
      {/* RAD NUTRITION TAB                                                          */}
      {/* ════════════════════════════════════════════════════════════════════════ */}
      {activeTab === 'rad' && (() => {
        const zones = [
          { key: 'Z1', label: 'Zone 1', sub: 'Regeneration' },
          { key: 'Z2', label: 'Zone 2', sub: 'Grundlage' },
          { key: 'Z3', label: 'Zone 3', sub: 'Tempo' },
          { key: 'Z4', label: 'Zone 4', sub: 'Schwelle' },
          { key: 'Z5', label: 'Zone 5', sub: 'VO₂max' },
          { key: 'Z6', label: 'Zone 6', sub: 'Sprint' },
        ];
        const totalMin = cyclingBlocks.reduce((s, b) => s + (Number(b.minutes) || 0), 0);
        const MacroChip = ({ label, value, unit = 'g', color }) => (
          <div className={`flex flex-col items-center px-3 py-2 rounded-xl ${color}`}>
            <span className="text-lg font-bold">{value}{unit}</span>
            <span className="text-xs opacity-70">{label}</span>
          </div>
        );
        const NutritionCard = ({ title, icon, timing, carbsG, proteinG, fatG, examples, accent }) => (
          <div className={`glass rounded-2xl p-4 mb-3 border-l-4 ${accent}`}>
            <div className="flex items-center gap-2 mb-1">
              {icon}
              <span className="font-bold text-slate-800">{title}</span>
              {timing && <span className="ml-auto text-xs text-slate-400 bg-slate-100 px-2 py-0.5 rounded-full">{timing}</span>}
            </div>
            <div className="flex gap-2 mt-2 mb-2">
              <MacroChip label="Carbs"   value={carbsG}   color="bg-amber-50 text-amber-700" />
              <MacroChip label="Protein" value={proteinG} color="bg-blue-50 text-blue-700" />
              <MacroChip label="Fett"    value={fatG}     color="bg-rose-50 text-rose-700" />
            </div>
            {examples && <p className="text-xs text-slate-500 mt-1 leading-relaxed">💡 {examples}</p>}
          </div>
        );
        return (
          <div className="px-1">
            <h2 className="text-2xl font-bold text-slate-800 mb-1 text-center flex items-center justify-center gap-2">
              <Bike className="w-6 h-6 text-emerald-600" /> Rad-Ernährung
            </h2>
            <p className="text-center text-sm text-slate-400 mb-5">Optimale Nutrition vor · während · nach der Einheit</p>

            {/* Block Builder */}
            <div className="glass rounded-3xl p-5 mb-4 shadow-xl">
              <h3 className="font-bold text-slate-700 mb-3 flex items-center gap-2">
                <Zap className="w-4 h-4 text-amber-500" /> Trainingsblöcke
              </h3>
              <div className="space-y-2 mb-3">
                {cyclingBlocks.map((block, i) => (
                  <div key={i} className="flex items-center gap-2">
                    <select
                      value={block.zone}
                      onChange={e => setCyclingBlocks(prev => prev.map((b, j) => j === i ? { ...b, zone: e.target.value } : b))}
                      className="flex-1 rounded-xl border border-slate-200 px-3 py-2 text-sm bg-white focus:outline-none focus:ring-2 focus:ring-emerald-400"
                    >
                      {zones.map(z => (
                        <option key={z.key} value={z.key}>{z.label} – {z.sub}</option>
                      ))}
                    </select>
                    <div className="flex items-center gap-1 bg-slate-100 rounded-xl px-3 py-2">
                      <input
                        type="number"
                        min="1"
                        max="600"
                        value={block.minutes}
                        onChange={e => setCyclingBlocks(prev => prev.map((b, j) => j === i ? { ...b, minutes: +e.target.value } : b))}
                        className="w-14 bg-transparent text-sm font-semibold text-center focus:outline-none"
                      />
                      <span className="text-xs text-slate-500">min</span>
                    </div>
                    {cyclingBlocks.length > 1 && (
                      <button onClick={() => setCyclingBlocks(prev => prev.filter((_, j) => j !== i))}
                        className="p-2 text-slate-400 hover:text-rose-500 transition-colors">
                        <X className="w-4 h-4" />
                      </button>
                    )}
                  </div>
                ))}
              </div>
              <button
                onClick={() => setCyclingBlocks(prev => [...prev, { zone: 'Z2', minutes: 30 }])}
                className="w-full py-2 rounded-xl border-2 border-dashed border-slate-200 text-slate-400 text-sm hover:border-emerald-400 hover:text-emerald-500 transition-all flex items-center justify-center gap-1"
              >
                <Plus className="w-4 h-4" /> Block hinzufügen
              </button>

              {/* Summary + Gewicht + FTP */}
              <div className="flex items-center gap-3 mt-4 pt-4 border-t border-slate-100">
                <div className="flex-1 text-center">
                  <p className="text-2xl font-bold text-emerald-600">{totalMin}</p>
                  <p className="text-xs text-slate-400">Minuten gesamt</p>
                </div>
                <div className="w-px h-10 bg-slate-200" />
                <div className="flex-1">
                  <label className="text-xs text-slate-500 block mb-1">
                    Gewicht
                    {!cyclingWeight && bodyMeasurements.length > 0 && (
                      <span className="ml-1 text-emerald-500">(aus Körperdaten: {bodyMeasurements[bodyMeasurements.length-1]?.weight} kg)</span>
                    )}
                  </label>
                  <div className="flex items-center gap-1 bg-slate-100 rounded-xl px-3 py-2">
                    <input
                      type="number"
                      placeholder={bodyMeasurements[bodyMeasurements.length-1]?.weight?.toString() || '75'}
                      value={cyclingWeight}
                      onChange={e => setCyclingWeight(e.target.value)}
                      className="w-full bg-transparent text-sm font-semibold focus:outline-none"
                    />
                    <span className="text-xs text-slate-500">kg</span>
                  </div>
                </div>
                <div className="w-px h-10 bg-slate-200" />
                <div className="flex-1">
                  <label className="text-xs text-slate-500 block mb-1">FTP (optional)</label>
                  <div className="flex items-center gap-1 bg-slate-100 rounded-xl px-3 py-2">
                    <input
                      type="number"
                      placeholder="z.B. 240"
                      value={cyclingFtp}
                      onChange={e => setCyclingFtp(e.target.value)}
                      className="w-full bg-transparent text-sm font-semibold focus:outline-none"
                    />
                    <span className="text-xs text-slate-500">W</span>
                  </div>
                </div>
              </div>
            </div>

            {/* Calculate Button */}
            <button
              onClick={calcCyclingNutrition}
              disabled={loadingCycling || totalMin === 0}
              className="w-full py-4 rounded-2xl font-bold text-white text-base shadow-lg transition-all mb-5 flex items-center justify-center gap-2 disabled:opacity-50"
              style={{ background: 'linear-gradient(135deg, #10b981, #059669)' }}
            >
              {loadingCycling && !loadingRideSync
                ? <><Loader2 className="w-5 h-5 animate-spin" /> Berechne Ernährungsplan…</>
                : <><Bike className="w-5 h-5" /> Ernährungsplan berechnen</>}
            </button>

            {/* Sync nach der Einheit */}
            <button
              onClick={syncRideFromStrava}
              disabled={loadingRideSync || loadingCycling}
              className="w-full py-3 rounded-2xl font-semibold text-violet-700 text-sm border-2 border-violet-200 bg-violet-50 hover:bg-violet-100 transition-all mb-5 flex items-center justify-center gap-2 disabled:opacity-50"
            >
              {loadingRideSync
                ? <><Loader2 className="w-4 h-4 animate-spin" /> Hole Strava-Daten…</>
                : <><RefreshCw className="w-4 h-4" /> Nach Einheit synchronisieren (Strava)</>}
            </button>

            {cyclingError && (
              <div className="glass rounded-2xl p-4 mb-4 border border-rose-200 bg-rose-50">
                <p className="text-rose-600 text-sm">⚠️ {cyclingError}</p>
              </div>
            )}

            {/* Synchronisierte Einheit – Banner */}
            {syncedRide && cyclingResult?.isActual && (
              <div className="glass rounded-2xl p-4 mb-4 border-l-4 border-violet-400">
                <div className="flex items-center gap-2 mb-2">
                  <RefreshCw className="w-4 h-4 text-violet-500" />
                  <span className="font-bold text-slate-800 text-sm">{syncedRide.name || 'Radeinheit'}</span>
                  <span className="ml-auto text-xs text-violet-600 bg-violet-50 px-2 py-0.5 rounded-full">
                    {syncedRide.date ? new Date(syncedRide.date + 'T12:00:00').toLocaleDateString('de-DE', { day: 'numeric', month: 'short' }) : 'synchronisiert'}
                  </span>
                </div>
                <div className="flex flex-wrap gap-2 text-xs">
                  {syncedRide.movingMinutes != null && <span className="bg-slate-100 text-slate-700 px-2 py-1 rounded-full">⏱ {syncedRide.movingMinutes} min</span>}
                  {syncedRide.calories      != null && <span className="bg-orange-50 text-orange-700 px-2 py-1 rounded-full">🔥 {syncedRide.calories} kcal</span>}
                  {syncedRide.distanceKm    != null && <span className="bg-blue-50 text-blue-700 px-2 py-1 rounded-full">📍 {syncedRide.distanceKm} km</span>}
                  {syncedRide.avgHR         != null && <span className="bg-rose-50 text-rose-700 px-2 py-1 rounded-full">❤️ {Math.round(syncedRide.avgHR)} bpm</span>}
                  {syncedRide.avgWatts      != null && <span className="bg-amber-50 text-amber-700 px-2 py-1 rounded-full">⚡ {Math.round(syncedRide.avgWatts)} W</span>}
                </div>
                <p className="text-xs text-violet-500 mt-2">Recovery-Plan an die tatsächlichen Werte angepasst.</p>
              </div>
            )}

            {/* Results */}
            {cyclingResult && (() => {
              const r = cyclingResult;
              return (
                <>
                  {/* Summary bar */}
                  <div className="glass rounded-2xl p-4 mb-4 flex items-center justify-around text-center shadow-md">
                    <div>
                      <p className="text-xl font-bold text-slate-800">{r.totalEnergyKcal}</p>
                      <p className="text-xs text-slate-400">kcal Verbrauch</p>
                    </div>
                    <div className="w-px h-10 bg-slate-200" />
                    <div>
                      <p className="text-xl font-bold text-emerald-600">{r.totalMinutes}</p>
                      <p className="text-xs text-slate-400">Minuten</p>
                    </div>
                    <div className="w-px h-10 bg-slate-200" />
                    <div>
                      <p className="text-xl font-bold text-slate-700">{r.weightKg}</p>
                      <p className="text-xs text-slate-400">kg Gewicht</p>
                    </div>
                    <div className="w-px h-10 bg-slate-200" />
                    <div>
                      <p className="text-xl font-bold text-blue-600">{r.during?.fluidMlTotal || 0}</p>
                      <p className="text-xs text-slate-400">ml Flüssigkeit</p>
                    </div>
                  </div>

                  {/* PRE */}
                  <h3 className="font-bold text-slate-600 text-xs uppercase tracking-widest mb-2 flex items-center gap-1">
                    <Utensils className="w-3.5 h-3.5" /> Vorher
                  </h3>
                  <NutritionCard
                    title="Hauptmahlzeit"
                    icon={<Utensils className="w-4 h-4 text-amber-500" />}
                    timing={r.pre?.meal?.timing}
                    carbsG={r.pre?.meal?.carbsG} proteinG={r.pre?.meal?.proteinG} fatG={r.pre?.meal?.fatG}
                    examples={r.pre?.meal?.examples}
                    accent="border-amber-400"
                  />
                  <NutritionCard
                    title="Snack"
                    icon={<Zap className="w-4 h-4 text-yellow-500" />}
                    timing={r.pre?.snack?.timing}
                    carbsG={r.pre?.snack?.carbsG} proteinG={r.pre?.snack?.proteinG} fatG={r.pre?.snack?.fatG}
                    examples={r.pre?.snack?.examples}
                    accent="border-yellow-400"
                  />

                  {/* DURING */}
                  <h3 className="font-bold text-slate-600 text-xs uppercase tracking-widest mb-2 mt-4 flex items-center gap-1">
                    <Activity className="w-3.5 h-3.5" /> Während der Fahrt
                  </h3>
                  {r.during?.needed === false ? (
                    <div className="glass rounded-2xl p-4 mb-3 border-l-4 border-emerald-300 text-sm text-slate-600">
                      ✅ Bei dieser kurzen/leichten Einheit ist keine Ernährung während der Fahrt nötig.
                      <br />
                      <span className="text-blue-600 font-semibold">💧 Flüssigkeit: {r.during?.fluidMlTotal || 0} ml ({r.during?.fluidMlPerHour || 0} ml/h)</span>
                    </div>
                  ) : (
                    <div className="glass rounded-2xl p-4 mb-3 border-l-4 border-emerald-400">
                      {/* Carb schedule per hour */}
                      {r.during?.carbSchedule?.length > 0 ? (
                        <div className="mb-3">
                          <p className="text-xs font-semibold text-slate-500 mb-2 flex items-center gap-1">
                            {r.isVeryIntense
                              ? <span className="text-red-500 font-bold">⚡ Hohe Intensität – 80g/h von Beginn an</span>
                              : <span>📈 Carbs-Stufenplan</span>}
                          </p>
                          <div className="flex gap-2 flex-wrap mb-2">
                            {r.during.carbSchedule.map(s => (
                              <div key={s.hour} className="bg-amber-50 border border-amber-200 rounded-lg px-3 py-1.5 text-center min-w-[60px]">
                                <p className="text-xs text-amber-500">Std. {s.hour}</p>
                                <p className="text-sm font-bold text-amber-700">{s.carbsG}g</p>
                                <p className="text-xs text-amber-400">{s.ratePerHour}g/h</p>
                              </div>
                            ))}
                            <div className="bg-orange-50 border border-orange-200 rounded-lg px-3 py-1.5 text-center min-w-[60px]">
                              <p className="text-xs text-orange-500">Gesamt</p>
                              <p className="text-sm font-bold text-orange-700">{r.during.totalCarbsG}g</p>
                              <p className="text-xs text-orange-400">Carbs</p>
                            </div>
                          </div>
                        </div>
                      ) : (
                        <div className="flex gap-2 mb-3">
                          <MacroChip label="Carbs/h"    value={r.during?.perHourCarbsG}  color="bg-amber-50 text-amber-700" />
                          <MacroChip label="Carbs ges." value={r.during?.totalCarbsG}    color="bg-orange-50 text-orange-700" />
                        </div>
                      )}
                      {/* Fluid */}
                      <div className="flex gap-2 mb-2">
                        <MacroChip label="Fluid/h"    value={r.during?.fluidMlPerHour} unit="ml" color="bg-blue-50 text-blue-700" />
                        <MacroChip label="Fluid ges." value={r.during?.fluidMlTotal}   unit="ml" color="bg-cyan-50 text-cyan-700" />
                      </div>
                      {r.during?.electrolytes && (
                        <p className="text-xs text-violet-600 font-semibold mb-1">⚡ Elektrolyte empfohlen</p>
                      )}
                      {r.during?.examples && <p className="text-xs text-slate-500 leading-relaxed">💡 {r.during.examples}</p>}
                    </div>
                  )}

                  {/* POST */}
                  <h3 className="font-bold text-slate-600 text-xs uppercase tracking-widest mb-2 mt-4 flex items-center gap-1">
                    <Wind className="w-3.5 h-3.5" /> Recovery – Nachher
                  </h3>
                  <NutritionCard
                    title="Sofort-Recovery"
                    icon={<Zap className="w-4 h-4 text-emerald-500" />}
                    timing={r.post?.immediate?.timing}
                    carbsG={r.post?.immediate?.carbsG} proteinG={r.post?.immediate?.proteinG} fatG={r.post?.immediate?.fatG}
                    examples={r.post?.immediate?.examples}
                    accent="border-emerald-400"
                  />
                  <NutritionCard
                    title="Mahlzeit"
                    icon={<Utensils className="w-4 h-4 text-teal-500" />}
                    timing={r.post?.meal?.timing}
                    carbsG={r.post?.meal?.carbsG} proteinG={r.post?.meal?.proteinG} fatG={r.post?.meal?.fatG}
                    examples={r.post?.meal?.examples}
                    accent="border-teal-400"
                  />

                  {/* Tips */}
                  {r.tips?.length > 0 && (
                    <div className="glass rounded-2xl p-4 mt-2 mb-4">
                      <p className="text-xs font-bold text-slate-500 uppercase tracking-widest mb-2">Hinweise</p>
                      <ul className="space-y-1">
                        {r.tips.map((tip, i) => (
                          <li key={i} className="text-sm text-slate-600 flex items-start gap-2">
                            <span className="text-emerald-500 mt-0.5">•</span>{tip}
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}
                </>
              );
            })()}
          </div>
        );
      })()}

      {/* ════════════════════════════════════════════════════════════════════════ */}
      {/* ERNÄHRUNG × SCHLAF/RECOVERY                                               */}
      {/* ════════════════════════════════════════════════════════════════════════ */}
      {activeTab === 'schlaf' && (
        <div className="space-y-4">
          <div className="glass rounded-3xl p-6 shadow-xl">
            <h2 className="text-xl font-bold text-slate-800 flex items-center gap-2 mb-1">
              <Moon className="w-5 h-5 text-indigo-500" /> Ernährung × Schlaf/Recovery
            </h2>
            <p className="text-sm text-slate-400">Wirkt sich die Ernährung eines Tages auf Schlaf und Regeneration am Folgetag aus? (Whoop/Oura, verbunden über Blood Analytics)</p>
          </div>

          {/* Krankheitstage */}
          <div className="glass rounded-3xl p-5 shadow-xl">
            <div className="flex items-center gap-2 mb-3">
              <Thermometer className="w-4 h-4 text-amber-500" />
              <h3 className="text-sm font-bold text-slate-700">Störfaktoren</h3>
              <span className="text-xs text-slate-400">— markierte Tage werden aus allen Korrelationen ausgeschlossen (auch direkt in der Tagesansicht setzbar)</span>
            </div>
            <div className="flex flex-wrap items-center gap-2 mb-3">
              <input type="date" value={sickDraftDate} onChange={e => setSickDraftDate(e.target.value)}
                className="bg-slate-50 border border-slate-200 rounded-lg px-3 py-1.5 text-sm text-slate-700" />
              <select value={sickDraftType} onChange={e => setSickDraftType(e.target.value)}
                className="bg-slate-50 border border-slate-200 rounded-lg px-3 py-1.5 text-sm text-slate-700">
                {MARKER_TYPES.map(t => <option key={t.type} value={t.type}>{t.label}</option>)}
              </select>
              <input type="text" placeholder="Notiz (optional)" value={sickDraftNote} onChange={e => setSickDraftNote(e.target.value)}
                className="bg-slate-50 border border-slate-200 rounded-lg px-3 py-1.5 text-sm text-slate-700 flex-1 min-w-[140px]" />
              <button onClick={addSickDay} disabled={savingSick}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-amber-500 hover:bg-amber-600 disabled:opacity-50 text-white text-sm font-medium rounded-lg transition-colors">
                {savingSick ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Plus className="w-3.5 h-3.5" />}
                Marker setzen
              </button>
            </div>
            {dayMarkers.length > 0 ? (
              <div className="space-y-2">
                {MARKER_TYPES.map(t => {
                  const rows = dayMarkers.filter(m => m.type === t.type);
                  if (rows.length === 0) return null;
                  return (
                    <div key={t.type} className="flex flex-wrap items-center gap-2">
                      <span className="text-[10px] uppercase tracking-wide text-slate-400 w-24 shrink-0">{t.icon} {t.label}</span>
                      {rows.map(m => (
                        <span key={`${m.type}-${m.date}`} className={`inline-flex items-center gap-1.5 text-xs px-2.5 py-1 rounded-full border ${t.chipActive}`}>
                          {new Date(m.date + 'T12:00:00').toLocaleDateString('de-DE', { day: '2-digit', month: '2-digit' })}{m.note ? ` · ${m.note}` : ''}
                          <button onClick={() => removeSickDay(m.date, m.type)} className="hover:text-slate-900"><X className="w-3 h-3" /></button>
                        </span>
                      ))}
                    </div>
                  );
                })}
              </div>
            ) : (
              <p className="text-xs text-slate-400">Keine Störfaktoren erfasst.</p>
            )}
          </div>

          {/* Quick 30-Tage */}
          <div className="glass rounded-3xl p-5 shadow-xl">
            <div className="flex items-center justify-between mb-3">
              <h3 className="text-sm font-bold text-slate-700 flex items-center gap-2"><Sparkles className="w-4 h-4 text-emerald-500" /> Letzte 30 Tage</h3>
              <button onClick={runSleepQuick} disabled={loadingSleepQuick}
                className="inline-flex items-center gap-1.5 text-xs text-slate-400 hover:text-slate-600 disabled:opacity-50">
                <RefreshCw className={`w-3.5 h-3.5 ${loadingSleepQuick ? 'animate-spin' : ''}`} /> Aktualisieren
              </button>
            </div>

            {loadingSleepQuick && !sleepQuick && (
              <div className="flex items-center gap-2 text-slate-400 text-sm py-6 justify-center">
                <Loader2 className="w-4 h-4 animate-spin" /> Lade Ernährungs- und Schlafdaten…
              </div>
            )}
            {sleepQuickError && (
              <div className="bg-red-50 border border-red-200 rounded-lg p-3 text-red-600 text-sm mb-3">{sleepQuickError}</div>
            )}

            {sleepQuick && (
              <>
                {!sleepQuick.ouraConnected && !sleepQuick.whoopConnected && (
                  <div className="bg-slate-50 border border-slate-200 rounded-lg p-3 mb-3 text-xs text-slate-500 flex items-start gap-2">
                    <Info className="w-3.5 h-3.5 flex-shrink-0 mt-0.5" />
                    Weder Oura noch Whoop verbunden — öffne einmal die Blood-Analytics-App und verbinde dort Oura/Whoop im Recovery-Tab, dann erscheinen hier Schlafdaten.
                  </div>
                )}
                <p className="text-xs text-slate-400 mb-3">
                  {sleepQuick.validCount} von {sleepQuick.pairs.length} Tagen mit vollständigen Daten
                  {sleepQuick.excludedCount > 0 ? ` · ${sleepQuick.excludedCount} ausgeschlossen (krank / keine Daten)` : ''}
                </p>

                {sleepQuick.aiSummary && (
                  <div className="bg-emerald-50 border border-emerald-200 rounded-lg p-3 mb-4 text-sm text-emerald-800 flex items-start gap-2">
                    <Sparkles className="w-4 h-4 text-emerald-500 flex-shrink-0 mt-0.5" />
                    <span>{sleepQuick.aiSummary}</span>
                  </div>
                )}

                <div className="overflow-x-auto -mx-5 px-5">
                  <table className="w-full text-xs">
                    <thead>
                      <tr className="text-slate-400 border-b border-slate-200">
                        <th className="text-left py-2 pr-3 font-medium">Tag → Folgetag</th>
                        <th className="text-right py-2 px-2 font-medium">kcal Δ</th>
                        <th className="text-right py-2 px-2 font-medium">Carbs</th>
                        <th className="text-right py-2 px-2 font-medium">Koffein</th>
                        <th className="text-right py-2 px-2 font-medium">Abend (ab 18h)</th>
                        <th className="text-right py-2 px-2 font-medium border-l border-slate-200">HRV</th>
                        <th className="text-right py-2 px-2 font-medium">Recovery</th>
                        <th className="text-right py-2 px-2 font-medium">RHR</th>
                        <th className="text-left py-2 pl-3 font-medium border-l border-slate-200">KI-Hinweis</th>
                      </tr>
                    </thead>
                    <tbody>
                      {sleepQuick.pairs.map(p => {
                        const hint = sleepQuick.aiHints?.[p.nutritionDate];
                        return (
                          <tr key={p.nutritionDate} className={`border-b border-slate-100 ${p.excluded ? 'opacity-40' : ''}`}>
                            <td className="py-1.5 pr-3 text-slate-600 whitespace-nowrap">
                              {new Date(p.nutritionDate + 'T12:00:00').toLocaleDateString('de-DE', { day: '2-digit', month: '2-digit' })} → {new Date(p.sleepDate + 'T12:00:00').toLocaleDateString('de-DE', { day: '2-digit', month: '2-digit' })}
                            </td>
                            {p.excluded ? (
                              <td colSpan={8} className="py-1.5 px-2 text-slate-400 italic">{p.excludeReason}</td>
                            ) : (
                              <>
                                <td className="py-1.5 px-2 text-right text-slate-600">{p.nutrition.kcalDelta == null ? '–' : (p.nutrition.kcalDelta > 0 ? `+${p.nutrition.kcalDelta}` : p.nutrition.kcalDelta)}</td>
                                <td className="py-1.5 px-2 text-right text-slate-600">{p.nutrition.carbsG ?? '–'}g</td>
                                <td className="py-1.5 px-2 text-right text-slate-600">{p.nutrition.caffeineMg ?? '–'}mg</td>
                                <td className="py-1.5 px-2 text-right text-slate-600" title={`P ${p.nutrition.eveningProteinG ?? '–'}g · K ${p.nutrition.eveningCarbsG ?? '–'}g (${p.nutrition.eveningCarbsComplexG ?? '–'}g komplex / ${p.nutrition.eveningCarbsSimpleG ?? '–'}g einfach) · F ${p.nutrition.eveningFatG ?? '–'}g`}>{p.nutrition.eveningKcal ?? '–'}kcal</td>
                                <td className="py-1.5 px-2 text-right text-slate-600 border-l border-slate-100">{p.sleep?.hrv ?? '–'}</td>
                                <td className="py-1.5 px-2 text-right text-slate-600">{p.sleep?.recoveryScore ?? '–'}</td>
                                <td className="py-1.5 px-2 text-right text-slate-600">{p.sleep?.rhr ?? '–'}</td>
                                <td className="py-1.5 pl-3 text-emerald-600 border-l border-slate-100">{hint || ''}</td>
                              </>
                            )}
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>

                {sleepQuick.correlations?.length > 0 && (
                  <div className="mt-4">
                    <h4 className="text-xs font-semibold text-slate-400 uppercase tracking-wide mb-2">Erste statistische Zusammenhänge</h4>
                    <div className="grid sm:grid-cols-2 gap-2">
                      {sleepQuick.correlations.slice(0, 6).map((c, i) => (
                        <div key={i} className="bg-slate-50 rounded-lg border border-slate-200 p-2.5 text-xs flex items-center justify-between">
                          <span className="text-slate-600">{c.nutritionLabel} ↔ {c.sleepLabel}</span>
                          <span className={`font-mono font-semibold ${Math.abs(c.r) >= 0.3 ? 'text-emerald-600' : 'text-slate-400'}`}>r={c.r}</span>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </>
            )}
          </div>

          {/* Tiefenanalyse */}
          <div className="glass rounded-3xl p-5 shadow-xl">
            <div className="flex items-center justify-between mb-2">
              <h3 className="text-sm font-bold text-slate-700 flex items-center gap-2"><HeartPulse className="w-4 h-4 text-violet-500" /> Tiefenanalyse (gesamte Historie)</h3>
              <button onClick={startDeepSleepAnalysis} disabled={deepStatus === 'running'}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-violet-500 hover:bg-violet-600 disabled:opacity-50 text-white text-sm font-medium rounded-lg transition-colors">
                {deepStatus === 'running' ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Search className="w-3.5 h-3.5" />}
                {deepStatus === 'running' ? 'Analysiere…' : 'Tiefenanalyse starten'}
              </button>
            </div>
            <p className="text-xs text-slate-400 mb-3">Untersucht die komplette Historie auf echte statistische Muster (Korrelationen + Gruppenvergleiche), interpretiert von Claude. Dauert bis zu einigen Minuten.</p>

            {deepError && (
              <div className="bg-red-50 border border-red-200 rounded-lg p-3 text-red-600 text-sm mb-3">{deepError}</div>
            )}

            {deepResult && (
              <div className="space-y-3">
                <p className="text-xs text-slate-400">
                  {deepResult.coverage?.validPairs} von {deepResult.coverage?.totalPairs} Tagen genutzt
                  {deepResult.coverage?.dateRange ? ` (${deepResult.coverage.dateRange[0]} – ${deepResult.coverage.dateRange[1]})` : ''}
                </p>
                {deepResult.analysis?.zusammenfassung && (
                  <div className="bg-violet-50 border border-violet-200 rounded-lg p-3 text-sm text-violet-800">{deepResult.analysis.zusammenfassung}</div>
                )}
                {deepResult.analysis?.muster?.length > 0 && (
                  <div className="space-y-2">
                    {deepResult.analysis.muster.map((m, i) => (
                      <div key={i} className="bg-slate-50 rounded-lg border border-slate-200 p-3">
                        <span className={`text-[10px] font-semibold uppercase px-1.5 py-0.5 rounded ${
                          m.staerke === 'stark' ? 'bg-emerald-100 text-emerald-700' :
                          m.staerke === 'moderat' ? 'bg-amber-100 text-amber-700' : 'bg-slate-200 text-slate-500'
                        }`}>{m.staerke}</span>
                        <p className="text-sm text-slate-700 mt-1.5 mb-1">{m.beschreibung}</p>
                        {m.evidenz && <p className="text-xs text-slate-400 font-mono">{m.evidenz}</p>}
                      </div>
                    ))}
                  </div>
                )}
                {deepResult.analysis?.top_empfehlungen?.length > 0 && (
                  <div className="space-y-2">
                    {deepResult.analysis.top_empfehlungen.map((e, i) => (
                      <div key={i} className="bg-emerald-50 border border-emerald-200 rounded-lg p-3">
                        <p className="text-sm font-semibold text-emerald-800">{e.titel}</p>
                        <p className="text-xs text-emerald-700 mt-0.5">{e.beschreibung}</p>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}

            {!deepResult && deepStatus !== 'running' && (
              <p className="text-xs text-slate-400 flex items-center gap-1.5"><Moon className="w-3.5 h-3.5" /> Noch nicht gestartet.</p>
            )}
          </div>
        </div>
      )}

      {activeTab === 'berater' && (() => {
        const goalIcons = {
          performance: <Zap className="w-4 h-4" />, muscleBuild: <Dumbbell className="w-4 h-4" />,
          recovery: <Activity className="w-4 h-4" />, immune: <HeartPulse className="w-4 h-4" />,
          sleep: <Moon className="w-4 h-4" />, apoB: <Droplets className="w-4 h-4" />, weightLoss: <Scale className="w-4 h-4" />,
          foodQuality: <Utensils className="w-4 h-4" />,
        };
        return (
        <div className="space-y-4">
          <div className="glass rounded-3xl p-6 shadow-xl">
            <div className="flex items-center justify-between flex-wrap gap-3">
              <div>
                <h2 className="text-xl font-bold text-slate-800 flex items-center gap-2 mb-1">
                  <Stethoscope className="w-5 h-5 text-teal-500" /> Ernährungsberater
                </h2>
                <p className="text-sm text-slate-400">Bewertet deine Ernährung gegen Performance (FTP/VO2max), Muskelaufbau, Regeneration, Immunsystem, Schlaf, ApoB und dein Gewichtsziel.</p>
              </div>
              <button onClick={runAdvisor} disabled={advisorStatus === 'running'}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-teal-500 hover:bg-teal-600 disabled:opacity-50 text-white text-sm font-medium rounded-lg transition-colors flex-shrink-0">
                {advisorStatus === 'running' ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <RefreshCw className="w-3.5 h-3.5" />}
                {advisorStatus === 'running' ? 'Bewerte…' : 'Jetzt bewerten'}
              </button>
            </div>
            {advisorMeta?.generatedAt && (
              <p className="text-xs text-slate-400 mt-3">
                Letzte Bewertung: {new Date(advisorMeta.generatedAt).toLocaleString('de-DE', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })}
                {' · '}{advisorMeta.trigger === 'weekly' ? 'automatisch (wöchentlich)' : 'manuell'}
              </p>
            )}
          </div>

          {advisorError && (
            <div className="bg-red-50 border border-red-200 rounded-lg p-3 text-red-600 text-sm">{advisorError}</div>
          )}

          {advisorLoadingInitial && !advisorResult && (
            <div className="flex items-center gap-2 text-slate-400 text-sm py-6 justify-center">
              <Loader2 className="w-4 h-4 animate-spin" /> Lade letzte Bewertung…
            </div>
          )}

          {!advisorResult && !advisorLoadingInitial && advisorStatus !== 'running' && (
            <div className="glass rounded-3xl p-6 shadow-xl text-center text-sm text-slate-400">
              Noch keine Bewertung vorhanden — auf "Jetzt bewerten" klicken oder auf den automatischen wöchentlichen Lauf (montags) warten.
            </div>
          )}

          {advisorResult && !advisorResult.goals && (
            <div className="glass rounded-3xl p-6 shadow-xl text-sm text-slate-600">{advisorResult.summary}</div>
          )}

          {advisorResult?.goals && (
            <>
              <div className="glass rounded-3xl p-5 shadow-xl">
                <p className="text-sm text-slate-700">{advisorResult.summary}</p>
                {advisorResult.conflicts && (
                  <div className="mt-3 flex items-start gap-2 bg-amber-50 border border-amber-200 rounded-lg p-3 text-xs text-amber-700">
                    <Info className="w-3.5 h-3.5 flex-shrink-0 mt-0.5" />
                    <span>{advisorResult.conflicts}</span>
                  </div>
                )}
              </div>

              {advisorResult.topPriorities?.length > 0 && (
                <div className="glass rounded-3xl p-5 shadow-xl">
                  <h3 className="text-sm font-bold text-slate-700 mb-3 flex items-center gap-2"><Sparkles className="w-4 h-4 text-teal-500" /> Top-Prioritäten diese Woche</h3>
                  <div className="space-y-2">
                    {advisorResult.topPriorities.map((p, i) => (
                      <div key={i} className="flex items-start gap-2.5 bg-teal-50 border border-teal-200 rounded-lg p-3 text-sm text-teal-800">
                        <span className="font-bold text-teal-500">{i + 1}.</span>
                        <span>{p}</span>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              <div className="grid sm:grid-cols-2 gap-3">
                {ADVISOR_GOALS.map(g => {
                  const goal = advisorResult.goals[g.key];
                  if (!goal) return null;
                  const tone = advisorStatusTone(goal.status);
                  return (
                    <div key={g.key} className={`rounded-2xl p-4 border ${tone.bg}`}>
                      <div className="flex items-center justify-between mb-2">
                        <span className="flex items-center gap-1.5 text-sm font-semibold text-slate-700">{goalIcons[g.key]} {g.label}</span>
                        <span className={`text-[10px] font-semibold uppercase px-2 py-0.5 rounded-full ${tone.badge}`}>{goal.status}</span>
                      </div>
                      <p className={`text-xs ${tone.text} mb-2`}>{goal.assessment}</p>
                      {goal.actions?.length > 0 && (
                        <ul className="space-y-1">
                          {goal.actions.map((a, i) => (
                            <li key={i} className="text-xs text-slate-600 flex items-start gap-1.5">
                              <span className="text-slate-400 mt-0.5">→</span><span>{a}</span>
                            </li>
                          ))}
                        </ul>
                      )}
                    </div>
                  );
                })}
              </div>
            </>
          )}
        </div>
        );
      })()}

      {/* ════════════════════════════════════════════════════════════════════════ */}
      {/* MEAL SUGGESTIONS MODAL                                                    */}
      {/* ════════════════════════════════════════════════════════════════════════ */}
      {showMealsModal && (
        <div className="fixed inset-0 bg-black/50 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4 z-50">
          <div className="bg-white rounded-t-3xl sm:rounded-3xl shadow-2xl w-full sm:max-w-lg max-h-[90vh] overflow-y-auto">
            {/* Header */}
            <div className="sticky top-0 bg-gradient-to-r from-violet-500 to-purple-600 text-white p-5 rounded-t-3xl flex items-center justify-between">
              <div>
                <h2 className="text-lg font-bold flex items-center gap-2"><Sparkles className="w-5 h-5" /> Mahlzeit-Vorschläge</h2>
                <p className="text-xs text-white/70 mt-0.5">5 Gerichte für deine verbleibenden Makros</p>
              </div>
              <button onClick={() => setShowMealsModal(false)} className="p-2 hover:bg-white/20 rounded-full transition-colors">
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-5 space-y-3">
              {/* Loading */}
              {loadingMeals && (
                <div className="flex flex-col items-center justify-center py-12 gap-3 text-slate-400">
                  <Loader2 className="w-8 h-8 animate-spin text-violet-500" />
                  <p className="text-sm">KI erstellt Vorschläge…</p>
                </div>
              )}

              {/* Error */}
              {mealsError && (
                <div className="bg-red-50 border border-red-200 rounded-xl p-4 text-sm text-red-700">
                  ⚠ {mealsError}
                </div>
              )}

              {/* Suggestions */}
              {mealSuggestions && mealSuggestions.map((meal, i) => (
                <div key={i} className="border border-slate-200 rounded-2xl p-4 hover:border-violet-300 hover:bg-violet-50/30 transition-all">
                  <div className="flex items-start gap-3">
                    <span className="text-2xl flex-shrink-0 mt-0.5">{meal.emoji}</span>
                    <div className="flex-1 min-w-0">
                      <p className="font-bold text-slate-800 text-sm leading-tight">{meal.name}</p>
                      <p className="text-xs text-slate-500 mt-0.5 leading-snug">{meal.description}</p>
                      {/* Ingredients with quantities */}
                      {meal.ingredients && (
                        <p className="text-xs text-slate-400 mt-1.5 leading-snug">
                          📦 {meal.ingredients}
                        </p>
                      )}
                      {/* Macro chips */}
                      <div className="flex flex-wrap gap-1.5 mt-2.5">
                        <span className="bg-orange-100 text-orange-700 text-xs font-bold px-2 py-0.5 rounded-full">{Math.round(meal.kcal)} kcal</span>
                        <span className="bg-blue-100 text-blue-700 text-xs font-semibold px-2 py-0.5 rounded-full">P {Math.round(meal.protein)}g</span>
                        <span className="bg-amber-100 text-amber-700 text-xs font-semibold px-2 py-0.5 rounded-full">K {Math.round(meal.carbs)}g</span>
                        <span className="bg-purple-100 text-purple-700 text-xs font-semibold px-2 py-0.5 rounded-full">F {Math.round(meal.fat)}g</span>
                        {meal.fiber > 0 && <span className="bg-green-100 text-green-700 text-xs font-semibold px-2 py-0.5 rounded-full">B {Math.round(meal.fiber)}g</span>}
                      </div>
                    </div>
                  </div>
                </div>
              ))}

              {/* Refresh button */}
              {mealSuggestions && !loadingMeals && (
                <button
                  onClick={() => {
                    const todayMeals = history[todayKey] || [];
                    const eaten = todayMeals.reduce((s, m) => ({
                      kcal: s.kcal + (m.kcal || 0), protein: s.protein + (m.protein || 0),
                      carbs: s.carbs + (m.carbs || 0), fat: s.fat + (m.fat || 0), fiber: s.fiber + (m.fiber || 0),
                    }), { kcal: 0, protein: 0, carbs: 0, fat: 0, fiber: 0 });
                    suggestMeals(
                      Math.max(0, effectiveTodayGoal - eaten.kcal),
                      { protein: Math.max(0, macroGoalGrams.protein - eaten.protein), carbs: Math.max(0, macroGoalGrams.carbs - eaten.carbs), fat: Math.max(0, macroGoalGrams.fat - eaten.fat), fiber: Math.max(0, macroGoalGrams.fiber - eaten.fiber) }
                    );
                  }}
                  className="w-full py-3 rounded-xl border-2 border-violet-200 text-violet-600 font-semibold text-sm hover:bg-violet-50 transition-colors flex items-center justify-center gap-2"
                >
                  <RefreshCw className="w-4 h-4" /> Neue Vorschläge
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {/* ════════════════════════════════════════════════════════════════════════ */}
      {/* FOOD-PHOTO FREIGABE-MODAL – KI-Schätzung muss bestätigt werden           */}
      {/* ════════════════════════════════════════════════════════════════════════ */}
      {pendingFoodAnalysis && (
        <div className="fixed inset-0 bg-black/50 backdrop-blur-sm flex items-center justify-center p-4 z-50">
          <div className="bg-white rounded-3xl shadow-2xl max-w-md w-full max-h-[90vh] overflow-y-auto">
            <div className="sticky top-0 bg-gradient-to-r from-violet-500 to-purple-500 text-white p-5 rounded-t-3xl flex items-center justify-between z-10">
              <div className="flex items-center gap-3">
                <Camera className="w-6 h-6" />
                <h2 className="text-lg font-bold">KI-Schätzung prüfen</h2>
              </div>
              <button onClick={() => setPendingFoodAnalysis(null)} className="p-1 hover:bg-white/20 rounded-lg transition-colors">
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-5">
              {/* Foto + Name */}
              <div className="flex gap-3 mb-4">
                <img src={pendingFoodAnalysis.photo} alt="Essens-Foto" className="w-20 h-20 rounded-xl object-cover border border-slate-200 flex-shrink-0" />
                <div className="min-w-0">
                  <p className="font-bold text-slate-800 leading-tight">{pendingFoodAnalysis.name}</p>
                  <p className="text-2xl font-bold text-emerald-600 mono mt-1">{Math.round(pendingFoodAnalysis.kcal)} kcal</p>
                  {pendingFoodAnalysis.healthScore != null && (
                    <p className="text-xs text-slate-400 mt-0.5">Health Score: {pendingFoodAnalysis.healthScore}/6</p>
                  )}
                </div>
              </div>

              {/* Makros */}
              <div className="grid grid-cols-4 gap-2 mb-4">
                {[
                  { label: 'Protein', val: pendingFoodAnalysis.protein, color: 'text-blue-600 bg-blue-50' },
                  { label: 'Carbs',   val: pendingFoodAnalysis.carbs,   color: 'text-amber-600 bg-amber-50' },
                  { label: 'Fett',    val: pendingFoodAnalysis.fat,     color: 'text-purple-600 bg-purple-50' },
                  { label: 'Faser',   val: pendingFoodAnalysis.fiber,   color: 'text-green-600 bg-green-50' },
                ].map(m => (
                  <div key={m.label} className={`rounded-xl p-2 text-center ${m.color.split(' ')[1]}`}>
                    <p className={`text-sm font-bold mono ${m.color.split(' ')[0]}`}>{Math.round(m.val || 0)}g</p>
                    <p className="text-[10px] text-slate-500">{m.label}</p>
                  </div>
                ))}
              </div>

              {/* Bestandteile */}
              {pendingFoodAnalysis.components?.length > 0 && (
                <div className="mb-4">
                  <p className="text-xs font-bold text-slate-400 uppercase tracking-wide mb-1.5">Erkannte Bestandteile</p>
                  <div className="space-y-1">
                    {pendingFoodAnalysis.components.map((c, i) => (
                      <div key={i} className="flex justify-between text-xs bg-slate-50 rounded-lg px-3 py-1.5">
                        <span className="text-slate-700">{c.name}{c.amount ? ` · ${c.amount}` : ''}</span>
                        <span className="flex items-center gap-1.5 flex-shrink-0 ml-2">
                          <SiboBadge score={c.siboScore} reason={c.siboReason} />
                          <span className="text-slate-500 mono">{Math.round(c.kcal || 0)} kcal</span>
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* Mikronährstoffe (nur mit Wert) */}
              {pendingFoodAnalysis.micronutrients && (() => {
                const micros = MICRO_TARGETS
                  .map(t => ({ ...t, val: pendingFoodAnalysis.micronutrients[t.key] }))
                  .filter(t => t.val > 0);
                if (micros.length === 0) return null;
                return (
                  <div className="mb-4">
                    <p className="text-xs font-bold text-slate-400 uppercase tracking-wide mb-1.5">Mikronährstoffe (geschätzt)</p>
                    <div className="grid grid-cols-3 gap-1.5">
                      {micros.map(t => (
                        <div key={t.key} className="bg-slate-50 rounded-lg px-2 py-1.5 text-center">
                          <p className="text-xs font-semibold text-slate-700 mono">{t.emoji} {t.val}{t.unit}</p>
                          <p className="text-[9px] text-slate-400">{t.label}</p>
                        </div>
                      ))}
                    </div>
                  </div>
                );
              })()}

              {/* Annahmen der KI */}
              {pendingFoodAnalysis.assumptions?.length > 0 && (
                <div className="mb-4 bg-amber-50 border border-amber-200 rounded-xl p-3">
                  <p className="text-xs font-bold text-amber-700 mb-1">⚠ Annahmen der KI</p>
                  {pendingFoodAnalysis.assumptions.map((a, i) => (
                    <p key={i} className="text-xs text-amber-800 leading-relaxed">· {a}</p>
                  ))}
                </div>
              )}

              {/* Freigabe */}
              <div className="flex gap-2">
                <button
                  onClick={() => setPendingFoodAnalysis(null)}
                  className="flex-1 py-3 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-600 text-sm font-semibold transition-colors"
                >
                  Verwerfen
                </button>
                <button
                  onClick={approveFoodAnalysis}
                  className="flex-1 py-3 rounded-xl bg-gradient-to-r from-emerald-500 to-teal-500 hover:from-emerald-600 hover:to-teal-600 text-white text-sm font-semibold transition-all shadow-md flex items-center justify-center gap-1.5"
                >
                  <Check className="w-4 h-4" /> Übernehmen
                </button>
              </div>
              <p className="text-[10px] text-slate-400 text-center mt-2">
                Werte sind KI-Schätzungen vom Foto. Nach Übernahme wie gewohnt löschbar.
              </p>
            </div>
          </div>
        </div>
      )}

      {/* ════════════════════════════════════════════════════════════════════════ */}
      {/* BODY MEASUREMENT MODAL                                                   */}
      {/* ════════════════════════════════════════════════════════════════════════ */}
      {showBodyModal && (
        <div className="fixed inset-0 bg-black/50 backdrop-blur-sm flex items-center justify-center p-4 z-50">
          <div className="bg-white rounded-3xl shadow-2xl max-w-md w-full max-h-[90vh] overflow-y-auto">
            <div className="sticky top-0 bg-gradient-to-r from-violet-500 to-purple-500 text-white p-5 rounded-t-3xl flex items-center justify-between">
              <div className="flex items-center gap-3">
                <Scale className="w-6 h-6" />
                <h2 className="text-lg font-bold">Messung hinzufügen</h2>
              </div>
              <button onClick={() => { setShowBodyModal(false); setBodyScreenshotPreview(null); }} className="p-2 hover:bg-white/20 rounded-lg transition">
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-5 space-y-4">
              {/* Mode toggle */}
              <div className="flex gap-2 bg-slate-100 rounded-xl p-1">
                {[{ key: 'screenshot', label: 'Screenshot', icon: <Upload className="w-4 h-4" /> }, { key: 'manual', label: 'Manuell', icon: <Settings className="w-4 h-4" /> }].map(m => (
                  <button
                    key={m.key}
                    onClick={() => setBodyInputMode(m.key)}
                    className={`flex-1 py-2 rounded-lg text-sm font-semibold flex items-center justify-center gap-2 transition-all ${bodyInputMode === m.key ? 'bg-white shadow text-violet-700' : 'text-slate-500'}`}
                  >
                    {m.icon} {m.label}
                  </button>
                ))}
              </div>

              {/* Date */}
              <div>
                <label className="block text-sm font-semibold text-slate-700 mb-1">Datum</label>
                <input
                  type="date"
                  value={bodyDraft.date}
                  max={toDateKey(new Date())}
                  onChange={(e) => setBodyDraft({ ...bodyDraft, date: e.target.value })}
                  className="w-full px-4 py-2.5 rounded-xl border-2 border-slate-200 focus:border-violet-400 focus:outline-none text-sm"
                />
              </div>

              {/* Screenshot mode */}
              {bodyInputMode === 'screenshot' && (
                <div>
                  <input
                    ref={bodyFileRef}
                    type="file"
                    accept="image/*"
                    className="hidden"
                    onChange={(e) => handleBodyScreenshot(e.target.files?.[0])}
                  />
                  <button
                    onClick={() => bodyFileRef.current?.click()}
                    disabled={loadingBody}
                    className="w-full py-3 border-2 border-dashed border-violet-300 rounded-xl text-violet-600 text-sm font-semibold hover:bg-violet-50 transition flex items-center justify-center gap-2"
                  >
                    {loadingBody ? <><Loader2 className="w-4 h-4 animate-spin" /> Lese Werte aus...</> : <><Upload className="w-4 h-4" /> Screenshot hochladen</>}
                  </button>
                  {bodyScreenshotPreview && (
                    <img src={bodyScreenshotPreview} alt="Preview" className="mt-2 rounded-xl w-full max-h-40 object-contain bg-slate-50" />
                  )}
                  {bodyScreenshotPreview && (
                    <p className="text-xs text-slate-400 text-center mt-1">Ausgelesene Werte – bitte prüfen und ggf. korrigieren:</p>
                  )}
                </div>
              )}

              {/* Fields */}
              <div className="grid grid-cols-2 gap-3">
                {[
                  { key: 'weight',       label: 'Gewicht',     unit: 'kg',  placeholder: '75.5' },
                  { key: 'fatPct',       label: 'Körperfett',  unit: '%',   placeholder: '20.0' },
                  { key: 'musclePct',    label: 'Muskelmasse', unit: '%',   placeholder: '38.0' },
                  { key: 'visceralFat',  label: 'Viszerales Fett', unit: '', placeholder: '8'  },
                  { key: 'muscleMassKg', label: 'Muskeln',     unit: 'kg',  placeholder: '28.5' },
                  { key: 'bmi',          label: 'BMI',         unit: '',    placeholder: '23.4' },
                ].map(f => (
                  <div key={f.key}>
                    <label className="block text-xs font-semibold text-slate-600 mb-1">{f.label} {f.unit && <span className="font-normal text-slate-400">({f.unit})</span>}</label>
                    <input
                      type="number"
                      step="0.1"
                      value={bodyDraft[f.key]}
                      onChange={(e) => setBodyDraft({ ...bodyDraft, [f.key]: e.target.value })}
                      placeholder={f.placeholder}
                      className="w-full px-3 py-2 rounded-xl border-2 border-slate-200 focus:border-violet-400 focus:outline-none text-sm"
                    />
                  </div>
                ))}
              </div>

              <button
                onClick={addBodyMeasurement}
                className="w-full py-3 rounded-xl bg-gradient-to-r from-violet-500 to-purple-500 hover:from-violet-600 hover:to-purple-600 text-white font-bold text-sm shadow-lg transition"
              >
                Messung speichern
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ════════════════════════════════════════════════════════════════════════ */}
      {/* BODY GOALS MODAL                                                         */}
      {/* ════════════════════════════════════════════════════════════════════════ */}
      {showBodyGoalsModal && (
        <div className="fixed inset-0 bg-black/50 backdrop-blur-sm flex items-center justify-center p-4 z-50">
          <div className="bg-white rounded-3xl shadow-2xl max-w-sm w-full">
            <div className="bg-gradient-to-r from-emerald-500 to-teal-500 text-white p-5 rounded-t-3xl flex items-center justify-between">
              <div className="flex items-center gap-3">
                <Target className="w-6 h-6" />
                <h2 className="text-lg font-bold">Zielwerte</h2>
              </div>
              <button onClick={() => setShowBodyGoalsModal(false)} className="p-2 hover:bg-white/20 rounded-lg transition">
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-5 space-y-4">
              {[
                { key: 'weight',      label: 'Zielgewicht',         unit: 'kg', placeholder: '72.0' },
                { key: 'fatPct',      label: 'Ziel-Körperfettanteil', unit: '%', placeholder: '18.0' },
                { key: 'musclePct',   label: 'Ziel-Muskelmasse',    unit: '%', placeholder: '40.0' },
                { key: 'visceralFat', label: 'Ziel-Viszerales Fett', unit: '',  placeholder: '6'   },
              ].map(f => (
                <div key={f.key}>
                  <label className="block text-sm font-semibold text-slate-700 mb-1">{f.label} {f.unit && <span className="font-normal text-slate-400">({f.unit})</span>}</label>
                  <input
                    type="number"
                    step="0.1"
                    value={bodyGoalsDraft[f.key]}
                    onChange={(e) => setBodyGoalsDraft({ ...bodyGoalsDraft, [f.key]: e.target.value })}
                    placeholder={f.placeholder}
                    className="w-full px-4 py-2.5 rounded-xl border-2 border-slate-200 focus:border-emerald-400 focus:outline-none"
                  />
                </div>
              ))}

              <div className="flex gap-3">
                <button
                  onClick={() => setShowBodyGoalsModal(false)}
                  className="flex-1 py-3 rounded-xl border-2 border-slate-200 text-slate-600 font-semibold hover:bg-slate-50 transition text-sm"
                >
                  Abbrechen
                </button>
                <button
                  onClick={() => {
                    saveBodyGoalsData({
                      weight:      bodyGoalsDraft.weight      ? parseFloat(bodyGoalsDraft.weight)      : null,
                      fatPct:      bodyGoalsDraft.fatPct      ? parseFloat(bodyGoalsDraft.fatPct)      : null,
                      musclePct:   bodyGoalsDraft.musclePct   ? parseFloat(bodyGoalsDraft.musclePct)   : null,
                      visceralFat: bodyGoalsDraft.visceralFat ? parseFloat(bodyGoalsDraft.visceralFat) : null,
                    });
                    setShowBodyGoalsModal(false);
                  }}
                  className="flex-1 py-3 rounded-xl bg-gradient-to-r from-emerald-500 to-teal-500 hover:from-emerald-600 hover:to-teal-600 text-white font-bold shadow-lg transition text-sm"
                >
                  Speichern
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ── Regel-Einstellungen ── */}
      {showRulesSettings && rulesDraft && (
        <div className="fixed inset-0 bg-black/50 backdrop-blur-sm flex items-center justify-center p-4 z-50">
          <div className="bg-white rounded-3xl shadow-2xl max-w-lg w-full max-h-[90vh] overflow-y-auto">
            <div className="bg-gradient-to-r from-slate-700 to-slate-800 text-white p-5 rounded-t-3xl flex items-center justify-between sticky top-0 z-10">
              <div className="flex items-center gap-3">
                <Settings className="w-6 h-6" />
                <h2 className="text-lg font-bold">Regel-Einstellungen</h2>
              </div>
              <button onClick={() => { setShowRulesSettings(false); setRulesErrors([]); setRulesWarnings([]); }} className="p-2 hover:bg-white/20 rounded-lg transition">
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-5 space-y-6">
              <p className="text-xs text-slate-400">
                Alle Werte, die Kalorienziel, Strava-Korrektur, Makros und Carb-Schedule steuern. Nach dem
                Speichern werden sie überall (Tag/Woche/Monat/Rad/KI-Coach) angewendet.
              </p>

              {/* Kalorienziel */}
              <div>
                <h3 className="text-sm font-bold text-slate-700 mb-3">Kalorienziel</h3>
                <div className="grid grid-cols-3 gap-3">
                  {[
                    { key: 'bmrBase',          label: 'Grundumsatz' },
                    { key: 'neatBase',         label: 'NEAT' },
                    { key: 'referenceDeficit', label: 'Tagesdefizit' },
                  ].map(f => (
                    <div key={f.key}>
                      <label className="block text-xs font-medium text-slate-500 mb-1">{f.label} <span className="text-slate-300">kcal</span></label>
                      <input
                        type="number"
                        value={rulesDraft[f.key]}
                        onChange={(e) => setRulesDraft(withDerivedKcal({ ...rulesDraft, [f.key]: parseInt(e.target.value) || 0 }))}
                        className="w-full px-3 py-2 rounded-lg border-2 border-slate-200 focus:border-slate-400 focus:outline-none text-sm"
                      />
                    </div>
                  ))}
                </div>
                <div className="mt-3 rounded-xl bg-slate-50 border border-slate-200 px-3 py-2 text-xs text-slate-600 space-y-0.5">
                  <p>Erhaltung ohne Sport: {rulesDraft.bmrBase} + {rulesDraft.neatBase} = <b>{rulesDraft.maintenanceBase} kcal</b></p>
                  <p>Tagesziel ohne Sport: {rulesDraft.maintenanceBase} − {rulesDraft.referenceDeficit} = <b>{rulesDraft.kcalRestBase} kcal</b> (+ Sportkalorien)</p>
                  <p className="text-slate-400">Der Gewichts-Monitor in der Übersicht prüft, ob das Gewicht damit leicht sinkt, und warnt bei zu schnellem Verlust (RED-S).</p>
                </div>
              </div>

              {/* Strava-Korrektur */}
              <div>
                <h3 className="text-sm font-bold text-slate-700 mb-3">Strava-Korrektur</h3>
                <p className="text-xs text-slate-400 mb-3">Liegt ein kJ-Wert vor (Power-Meter-Ride), wird dieser immer 1:1 ohne Abzug angesetzt. Krafttraining zählt immer mit dem vollen Strava-Wert. Für alle übrigen Einheiten greift der pauschale Abzug.</p>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-medium text-slate-500 mb-1">Pauschal-Abzug <span className="text-slate-300">%</span></label>
                    <input
                      type="number"
                      value={rulesDraft.stravaDeflation}
                      onChange={(e) => setRulesDraft({ ...rulesDraft, stravaDeflation: parseInt(e.target.value) || 0 })}
                      className="w-full px-3 py-2 rounded-lg border-2 border-slate-200 focus:border-slate-400 focus:outline-none text-sm"
                    />
                  </div>
                </div>
              </div>

              {/* Makroziele */}
              <div>
                <h3 className="text-sm font-bold text-slate-700 mb-3">Makroziele (g/Tag)</h3>
                {[
                  { key: 'macroRest',  label: 'Ruhetag/Gehen' },
                  { key: 'macroTrain', label: 'Krafttraining (ohne Cardio)' },
                  { key: 'macroCardio',     label: 'Cardio-Tag (Laufen/Rad, ≤60min)' },
                  { key: 'macroCardioLong', label: 'Cardio-Einheit >60min' },
                  { key: 'macroCycle', label: 'VO2max-Rad (unabhängig von Dauer)' },
                ].map(group => (
                  <div key={group.key} className="mb-3">
                    <p className="text-xs font-medium text-slate-500 mb-1">{group.label}</p>
                    <div className="grid grid-cols-3 gap-2">
                      {['protein', 'carbs', 'fat'].map(m => (
                        <div key={m}>
                          <input
                            type="number"
                            value={rulesDraft[group.key][m]}
                            onChange={(e) => setRulesDraft({
                              ...rulesDraft,
                              [group.key]: { ...rulesDraft[group.key], [m]: parseInt(e.target.value) || 0 },
                            })}
                            className="w-full px-2 py-1.5 rounded-lg border-2 border-slate-200 focus:border-slate-400 focus:outline-none text-sm text-center"
                          />
                          <p className="text-[10px] text-slate-400 text-center mt-0.5">
                            {m === 'protein' ? 'Protein' : m === 'carbs' ? 'Carbs' : 'Fett'}
                          </p>
                        </div>
                      ))}
                    </div>
                  </div>
                ))}
                <div>
                  <label className="block text-xs font-medium text-slate-500 mb-1">Ballaststoffe-Ziel <span className="text-slate-300">g</span></label>
                  <input
                    type="number"
                    value={rulesDraft.fiberGoal}
                    onChange={(e) => setRulesDraft({ ...rulesDraft, fiberGoal: parseInt(e.target.value) || 0 })}
                    className="w-full px-3 py-2 rounded-lg border-2 border-slate-200 focus:border-slate-400 focus:outline-none text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-500 mb-1">davon löslich, mind. <span className="text-slate-300">g</span></label>
                  <input
                    type="number"
                    value={rulesDraft.fiberSolubleGoal}
                    onChange={(e) => setRulesDraft({ ...rulesDraft, fiberSolubleGoal: parseInt(e.target.value) || 0 })}
                    className="w-full px-3 py-2 rounded-lg border-2 border-slate-200 focus:border-slate-400 focus:outline-none text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-500 mb-1">Gesättigte Fettsäuren – Tagesgrenze <span className="text-slate-300">g</span></label>
                  <input
                    type="number"
                    value={rulesDraft.satFatGoal}
                    onChange={(e) => setRulesDraft({ ...rulesDraft, satFatGoal: parseInt(e.target.value) || 0 })}
                    className="w-full px-3 py-2 rounded-lg border-2 border-slate-200 focus:border-slate-400 focus:outline-none text-sm"
                  />
                </div>
              </div>

              {/* Carb-Schedule */}
              <div>
                <h3 className="text-sm font-bold text-slate-700 mb-3">Carb-Schedule Radeinheiten (g/h)</h3>
                <div className="grid grid-cols-2 gap-3">
                  {[
                    { key: 'carbHour1',     label: '1. Stunde' },
                    { key: 'carbHour2',     label: '2. Stunde' },
                    { key: 'carbHour3plus', label: 'ab 3. Stunde' },
                    { key: 'carbIntense',   label: 'Sehr intensiv (Z4–Z6)' },
                  ].map(f => (
                    <div key={f.key}>
                      <label className="block text-xs font-medium text-slate-500 mb-1">{f.label} <span className="text-slate-300">g/h</span></label>
                      <input
                        type="number"
                        value={rulesDraft[f.key]}
                        onChange={(e) => setRulesDraft({ ...rulesDraft, [f.key]: parseInt(e.target.value) || 0 })}
                        className="w-full px-3 py-2 rounded-lg border-2 border-slate-200 focus:border-slate-400 focus:outline-none text-sm"
                      />
                    </div>
                  ))}
                </div>
              </div>

              {rulesErrors.length > 0 && (
                <div className="bg-rose-50 border border-rose-200 rounded-xl p-4">
                  <p className="text-sm font-bold text-rose-700 mb-2 flex items-center gap-1.5">
                    <X className="w-4 h-4" /> Inkonsistenzen gefunden – bitte beheben
                  </p>
                  <ul className="space-y-1.5">
                    {rulesErrors.map((e, i) => (
                      <li key={i} className="text-xs text-rose-600 leading-relaxed">• {e}</li>
                    ))}
                  </ul>
                  <p className="text-xs text-rose-400 mt-2">Die Speicherung wird erst wirksam, wenn alle Punkte behoben sind.</p>
                </div>
              )}

              {rulesWarnings.length > 0 && (
                <div className="bg-amber-50 border border-amber-200 rounded-xl p-4">
                  <p className="text-sm font-bold text-amber-700 mb-2 flex items-center gap-1.5">
                    <Check className="w-4 h-4" /> Gespeichert – KI-Hinweise zur Beachtung
                  </p>
                  <ul className="space-y-1.5">
                    {rulesWarnings.map((w, i) => (
                      <li key={i} className="text-xs text-amber-600 leading-relaxed">• {w}</li>
                    ))}
                  </ul>
                  <p className="text-xs text-amber-400 mt-2">Beratende Hinweise – die Regeln wurden trotzdem übernommen.</p>
                </div>
              )}

              <div className="flex gap-3 pt-2">
                <button
                  onClick={() => { setRulesDraft({ ...DEFAULT_RULES }); setRulesErrors([]); setRulesWarnings([]); }}
                  disabled={validatingRules}
                  className="flex-1 py-3 rounded-xl border-2 border-slate-200 text-slate-600 font-semibold hover:bg-slate-50 transition text-sm disabled:opacity-50"
                >
                  Zurücksetzen
                </button>
                <button
                  onClick={() => validateAndSaveRules(rulesDraft)}
                  disabled={validatingRules}
                  className="flex-1 py-3 rounded-xl bg-gradient-to-r from-slate-700 to-slate-800 hover:from-slate-800 hover:to-slate-900 text-white font-bold shadow-lg transition text-sm disabled:opacity-60 flex items-center justify-center gap-2"
                >
                  {validatingRules
                    ? <><Loader2 className="w-4 h-4 animate-spin" /> Prüfe auf Inkonsistenzen…</>
                    : 'Prüfen & Speichern'
                  }
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ════════════════════════════════════════════════════════════════════════ */}
      {/* CALCULATOR MODAL                                                         */}
      {/* ════════════════════════════════════════════════════════════════════════ */}
      {showCalculator && (
        <div className="fixed inset-0 bg-black/50 backdrop-blur-sm flex items-center justify-center p-4 z-50">
          <div className="bg-white rounded-3xl shadow-2xl max-w-xl w-full max-h-[90vh] overflow-y-auto">
            <div className="sticky top-0 bg-gradient-to-r from-blue-500 to-indigo-500 text-white p-5 rounded-t-3xl flex items-center justify-between">
              <div className="flex items-center gap-3">
                <Calculator className="w-7 h-7" />
                <h2 className="text-xl font-bold">Kalorienziel berechnen</h2>
              </div>
              <button
                onClick={() => { setShowCalculator(false); setCalculatedGoal(null); }}
                className="p-2 hover:bg-white/20 rounded-lg transition"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-5">
              {!calculatedGoal ? (
                <div className="space-y-4">
                  <div>
                    <label className="block text-sm font-semibold text-slate-700 mb-2">Geschlecht</label>
                    <div className="grid grid-cols-2 gap-3">
                      {[{ v: 'male', l: 'Männlich' }, { v: 'female', l: 'Weiblich' }].map(g => (
                        <button
                          key={g.v}
                          onClick={() => setCalculatorData({ ...calculatorData, gender: g.v })}
                          className={`p-3 rounded-xl border-2 font-medium transition ${
                            calculatorData.gender === g.v ? 'border-blue-500 bg-blue-50 text-blue-700' : 'border-slate-200 hover:border-slate-300'
                          }`}
                        >
                          {g.l}
                        </button>
                      ))}
                    </div>
                  </div>

                  {[
                    { key: 'age',    label: 'Alter (Jahre)', placeholder: 'z.B. 30'  },
                    { key: 'weight', label: 'Gewicht (kg)',  placeholder: 'z.B. 75'  },
                    { key: 'height', label: 'Größe (cm)',    placeholder: 'z.B. 175' },
                  ].map(f => (
                    <div key={f.key}>
                      <label className="block text-sm font-semibold text-slate-700 mb-1">{f.label}</label>
                      <input
                        type="number"
                        value={calculatorData[f.key]}
                        onChange={(e) => setCalculatorData({ ...calculatorData, [f.key]: e.target.value })}
                        placeholder={f.placeholder}
                        className="w-full px-4 py-3 rounded-xl border-2 border-slate-200 focus:border-blue-500 focus:outline-none"
                      />
                    </div>
                  ))}

                  <div>
                    <label className="block text-sm font-semibold text-slate-700 mb-1">Aktivitätslevel</label>
                    <select
                      value={calculatorData.activity}
                      onChange={(e) => setCalculatorData({ ...calculatorData, activity: e.target.value })}
                      className="w-full px-4 py-3 rounded-xl border-2 border-slate-200 focus:border-blue-500 focus:outline-none"
                    >
                      <option value="1.2">Wenig/kein Sport</option>
                      <option value="1.375">Leichter Sport (1–3 Tage/Woche)</option>
                      <option value="1.55">Moderater Sport (3–5 Tage/Woche)</option>
                      <option value="1.725">Intensiver Sport (6–7 Tage/Woche)</option>
                      <option value="1.9">Sehr intensiver Sport (2× täglich)</option>
                    </select>
                  </div>

                  <div>
                    <label className="block text-sm font-semibold text-slate-700 mb-1">Dein Ziel</label>
                    <div className="grid grid-cols-3 gap-2">
                      {[{ v: 'lose', l: 'Abnehmen' }, { v: 'maintain', l: 'Halten' }, { v: 'gain', l: 'Zunehmen' }].map(g => (
                        <button
                          key={g.v}
                          onClick={() => setCalculatorData({ ...calculatorData, goal: g.v })}
                          className={`p-3 rounded-xl border-2 font-medium text-sm transition ${
                            calculatorData.goal === g.v ? 'border-blue-500 bg-blue-50 text-blue-700' : 'border-slate-200 hover:border-slate-300'
                          }`}
                        >
                          {g.l}
                        </button>
                      ))}
                    </div>
                  </div>

                  <button
                    onClick={calculateCalorieGoal}
                    className="w-full py-4 rounded-xl bg-gradient-to-r from-blue-500 to-indigo-500 hover:from-blue-600 hover:to-indigo-600 text-white font-bold text-lg shadow-lg transition"
                  >
                    Berechnen
                  </button>
                </div>
              ) : (
                <div className="space-y-5">
                  <div className="text-center py-6">
                    <div className="w-20 h-20 rounded-full bg-gradient-to-br from-green-100 to-emerald-100 mx-auto mb-3 flex items-center justify-center">
                      <Check className="w-10 h-10 text-green-600" />
                    </div>
                    <p className="text-slate-600 mb-1">Dein empfohlenes Kalorienziel:</p>
                    <p className="text-6xl font-bold text-emerald-600 mono">{calculatedGoal}</p>
                    <p className="text-xl text-slate-700 font-semibold">kcal / Tag</p>
                  </div>
                  <div className="bg-blue-50 rounded-xl p-4 border border-blue-200">
                    <p className="text-sm text-blue-800">
                      <strong>Hinweis:</strong> Berechnung nach Mifflin-St Jeor Formel.
                      {calculatorData.goal === 'lose' && ' 500 kcal Defizit für Abnehmen eingerechnet.'}
                      {calculatorData.goal === 'gain' && ' 500 kcal Überschuss für Zunehmen eingerechnet.'}
                    </p>
                  </div>
                  <div className="flex gap-3">
                    <button
                      onClick={() => setCalculatedGoal(null)}
                      className="flex-1 py-3 rounded-xl border-2 border-slate-300 hover:bg-slate-50 text-slate-700 font-semibold transition"
                    >
                      Neu berechnen
                    </button>
                    <button
                      onClick={() => { saveCalorieGoal(calculatedGoal); setShowCalculator(false); setCalculatedGoal(null); }}
                      className="flex-1 py-3 rounded-xl bg-gradient-to-r from-green-500 to-emerald-500 hover:from-green-600 hover:to-emerald-600 text-white font-bold shadow-lg transition"
                    >
                      Übernehmen
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* ════════════════════════════════════════════════════════════════════════ */}
      {/* PRESET SETTINGS MODAL                                                    */}
      {/* ════════════════════════════════════════════════════════════════════════ */}
      {showPresetSettings && presetDraft && (() => {
        const p = presetDraft[editingPresetKey];
        const pctSum = p.proteinPct + p.carbsPct + p.fatPct;
        const isValid = pctSum === 100;

        const grams = {
          protein: Math.round((p.kcal * p.proteinPct / 100) / 4),
          carbs:   Math.round((p.kcal * p.carbsPct   / 100) / 4),
          fat:     Math.round((p.kcal * p.fatPct     / 100) / 9),
        };

        const allValid = Object.keys(presetDraft).every(k => {
          const q = presetDraft[k];
          return q.proteinPct + q.carbsPct + q.fatPct === 100 && q.kcal > 0;
        });

        const updateP = (field, val) =>
          setPresetDraft({ ...presetDraft, [editingPresetKey]: { ...p, [field]: val } });

        const presetTabs = [
          { key: 'rest',       color: 'from-slate-400 to-slate-500'   },
          { key: 'active',     color: 'from-emerald-500 to-teal-500'  },
          { key: 'veryActive', color: 'from-orange-500 to-rose-500'   },
        ];

        const macroRows = [
          { field: 'proteinPct', label: 'Protein',       color: 'text-blue-600',   bar: 'bg-blue-500',   grams: grams.protein },
          { field: 'carbsPct',   label: 'Kohlenhydrate', color: 'text-amber-600',  bar: 'bg-amber-500',  grams: grams.carbs   },
          { field: 'fatPct',     label: 'Fett',          color: 'text-purple-600', bar: 'bg-purple-500', grams: grams.fat     },
        ];

        return (
          <div className="fixed inset-0 bg-black/50 backdrop-blur-sm flex items-center justify-center p-4 z-50">
            <div className="bg-white rounded-3xl shadow-2xl max-w-lg w-full max-h-[90vh] overflow-y-auto">

              {/* Header */}
              <div className="sticky top-0 bg-gradient-to-r from-slate-700 to-slate-800 text-white p-5 rounded-t-3xl flex items-center justify-between">
                <div className="flex items-center gap-3">
                  <Settings className="w-6 h-6" />
                  <h2 className="text-xl font-bold">Presets anpassen</h2>
                </div>
                <button onClick={() => setShowPresetSettings(false)} className="p-2 hover:bg-white/20 rounded-lg transition">
                  <X className="w-5 h-5" />
                </button>
              </div>

              <div className="p-5 space-y-4">

                {/* Preset tabs */}
                <div className="flex gap-2">
                  {presetTabs.map(t => {
                    const pd = presetDraft[t.key];
                    const tabSum = pd.proteinPct + pd.carbsPct + pd.fatPct;
                    const tabOk = tabSum === 100 && pd.kcal > 0;
                    return (
                      <button
                        key={t.key}
                        onClick={() => setEditingPresetKey(t.key)}
                        className={`flex-1 py-2.5 rounded-xl text-sm font-semibold flex flex-col items-center gap-0.5 transition-all border-2 ${
                          editingPresetKey === t.key
                            ? 'border-slate-700 bg-slate-700 text-white'
                            : 'border-slate-200 hover:border-slate-300 text-slate-600'
                        }`}
                      >
                        <span>{pd.emoji}</span>
                        <span className="text-xs">{pd.label}</span>
                        {!tabOk && <span className="text-xs text-red-400">⚠</span>}
                      </button>
                    );
                  })}
                </div>

                {/* Preset name + emoji */}
                <div className="grid grid-cols-3 gap-3">
                  <div>
                    <label className="block text-xs font-semibold text-slate-500 mb-1">Emoji</label>
                    <input
                      type="text"
                      value={p.emoji}
                      onChange={(e) => updateP('emoji', e.target.value)}
                      maxLength={2}
                      className="w-full text-center text-2xl border-2 border-slate-200 rounded-xl py-2 focus:outline-none focus:border-slate-400"
                    />
                  </div>
                  <div className="col-span-2">
                    <label className="block text-xs font-semibold text-slate-500 mb-1">Name</label>
                    <input
                      type="text"
                      value={p.label}
                      onChange={(e) => updateP('label', e.target.value)}
                      className="w-full px-3 py-2 border-2 border-slate-200 rounded-xl focus:outline-none focus:border-slate-400 font-semibold"
                    />
                  </div>
                </div>

                {/* Calories */}
                <div className="bg-orange-50 border border-orange-200 rounded-xl p-4">
                  <label className="block text-xs font-semibold text-orange-600 mb-2 uppercase tracking-wide">Kalorienziel</label>
                  <div className="flex items-center gap-2">
                    <button
                      onClick={() => updateP('kcal', Math.max(500, p.kcal - 50))}
                      className="w-9 h-9 rounded-xl bg-white border border-orange-200 text-orange-600 font-bold hover:bg-orange-50 transition flex items-center justify-center text-lg"
                    >−</button>
                    <input
                      type="number"
                      value={p.kcal}
                      onChange={(e) => updateP('kcal', Math.max(0, parseInt(e.target.value) || 0))}
                      className="flex-1 text-center text-2xl font-bold mono border-2 border-orange-200 rounded-xl py-2 focus:outline-none focus:border-orange-400"
                    />
                    <span className="text-orange-600 font-semibold">kcal</span>
                    <button
                      onClick={() => updateP('kcal', p.kcal + 50)}
                      className="w-9 h-9 rounded-xl bg-white border border-orange-200 text-orange-600 font-bold hover:bg-orange-50 transition flex items-center justify-center text-lg"
                    >+</button>
                  </div>
                </div>

                {/* Macro % */}
                <div className="space-y-3">
                  {macroRows.map(m => (
                    <div key={m.field} className="bg-slate-50 border border-slate-200 rounded-xl p-3">
                      <div className="flex items-center justify-between mb-2">
                        <div>
                          <span className={`font-bold text-sm ${m.color}`}>{m.label}</span>
                          <span className="text-slate-400 text-xs ml-2 mono">→ {m.grams}g · {Math.round(p.kcal * p[m.field] / 100)} kcal</span>
                        </div>
                        <div className="flex items-center gap-1.5">
                          <button
                            onClick={() => updateP(m.field, Math.max(0, p[m.field] - 1))}
                            className="w-7 h-7 rounded-lg bg-white border border-slate-200 text-slate-500 font-bold hover:bg-slate-100 transition flex items-center justify-center"
                          >−</button>
                          <input
                            type="number"
                            min="0" max="100"
                            value={p[m.field]}
                            onChange={(e) => updateP(m.field, Math.max(0, Math.min(100, parseInt(e.target.value) || 0)))}
                            className="w-12 text-center font-bold border-2 border-slate-200 rounded-lg py-1 focus:outline-none focus:border-slate-400"
                          />
                          <span className={`text-xs font-bold ${m.color}`}>%</span>
                          <button
                            onClick={() => updateP(m.field, Math.min(100, p[m.field] + 1))}
                            className="w-7 h-7 rounded-lg bg-white border border-slate-200 text-slate-500 font-bold hover:bg-slate-100 transition flex items-center justify-center"
                          >+</button>
                        </div>
                      </div>
                      <div className="h-1.5 bg-slate-200 rounded-full overflow-hidden">
                        <div className={`h-full ${m.bar} rounded-full transition-all duration-300`} style={{ width: `${p[m.field]}%` }} />
                      </div>
                    </div>
                  ))}
                </div>

                {/* Sum indicator */}
                <div className={`rounded-xl p-3 border flex items-center justify-between ${
                  isValid ? 'bg-green-50 border-green-200' : pctSum > 100 ? 'bg-red-50 border-red-200' : 'bg-amber-50 border-amber-200'
                }`}>
                  <span className={`font-semibold text-sm ${isValid ? 'text-green-700' : pctSum > 100 ? 'text-red-700' : 'text-amber-700'}`}>Gesamt</span>
                  <div className="flex items-center gap-2">
                    <span className={`text-xl font-bold mono ${isValid ? 'text-green-700' : pctSum > 100 ? 'text-red-700' : 'text-amber-700'}`}>{pctSum}%</span>
                    {isValid
                      ? <span className="text-green-600">✓</span>
                      : <span className={`text-xs font-medium ${pctSum > 100 ? 'text-red-600' : 'text-amber-600'}`}>
                          {pctSum > 100 ? `${pctSum - 100}% zu viel` : `${100 - pctSum}% fehlen`}
                        </span>
                    }
                  </div>
                </div>

                {/* Fiber */}
                <div className="bg-green-50 border border-green-200 rounded-xl p-3">
                  <label className="block text-xs font-semibold text-green-600 mb-2 uppercase tracking-wide">Ballaststoffe</label>
                  <div className="flex items-center gap-2">
                    <button onClick={() => updateP('fiberG', Math.max(0, p.fiberG - 1))} className="w-8 h-8 rounded-lg bg-white border border-green-200 text-green-600 font-bold hover:bg-green-50 transition flex items-center justify-center">−</button>
                    <input
                      type="number" min="0" value={p.fiberG}
                      onChange={(e) => updateP('fiberG', Math.max(0, parseInt(e.target.value) || 0))}
                      className="flex-1 text-center text-xl font-bold mono border-2 border-green-200 rounded-xl py-1.5 focus:outline-none focus:border-green-400"
                    />
                    <span className="text-green-600 font-semibold">g</span>
                    <button onClick={() => updateP('fiberG', p.fiberG + 1)} className="w-8 h-8 rounded-lg bg-white border border-green-200 text-green-600 font-bold hover:bg-green-50 transition flex items-center justify-center">+</button>
                  </div>
                </div>

                {/* Reset + Save */}
                <div className="flex gap-3">
                  <button
                    onClick={() => setPresetDraft(JSON.parse(JSON.stringify({ ...presetDraft, [editingPresetKey]: DEFAULT_PRESETS[editingPresetKey] })))}
                    className="px-4 py-3 rounded-xl border-2 border-slate-200 hover:bg-slate-50 text-slate-600 text-sm font-semibold transition"
                  >
                    Zurücksetzen
                  </button>
                  <button
                    disabled={!allValid}
                    onClick={() => {
                      savePresets(presetDraft);
                      // If the currently active preset was edited, re-apply it
                      if (activePreset) {
                        const p = presetDraft[activePreset];
                        saveCalorieGoal(p.kcal);
                        saveMacroGoals({ proteinPct: p.proteinPct, carbsPct: p.carbsPct, fatPct: p.fatPct, fiberG: p.fiberG });
                      }
                      setShowPresetSettings(false);
                    }}
                    className="flex-1 py-3 rounded-xl bg-gradient-to-r from-slate-700 to-slate-800 hover:from-slate-800 hover:to-slate-900 text-white font-bold shadow-lg transition disabled:opacity-40 disabled:cursor-not-allowed"
                  >
                    {allValid ? 'Alle Presets speichern' : 'Bitte Werte korrigieren'}
                  </button>
                </div>
              </div>
            </div>
          </div>
        );
      })()}

      {/* ════════════════════════════════════════════════════════════════════════ */}
      {/* MACRO GOALS MODAL                                                        */}
      {/* ════════════════════════════════════════════════════════════════════════ */}
      {showMacroGoals && macroDraft && (() => {
        const pctSum = macroDraft.proteinPct + macroDraft.carbsPct + macroDraft.fatPct;
        const isValid = pctSum === 100;

        const draftGrams = {
          protein: Math.round((calorieGoal * macroDraft.proteinPct / 100) / 4),
          carbs:   Math.round((calorieGoal * macroDraft.carbsPct   / 100) / 4),
          fat:     Math.round((calorieGoal * macroDraft.fatPct     / 100) / 9),
        };
        const draftKcal = {
          protein: Math.round(calorieGoal * macroDraft.proteinPct / 100),
          carbs:   Math.round(calorieGoal * macroDraft.carbsPct   / 100),
          fat:     Math.round(calorieGoal * macroDraft.fatPct     / 100),
        };

        const macroFields = [
          { key: 'proteinPct', label: 'Protein',       color: 'text-blue-600',   bg: 'bg-blue-500',   light: 'bg-blue-100',   border: 'border-blue-300',   grams: draftGrams.protein, kcal: draftKcal.protein  },
          { key: 'carbsPct',   label: 'Kohlenhydrate', color: 'text-amber-600',  bg: 'bg-amber-500',  light: 'bg-amber-100',  border: 'border-amber-300',  grams: draftGrams.carbs,   kcal: draftKcal.carbs    },
          { key: 'fatPct',     label: 'Fett',          color: 'text-purple-600', bg: 'bg-purple-500', light: 'bg-purple-100', border: 'border-purple-300', grams: draftGrams.fat,     kcal: draftKcal.fat      },
        ];

        return (
          <div className="fixed inset-0 bg-black/50 backdrop-blur-sm flex items-center justify-center p-4 z-50">
            <div className="bg-white rounded-3xl shadow-2xl max-w-xl w-full max-h-[90vh] overflow-y-auto">

              {/* Header */}
              <div className="sticky top-0 bg-gradient-to-r from-violet-500 to-purple-500 text-white p-5 rounded-t-3xl flex items-center justify-between">
                <div className="flex items-center gap-3">
                  <Target className="w-7 h-7" />
                  <h2 className="text-xl font-bold">Makroziele</h2>
                </div>
                <button
                  onClick={() => setShowMacroGoals(false)}
                  className="p-2 hover:bg-white/20 rounded-lg transition"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              <div className="p-5 space-y-5">

                {/* Calorie reference */}
                <div className="bg-orange-50 border border-orange-200 rounded-xl p-4 flex items-center justify-between">
                  <p className="text-sm text-orange-700 font-medium">Basis: Kalorienziel</p>
                  <p className="text-2xl font-bold mono text-orange-600">{calorieGoal} kcal</p>
                </div>

                {/* Macro percentage inputs */}
                {macroFields.map(f => (
                  <div key={f.key} className={`rounded-xl border ${f.border} p-4 ${f.light}`}>
                    <div className="flex items-center justify-between mb-3">
                      <p className={`font-bold ${f.color}`}>{f.label}</p>
                      <div className="flex items-center gap-2">
                        <button
                          onClick={() => setMacroDraft({ ...macroDraft, [f.key]: Math.max(0, macroDraft[f.key] - 1) })}
                          className="w-7 h-7 rounded-lg bg-white border border-slate-200 text-slate-600 font-bold hover:bg-slate-50 transition flex items-center justify-center"
                        >−</button>
                        <input
                          type="number"
                          min="0" max="100"
                          value={macroDraft[f.key]}
                          onChange={(e) => setMacroDraft({ ...macroDraft, [f.key]: Math.max(0, Math.min(100, parseInt(e.target.value) || 0)) })}
                          className="w-14 text-center font-bold text-lg border-2 border-slate-200 rounded-lg py-1 focus:outline-none focus:border-violet-400"
                        />
                        <span className={`font-bold ${f.color}`}>%</span>
                        <button
                          onClick={() => setMacroDraft({ ...macroDraft, [f.key]: Math.min(100, macroDraft[f.key] + 1) })}
                          className="w-7 h-7 rounded-lg bg-white border border-slate-200 text-slate-600 font-bold hover:bg-slate-50 transition flex items-center justify-center"
                        >+</button>
                      </div>
                    </div>
                    {/* Progress bar preview */}
                    <div className="h-2 bg-white/70 rounded-full overflow-hidden mb-2">
                      <div
                        className={`h-full ${f.bg} rounded-full transition-all duration-300`}
                        style={{ width: `${macroDraft[f.key]}%` }}
                      />
                    </div>
                    <div className="flex justify-between text-xs">
                      <span className={`${f.color} font-semibold mono`}>{f.grams}g</span>
                      <span className={`${f.color} opacity-70`}>{f.kcal} kcal</span>
                    </div>
                  </div>
                ))}

                {/* Sum indicator */}
                <div className={`rounded-xl p-4 border flex items-center justify-between ${
                  isValid
                    ? 'bg-green-50 border-green-200'
                    : pctSum > 100
                    ? 'bg-red-50 border-red-200'
                    : 'bg-amber-50 border-amber-200'
                }`}>
                  <p className={`font-semibold text-sm ${isValid ? 'text-green-700' : pctSum > 100 ? 'text-red-700' : 'text-amber-700'}`}>
                    Gesamt
                  </p>
                  <div className="flex items-center gap-2">
                    <span className={`text-2xl font-bold mono ${isValid ? 'text-green-700' : pctSum > 100 ? 'text-red-700' : 'text-amber-700'}`}>
                      {pctSum}%
                    </span>
                    {isValid
                      ? <span className="text-green-600 text-lg">✓</span>
                      : <span className={`text-sm font-medium ${pctSum > 100 ? 'text-red-600' : 'text-amber-600'}`}>
                          {pctSum > 100 ? `${pctSum - 100}% zu viel` : `${100 - pctSum}% fehlen`}
                        </span>
                    }
                  </div>
                </div>

                {/* Fiber goal (independent) */}
                <div className="rounded-xl border border-green-300 bg-green-50 p-4">
                  <div className="flex items-center justify-between mb-1">
                    <p className="font-bold text-green-700">Ballaststoffe</p>
                    <p className="text-xs text-green-600 opacity-70">unabhängig vom Kalorienziel</p>
                  </div>
                  <div className="flex items-center gap-2 mt-2">
                    <button
                      onClick={() => setMacroDraft({ ...macroDraft, fiberG: Math.max(0, macroDraft.fiberG - 1) })}
                      className="w-7 h-7 rounded-lg bg-white border border-slate-200 text-slate-600 font-bold hover:bg-slate-50 transition flex items-center justify-center"
                    >−</button>
                    <input
                      type="number"
                      min="0"
                      value={macroDraft.fiberG}
                      onChange={(e) => setMacroDraft({ ...macroDraft, fiberG: Math.max(0, parseInt(e.target.value) || 0) })}
                      className="w-16 text-center font-bold text-lg border-2 border-slate-200 rounded-lg py-1 focus:outline-none focus:border-green-400"
                    />
                    <span className="font-bold text-green-700">g / Tag</span>
                    <button
                      onClick={() => setMacroDraft({ ...macroDraft, fiberG: macroDraft.fiberG + 1 })}
                      className="w-7 h-7 rounded-lg bg-white border border-slate-200 text-slate-600 font-bold hover:bg-slate-50 transition flex items-center justify-center"
                    >+</button>
                  </div>
                  <p className="text-xs text-green-600 mt-2">Empfehlung: 25–38g pro Tag</p>
                </div>

                {/* Save */}
                <button
                  disabled={!isValid}
                  onClick={() => { saveMacroGoals(macroDraft); setShowMacroGoals(false); }}
                  className="w-full py-4 rounded-xl bg-gradient-to-r from-violet-500 to-purple-500 hover:from-violet-600 hover:to-purple-600 text-white font-bold text-lg shadow-lg transition disabled:opacity-40 disabled:cursor-not-allowed"
                >
                  {isValid ? 'Ziele speichern' : `Noch ${100 - pctSum}% zuweisen`}
                </button>
              </div>
            </div>
          </div>
        );
      })()}
    </div>
  );
};

export default KalorienTracker;
