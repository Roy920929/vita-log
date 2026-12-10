// ============================================================================
// VITA log — Structured localStorage Repository, Snapshots, CSV & JSON Backup
// ============================================================================

import {
  DEFAULT_MODEL_ID,
  DEFAULT_PROFILE,
  FOOD_CATEGORIES,
  calculateBmrDetails,
  calculateCalorieBudget,
  calculateEmpiricalTdee14d,
  formatOneDecimal,
  getSafeActivityMultiplier,
  getTodayIso,
  normalizeMealType,
  sanitizeModelId,
  shiftDateIso
} from './models.js';

const STORAGE_KEY = 'vita_log_pwa_store_v1';

function generateId() {
  return Date.now() * 1000 + Math.floor(Math.random() * 1000);
}

function createEmptyStore() {
  return {
    version: 1,
    profile: { ...DEFAULT_PROFILE },
    apiKey: '',
    modelId: DEFAULT_MODEL_ID,
    foodEntries: [],
    waterLogs: [],
    workoutLogs: [],
    quickFoods: [],
    calibrations: [],
    dailySnapshots: {},
    weightLogs: []
  };
}

class VitaStore {
  constructor() {
    this.data = this._load();
  }

  _load() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return createEmptyStore();
      const parsed = JSON.parse(raw);
      return {
        version: 1,
        profile: { ...DEFAULT_PROFILE, ...(parsed.profile || {}) },
        apiKey: String(parsed.apiKey || '').trim(),
        modelId: sanitizeModelId(parsed.modelId || DEFAULT_MODEL_ID),
        foodEntries: Array.isArray(parsed.foodEntries) ? parsed.foodEntries : [],
        waterLogs: Array.isArray(parsed.waterLogs) ? parsed.waterLogs : [],
        workoutLogs: Array.isArray(parsed.workoutLogs) ? parsed.workoutLogs : [],
        quickFoods: Array.isArray(parsed.quickFoods) ? parsed.quickFoods : [],
        calibrations: Array.isArray(parsed.calibrations) ? parsed.calibrations : [],
        dailySnapshots: parsed.dailySnapshots && typeof parsed.dailySnapshots === 'object'
          ? parsed.dailySnapshots
          : {},
        weightLogs: Array.isArray(parsed.weightLogs) ? parsed.weightLogs : []
      };
    } catch (err) {
      console.error('Failed to parse localStorage store, resetting:', err);
      return createEmptyStore();
    }
  }

  _save() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(this.data));
    } catch (err) {
      console.error('Failed to persist localStorage:', err);
      throw new Error('本機儲存空間寫入失敗（可能是 Safari 私密瀏覽模式或空間已滿）：' + err.message);
    }
  }

  // -------------------- Profile & API Settings --------------------

  getProfile() {
    return { ...this.data.profile };
  }

  saveProfile(profile) {
    const prevWeight = Number(this.data.profile?.weightKg) || null;
    this.data.profile = { ...DEFAULT_PROFILE, ...this.data.profile, ...profile };
    const nextWeight = Number(this.data.profile.weightKg);
    const todayIso = getTodayIso();
    if (
      Number.isFinite(nextWeight) &&
      nextWeight > 20 &&
      nextWeight < 300 &&
      (prevWeight !== nextWeight || !this._hasWeightOnDate(todayIso))
    ) {
      this._upsertWeightRecord(todayIso, Math.round(nextWeight * 10) / 10);
    }
    if (this.data.dailySnapshots[todayIso]) {
      this.syncDailySnapshot(todayIso);
    } else {
      this._save();
    }
  }

  _hasWeightOnDate(dateIso) {
    if (this.data.dailySnapshots[dateIso]?.syncedWeightKg) return true;
    return (this.data.weightLogs || []).some((w) => w.dateKey === dateIso);
  }

  _upsertWeightRecord(dateIso, weightKg) {
    if (!Array.isArray(this.data.weightLogs)) this.data.weightLogs = [];
    const idx = this.data.weightLogs.findIndex((w) => w.dateKey === dateIso);
    const entry = {
      id: idx >= 0 ? this.data.weightLogs[idx].id : generateId(),
      dateKey: dateIso,
      weightKg: Math.round(Number(weightKg) * 10) / 10,
      timestamp: Date.now()
    };
    if (idx >= 0) {
      this.data.weightLogs[idx] = entry;
    } else {
      this.data.weightLogs.push(entry);
    }
    return entry;
  }

  recordWeightLog(dateIso, weightKg, { updateProfile = true } = {}) {
    const num = Number(weightKg);
    if (!Number.isFinite(num) || num <= 20 || num >= 300) return null;
    const rounded = Math.round(num * 10) / 10;
    const rec = this._upsertWeightRecord(dateIso, rounded);
    const existing = this.data.dailySnapshots[dateIso] || { dateKey: dateIso };
    this.data.dailySnapshots[dateIso] = {
      ...existing,
      dateKey: dateIso,
      syncedWeightKg: rounded
    };
    if (updateProfile && dateIso >= getTodayIso()) {
      this.data.profile = { ...DEFAULT_PROFILE, ...this.data.profile, weightKg: rounded };
    }
    this.syncDailySnapshot(dateIso);
    return rec;
  }

  getEmpiricalTdeeCalibration14d() {
    const todayIso = getTodayIso();
    const startIso = shiftDateIso(todayIso, -13);
    const profile = this.getProfile();
    const fallbackFormulaTdee = Math.round(
      calculateBmrDetails(profile).bmrKcal * getSafeActivityMultiplier(profile)
    );

    const dailyIntakes = [];
    const weightByDate = new Map();

    // Collect weights from weightLogs and dailySnapshots within [startIso, todayIso]
    (this.data.weightLogs || []).forEach((w) => {
      if (w.dateKey >= startIso && w.dateKey <= todayIso && Number(w.weightKg) > 20 && Number(w.weightKg) < 300) {
        weightByDate.set(w.dateKey, Math.round(Number(w.weightKg) * 10) / 10);
      }
    });
    Object.entries(this.data.dailySnapshots || {}).forEach(([dateKey, snap]) => {
      if (dateKey >= startIso && dateKey <= todayIso && Number(snap?.syncedWeightKg) > 20 && Number(snap?.syncedWeightKg) < 300) {
        if (!weightByDate.has(dateKey)) {
          weightByDate.set(dateKey, Math.round(Number(snap.syncedWeightKg) * 10) / 10);
        }
      }
    });

    // Collect daily intakes across the 14-day window
    for (let offset = -13; offset <= 0; offset++) {
      const dateKey = shiftDateIso(todayIso, offset);
      const entries = this.getFoodEntriesByDate(dateKey);
      const calories = entries.reduce((sum, e) => sum + (Number(e.calories) || 0), 0);
      if (calories > 0) {
        const workouts = this.getWorkoutLogsByDate(dateKey);
        const snap = this.getDailySnapshot(dateKey);
        const budget = calculateCalorieBudget(
          profile,
          entries,
          workouts,
          snap?.workoutDayOverride ?? null,
          snap
        );
        dailyIntakes.push({
          dateKey,
          calories,
          formulaTdee: budget.tdeeCalories
        });
      }
    }

    const weightRecords = Array.from(weightByDate.entries()).map(([dateKey, weightKg]) => ({
      dateKey,
      weightKg
    }));

    return calculateEmpiricalTdee14d({
      dailyIntakes,
      weightRecords,
      fallbackFormulaTdee
    });
  }

  getApiKey() {
    return this.data.apiKey || '';
  }

  saveApiKey(key) {
    this.data.apiKey = String(key || '').trim();
    this._save();
  }

  getModelId() {
    return sanitizeModelId(this.data.modelId);
  }

  saveModelId(modelId) {
    this.data.modelId = sanitizeModelId(modelId);
    this._save();
  }

  // -------------------- Daily Snapshots --------------------

  getDailySnapshot(dateIso) {
    return this.data.dailySnapshots[dateIso] || null;
  }

  syncDailySnapshot(dateIso) {
    const profile = this.getProfile();
    const entries = this.getFoodEntriesByDate(dateIso);
    const workouts = this.getWorkoutLogsByDate(dateIso);
    const existing = this.data.dailySnapshots[dateIso] || {};
    const override = existing.workoutDayOverride !== undefined ? existing.workoutDayOverride : null;
    const budget = calculateCalorieBudget(profile, entries, workouts, override, existing);

    this.data.dailySnapshots[dateIso] = {
      ...existing,
      dateKey: dateIso,
      activeKcal: budget.activeCalories,
      targetKcal: budget.targetCalories,
      waterGoalMl: profile.dailyWaterGoalMl || 2500,
      workoutGoalKcal: profile.dailyWorkoutGoalKcal || 350,
      workoutDayOverride: override,
      updatedAt: Date.now()
    };
    this._save();
    return this.data.dailySnapshots[dateIso];
  }

  saveDailyActivity(dateIso, activity = {}) {
    const existing = this.data.dailySnapshots[dateIso] || { dateKey: dateIso };
    const cleanNumOrNull = (val, allowDecimal = false) => {
      if (val === null || val === undefined || val === '') return null;
      const n = Number(val);
      if (!Number.isFinite(n) || n <= 0) return null;
      return allowDecimal ? Math.round(n * 10) / 10 : Math.round(n);
    };

    const syncedWeightKg = cleanNumOrNull(activity.syncedWeightKg ?? activity.weightKg, true);
    if (syncedWeightKg !== null) {
      this._upsertWeightRecord(dateIso, syncedWeightKg);
    }

    this.data.dailySnapshots[dateIso] = {
      ...existing,
      dateKey: dateIso,
      steps: cleanNumOrNull(activity.steps, false),
      syncedActiveKcal: cleanNumOrNull(activity.syncedActiveKcal ?? activity.activeKcal, false),
      totalKcal: cleanNumOrNull(activity.totalKcal, false),
      useTotalKcalOverride: false,
      syncedWeightKg,
      syncSource: String(activity.syncSource || existing.syncSource || 'SYNC').trim(),
      syncedAt: Date.now()
    };
    return this.syncDailySnapshot(dateIso);
  }

  clearDailyActivity(dateIso) {
    const existing = this.data.dailySnapshots[dateIso];
    if (!existing) return null;
    this.data.dailySnapshots[dateIso] = {
      ...existing,
      steps: null,
      syncedActiveKcal: null,
      totalKcal: null,
      useTotalKcalOverride: false,
      syncedWeightKg: null,
      syncSource: null,
      syncedAt: null
    };
    return this.syncDailySnapshot(dateIso);
  }

  setWorkoutDayOverride(dateIso, overrideValue) {
    const existing = this.data.dailySnapshots[dateIso] || { dateKey: dateIso };
    this.data.dailySnapshots[dateIso] = {
      ...existing,
      dateKey: dateIso,
      workoutDayOverride: overrideValue, // null | true | false
      updatedAt: Date.now()
    };
    this.syncDailySnapshot(dateIso);
  }

  // -------------------- Food Entries --------------------

  getFoodEntriesByDate(dateIso) {
    return this.data.foodEntries
      .filter((e) => e.dateIso === dateIso)
      .sort((a, b) => (a.createdAt || 0) - (b.createdAt || 0));
  }

  /**
   * Returns yesterday's BREAKFAST items (selectedDateIso - 1 day) and
   * the most recent prior date with BREAKFAST items for quick-swipe copy.
   */
  getPreviousBreakfastContext(selectedDateIso) {
    const yesterdayIso = shiftDateIso(selectedDateIso, -1);
    const yesterdayItems = this.data.foodEntries
      .filter((e) => e.dateIso === yesterdayIso && e.mealType === 'BREAKFAST')
      .sort((a, b) => (a.createdAt || 0) - (b.createdAt || 0));

    // Find most recent date strictly before selectedDateIso that has breakfast entries
    const priorBreakfastDates = Array.from(
      new Set(
        this.data.foodEntries
          .filter((e) => e.dateIso && e.dateIso < selectedDateIso && e.mealType === 'BREAKFAST')
          .map((e) => e.dateIso)
      )
    ).sort((a, b) => (a < b ? 1 : -1));

    const latestDateIso = priorBreakfastDates[0] || null;
    const latestItems = latestDateIso
      ? this.data.foodEntries
          .filter((e) => e.dateIso === latestDateIso && e.mealType === 'BREAKFAST')
          .sort((a, b) => (a.createdAt || 0) - (b.createdAt || 0))
      : [];

    // Secondary fallback date (when yesterday has items AND an earlier distinct date also exists)
    const olderDateIso = priorBreakfastDates.find((d) => d !== yesterdayIso) || null;
    const olderItems = olderDateIso
      ? this.data.foodEntries
          .filter((e) => e.dateIso === olderDateIso && e.mealType === 'BREAKFAST')
          .sort((a, b) => (a.createdAt || 0) - (b.createdAt || 0))
      : [];

    return {
      yesterdayIso,
      yesterdayItems,
      latestDateIso,
      latestItems,
      olderDateIso,
      olderItems
    };
  }

  addFoodEntry(entry, { autoRecordQuickFood = true } = {}) {
    const now = entry.createdAt || Date.now();
    const clean = {
      id: entry.id || generateId(),
      dateIso: entry.dateIso || getTodayIso(),
      name: String(entry.name || '未命名食物').trim(),
      category: FOOD_CATEGORIES.includes(entry.category) ? entry.category : '其他',
      mealType: normalizeMealType(entry.mealType, now),
      weightGrams: Math.max(0, Number(entry.weightGrams) || 0),
      calories: Math.max(0, Math.round(Number(entry.calories) || 0)),
      proteinGrams: Math.max(0, Number(entry.proteinGrams) || 0),
      fatGrams: Math.max(0, Number(entry.fatGrams) || 0),
      carbsGrams: Math.max(0, Number(entry.carbsGrams) || 0),
      note: String(entry.note || '').trim(),
      sourceType: entry.sourceType || 'MANUAL',
      aiOriginalGrams: entry.aiOriginalGrams ?? null,
      aiOriginalCalories: entry.aiOriginalCalories ?? null,
      ...(Array.isArray(entry.mealItems) && entry.mealItems.length > 0
        ? { mealItems: entry.mealItems }
        : {}),
      ...(entry.adjustedPortion !== undefined && entry.adjustedPortion !== null
        ? { adjustedPortion: Number(entry.adjustedPortion) }
        : {}),
      createdAt: now
    };
    this.data.foodEntries.push(clean);
    if (autoRecordQuickFood) {
      this._upsertQuickFoodFromEntry(clean);
    }
    this.syncDailySnapshot(clean.dateIso);
    return clean;
  }

  updateFoodEntry(updated) {
    const idx = this.data.foodEntries.findIndex((e) => e.id === updated.id);
    if (idx === -1) return null;
    const prev = this.data.foodEntries[idx];
    const clean = {
      ...prev,
      ...updated,
      name: String(updated.name || prev.name).trim(),
      category: FOOD_CATEGORIES.includes(updated.category) ? updated.category : '其他',
      mealType: normalizeMealType(updated.mealType, updated.createdAt || prev.createdAt),
      weightGrams: Math.max(0, Number(updated.weightGrams) || 0),
      calories: Math.max(0, Math.round(Number(updated.calories) || 0)),
      proteinGrams: Math.max(0, Number(updated.proteinGrams) || 0),
      fatGrams: Math.max(0, Number(updated.fatGrams) || 0),
      carbsGrams: Math.max(0, Number(updated.carbsGrams) || 0),
      note: String(updated.note || '').trim()
    };
    this.data.foodEntries[idx] = clean;
    this._upsertQuickFoodFromEntry(clean);
    if (prev.dateIso !== clean.dateIso) {
      this.syncDailySnapshot(prev.dateIso);
    }
    this.syncDailySnapshot(clean.dateIso);
    return clean;
  }

  deleteFoodEntry(id) {
    const target = this.data.foodEntries.find((e) => e.id === id);
    if (!target) return false;
    this.data.foodEntries = this.data.foodEntries.filter((e) => e.id !== id);
    this.syncDailySnapshot(target.dateIso);
    return true;
  }

  deleteFoodEntries(ids = []) {
    const idSet = new Set(ids);
    if (idSet.size === 0) return 0;
    const affectedDates = new Set();
    const before = this.data.foodEntries.length;
    this.data.foodEntries = this.data.foodEntries.filter((e) => {
      if (idSet.has(e.id)) {
        if (e.dateIso) affectedDates.add(e.dateIso);
        return false;
      }
      return true;
    });
    affectedDates.forEach((d) => this.syncDailySnapshot(d));
    return before - this.data.foodEntries.length;
  }

  // -------------------- Water Logs --------------------

  getWaterLogsByDate(dateIso) {
    return this.data.waterLogs
      .filter((w) => w.dateKey === dateIso)
      .sort((a, b) => (a.timestamp || 0) - (b.timestamp || 0));
  }

  getTotalWaterMl(dateIso) {
    return this.getWaterLogsByDate(dateIso).reduce((sum, w) => sum + (Number(w.amountMl) || 0), 0);
  }

  addWaterLog(dateIso, amountMl) {
    const cleanAmount = Math.round(Number(amountMl) || 0);
    if (cleanAmount <= 0) return null;
    const log = {
      id: generateId(),
      dateKey: dateIso,
      amountMl: cleanAmount,
      timestamp: Date.now()
    };
    this.data.waterLogs.push(log);
    this.syncDailySnapshot(dateIso);
    return log;
  }

  undoLastWaterLog(dateIso) {
    const list = this.getWaterLogsByDate(dateIso);
    if (list.length === 0) return null;
    const last = list[list.length - 1];
    this.data.waterLogs = this.data.waterLogs.filter((w) => w.id !== last.id);
    this.syncDailySnapshot(dateIso);
    return last;
  }

  // -------------------- Workout Logs --------------------

  getWorkoutLogsByDate(dateIso) {
    return this.data.workoutLogs
      .filter((w) => w.dateKey === dateIso)
      .sort((a, b) => (a.timestamp || 0) - (b.timestamp || 0));
  }

  addWorkoutLog(workout) {
    const clean = {
      id: workout.id || generateId(),
      dateKey: workout.dateKey || getTodayIso(),
      name: String(workout.name || '運動').trim(),
      workoutType: String(workout.workoutType || '其他運動').trim(),
      durationMin: Math.max(1, Math.round(Number(workout.durationMin) || 1)),
      caloriesKcal: Math.max(1, Math.round(Number(workout.caloriesKcal) || 1)),
      source: workout.source || 'MANUAL',
      includedInActiveKcal: Boolean(workout.includedInActiveKcal),
      timestamp: workout.timestamp || Date.now()
    };
    this.data.workoutLogs.push(clean);
    this.syncDailySnapshot(clean.dateKey);
    return clean;
  }

  deleteWorkoutLog(id) {
    const target = this.data.workoutLogs.find((w) => w.id === id);
    if (!target) return false;
    this.data.workoutLogs = this.data.workoutLogs.filter((w) => w.id !== id);
    this.syncDailySnapshot(target.dateKey);
    return true;
  }

  // -------------------- Quick Foods (Auto-Deduplicated) --------------------

  _upsertQuickFoodFromEntry(entry) {
    const key = String(entry.name || '').trim().toLowerCase();
    if (!key) return;
    const existing = this.data.quickFoods.find(
      (q) => String(q.name || '').trim().toLowerCase() === key
    );
    if (existing) {
      existing.categoryTag = entry.category || existing.categoryTag;
      existing.defaultGrams = entry.weightGrams > 0 ? entry.weightGrams : existing.defaultGrams;
      existing.kcal = entry.calories;
      existing.protein = entry.proteinGrams;
      existing.fat = entry.fatGrams;
      existing.carbs = entry.carbsGrams;
      existing.useCount = (existing.useCount || 1) + 1;
      existing.lastUsedAt = Date.now();
    } else {
      this.data.quickFoods.push({
        id: generateId(),
        name: entry.name,
        categoryTag: entry.category || '其他',
        defaultGrams: entry.weightGrams > 0 ? entry.weightGrams : 100,
        kcal: entry.calories,
        protein: entry.proteinGrams,
        fat: entry.fatGrams,
        carbs: entry.carbsGrams,
        isFavorite: false,
        useCount: 1,
        lastUsedAt: Date.now()
      });
    }
  }

  getQuickFoods() {
    return [...this.data.quickFoods].sort((a, b) => {
      if (Boolean(b.isFavorite) !== Boolean(a.isFavorite)) {
        return b.isFavorite ? 1 : -1;
      }
      if ((b.useCount || 0) !== (a.useCount || 0)) {
        return (b.useCount || 0) - (a.useCount || 0);
      }
      return (b.lastUsedAt || 0) - (a.lastUsedAt || 0);
    });
  }

  toggleQuickFoodFavorite(id) {
    const item = this.data.quickFoods.find((q) => q.id === id);
    if (!item) return null;
    item.isFavorite = !item.isFavorite;
    this._save();
    return item;
  }

  saveQuickFood(item) {
    const clean = {
      id: item.id || generateId(),
      name: String(item.name || '').trim(),
      categoryTag: FOOD_CATEGORIES.includes(item.categoryTag) ? item.categoryTag : '其他',
      defaultGrams: Math.max(0, Number(item.defaultGrams) || 100),
      kcal: Math.max(0, Math.round(Number(item.kcal) || 0)),
      protein: Math.max(0, Number(item.protein) || 0),
      fat: Math.max(0, Number(item.fat) || 0),
      carbs: Math.max(0, Number(item.carbs) || 0),
      isFavorite: Boolean(item.isFavorite),
      useCount: Math.max(1, Number(item.useCount) || 1),
      lastUsedAt: Date.now()
    };
    const idx = this.data.quickFoods.findIndex((q) => q.id === clean.id);
    if (idx >= 0) {
      this.data.quickFoods[idx] = clean;
    } else {
      this.data.quickFoods.push(clean);
    }
    this._save();
    return clean;
  }

  deleteQuickFood(id) {
    this.data.quickFoods = this.data.quickFoods.filter((q) => q.id !== id);
    this._save();
  }

  // -------------------- AI Calibration Memory --------------------

  getCalibrations(limit = null) {
    const sorted = [...this.data.calibrations].sort(
      (a, b) => (b.updatedAt || 0) - (a.updatedAt || 0)
    );
    return limit ? sorted.slice(0, limit) : sorted;
  }

  upsertCalibration(rule) {
    const cleanName = String(rule.foodName || '').trim();
    if (!cleanName) return null;
    const key = cleanName.toLowerCase();
    const existing = rule.id
      ? this.data.calibrations.find((c) => c.id === rule.id)
      : this.data.calibrations.find((c) => String(c.foodName || '').trim().toLowerCase() === key);

    if (existing) {
      existing.category = FOOD_CATEGORIES.includes(rule.category) ? rule.category : existing.category;
      existing.foodName = cleanName;
      existing.aiGrams = Math.max(0, Number(rule.aiGrams) || existing.aiGrams || 0);
      existing.aiCalories = Math.max(0, Math.round(Number(rule.aiCalories) || existing.aiCalories || 0));
      existing.userGrams = Math.max(0, Number(rule.userGrams) || 0);
      existing.userCalories = Math.max(0, Math.round(Number(rule.userCalories) || 0));
      existing.note = String(rule.note || '').trim();
      existing.useCount = (existing.useCount || 1) + (rule.id ? 0 : 1);
      existing.updatedAt = Date.now();
      this._save();
      return existing;
    }

    const created = {
      id: generateId(),
      category: FOOD_CATEGORIES.includes(rule.category) ? rule.category : '其他',
      foodName: cleanName,
      aiGrams: Math.max(0, Number(rule.aiGrams) || Number(rule.userGrams) || 0),
      aiCalories: Math.max(0, Math.round(Number(rule.aiCalories) || Number(rule.userCalories) || 0)),
      userGrams: Math.max(0, Number(rule.userGrams) || 0),
      userCalories: Math.max(0, Math.round(Number(rule.userCalories) || 0)),
      note: String(rule.note || '').trim(),
      useCount: 1,
      updatedAt: Date.now()
    };
    this.data.calibrations.push(created);
    this._save();
    return created;
  }

  deleteCalibration(id) {
    this.data.calibrations = this.data.calibrations.filter((c) => c.id !== id);
    this._save();
  }

  // -------------------- Daily Report & Exports --------------------

  getDailyReportRows(rangeDays = 7) {
    const dateSet = new Set();
    this.data.foodEntries.forEach((e) => e.dateIso && dateSet.add(e.dateIso));
    this.data.waterLogs.forEach((w) => w.dateKey && dateSet.add(w.dateKey));
    this.data.workoutLogs.forEach((w) => w.dateKey && dateSet.add(w.dateKey));
    Object.keys(this.data.dailySnapshots || {}).forEach((k) => dateSet.add(k));

    let dates = Array.from(dateSet).sort((a, b) => (a < b ? 1 : -1));
    if (rangeDays && Number.isFinite(rangeDays)) {
      const today = new Date();
      today.setHours(0, 0, 0, 0);
      const cutoff = new Date(today);
      cutoff.setDate(cutoff.getDate() - (rangeDays - 1));
      dates = dates.filter((iso) => {
        const parts = iso.split('-').map(Number);
        const dt = new Date(parts[0], parts[1] - 1, parts[2]);
        return dt >= cutoff;
      });
    }

    const profile = this.getProfile();
    return dates.map((dateKey) => {
      const entries = this.getFoodEntriesByDate(dateKey);
      const workouts = this.getWorkoutLogsByDate(dateKey);
      const waterMl = this.getTotalWaterMl(dateKey);
      const snap = this.getDailySnapshot(dateKey);
      const budget = calculateCalorieBudget(
        profile,
        entries,
        workouts,
        snap?.workoutDayOverride ?? null,
        snap
      );
      const targetCalories = snap?.targetKcal || budget.targetCalories;
      const waterGoalMl = snap?.waterGoalMl || profile.dailyWaterGoalMl || 2500;
      const foodSummary = entries.map((e) => `${e.name}(${e.calories})`).join('、');

      return {
        dateKey,
        consumedCalories: budget.consumedCalories,
        targetCalories,
        tdeeCalories: budget.tdeeCalories,
        calorieDiff: budget.consumedCalories - targetCalories,
        proteinGrams: budget.consumedProteinG,
        fatGrams: budget.consumedFatG,
        carbsGrams: budget.consumedCarbsG,
        waterMl,
        waterGoalMl,
        activeKcal: budget.activeCalories,
        steps: budget.syncedSteps,
        totalKcal: snap?.totalKcal || null,
        syncedWeightKg: snap?.syncedWeightKg || null,
        entryCount: entries.length,
        workoutCount: workouts.length,
        foodSummary
      };
    });
  }

  buildCsvWithBom(rows) {
    const esc = (v) => {
      const s = String(v ?? '');
      if (/[",\n\r]/.test(s)) {
        return `"${s.replace(/"/g, '""')}"`;
      }
      return s;
    };
    const headers = [
      '日期',
      '攝取熱量(kcal)',
      '目標熱量(kcal)',
      '熱量差額(kcal)',
      '蛋白質(g)',
      '脂肪(g)',
      '碳水化合物(g)',
      '喝水量(ml)',
      '喝水目標(ml)',
      '運動消耗(kcal)',
      '飲食筆數',
      '飲食摘要'
    ];
    const lines = [headers.map(esc).join(',')];
    for (const r of rows) {
      lines.push(
        [
          r.dateKey,
          r.consumedCalories,
          r.targetCalories,
          r.calorieDiff,
          formatOneDecimal(r.proteinGrams),
          formatOneDecimal(r.fatGrams),
          formatOneDecimal(r.carbsGrams),
          r.waterMl,
          r.waterGoalMl,
          r.activeKcal,
          r.entryCount,
          r.foodSummary
        ].map(esc).join(',')
      );
    }
    // UTF-8 BOM for Microsoft Excel Traditional Chinese compatibility
    return '\uFEFF' + lines.join('\r\n');
  }

  exportBackupJson() {
    const payload = {
      app: 'VITA log PWA',
      exportedAt: new Date().toISOString(),
      version: 1,
      profile: this.data.profile,
      modelId: this.data.modelId,
      foodEntries: this.data.foodEntries,
      waterLogs: this.data.waterLogs,
      workoutLogs: this.data.workoutLogs,
      quickFoods: this.data.quickFoods,
      calibrations: this.data.calibrations,
      dailySnapshots: this.data.dailySnapshots,
      weightLogs: this.data.weightLogs || []
    };
    return JSON.stringify(payload, null, 2);
  }

  importBackupJson(rawText) {
    let parsed;
    try {
      parsed = JSON.parse(rawText);
    } catch (err) {
      throw new Error('JSON 格式無效：' + err.message);
    }
    if (!parsed || typeof parsed !== 'object') {
      throw new Error('備份檔案內容格式不正確。');
    }

    // Preserve user's existing API key (never wipe API key unless explicitly present)
    const currentApiKey = this.data.apiKey;
    const restoredProfile = parsed.profile
      ? { ...DEFAULT_PROFILE, ...parsed.profile }
      : this.data.profile;

    this.data = {
      version: 1,
      profile: restoredProfile,
      apiKey: currentApiKey,
      modelId: sanitizeModelId(parsed.modelId || this.data.modelId),
      foodEntries: Array.isArray(parsed.foodEntries) ? parsed.foodEntries : [],
      waterLogs: Array.isArray(parsed.waterLogs) ? parsed.waterLogs : [],
      workoutLogs: Array.isArray(parsed.workoutLogs) ? parsed.workoutLogs : [],
      quickFoods: Array.isArray(parsed.quickFoods) ? parsed.quickFoods : [],
      calibrations: Array.isArray(parsed.calibrations) ? parsed.calibrations : [],
      dailySnapshots: parsed.dailySnapshots && typeof parsed.dailySnapshots === 'object'
        ? parsed.dailySnapshots
        : {},
      weightLogs: Array.isArray(parsed.weightLogs) ? parsed.weightLogs : []
    };
    this._save();

    return {
      foodEntriesCount: this.data.foodEntries.length,
      waterLogsCount: this.data.waterLogs.length,
      workoutLogsCount: this.data.workoutLogs.length,
      quickFoodsCount: this.data.quickFoods.length,
      calibrationsCount: this.data.calibrations.length,
      dailySnapshotsCount: Object.keys(this.data.dailySnapshots).length
    };
  }
}

export const store = new VitaStore();
