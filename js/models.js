// ============================================================================
// VITA log — Domain Models, BMR/Weight Goal Math, Macro Budget & Date Helpers
// ============================================================================

export const APP_VERSION = 'v2.2';

export const DEFAULT_MODEL_ID = 'gemini-3.5-flash-lite';

export const PRIORITY_MODELS = [
  'gemini-3.5-flash-lite',
  'gemini-3.5-flash',
  'gemini-3.5-pro'
];

export const FORBIDDEN_LEGACY_PREFIXES = [
  'gemini-1.5',
  'gemini-2.0',
  'gemini-2.5'
];

export const BMR_FORMULA_MODES = [
  { id: 'AUTO', label: '自動智慧選擇（預設）' },
  { id: 'MIFFLIN', label: 'Mifflin-St Jeor（身高/體重/年齡/性別）' },
  { id: 'KATCH_MCARDLE', label: 'Katch-McArdle（370 + 21.6 × LBM）' },
  { id: 'CUNNINGHAM', label: 'Cunningham（500 + 22 × LBM，適合高肌肉量）' },
  { id: 'CUSTOM', label: '自訂實測 BMR（如 InBody 實測值）' }
];

export const DAILY_ACTIVITY_MULTIPLIERS = [
  { value: 1.15, label: '1.15（久坐辦公，預設・含坐姿與 TEF）' },
  { value: 1.20, label: '1.20（一般日常活動）' },
  { value: 1.00, label: '1.00（僅純 BMR，不含日常係數）' }
];

export const FOOD_CATEGORIES = [
  '主食',
  '蛋白質',
  '蔬菜',
  '便當/餐盒',
  '湯品',
  '飲品',
  '水果',
  '點心/零食',
  '其他'
];

export const MEAL_TYPES = [
  { id: 'BREAKFAST', label: '早餐', emoji: '🌅' },
  { id: 'LUNCH', label: '午餐', emoji: '☀️' },
  { id: 'DINNER', label: '晚餐', emoji: '🌙' },
  { id: 'SNACK', label: '點心', emoji: '🍎' }
];

export const WORKOUT_PRESETS = [
  { name: '肌力訓練', workoutType: '重量訓練', defaultMinutes: 45, kcalPerMinute: 5.5 },
  { name: '拉單槓', workoutType: '徒手肌力', defaultMinutes: 20, kcalPerMinute: 6.0 },
  { name: '騎單車', workoutType: '有氧騎行', defaultMinutes: 30, kcalPerMinute: 7.5 },
  { name: '快走', workoutType: '有氧步行', defaultMinutes: 30, kcalPerMinute: 4.5 },
  { name: '跑步', workoutType: '有氧跑步', defaultMinutes: 30, kcalPerMinute: 9.5 },
  { name: '核心／瑜珈', workoutType: '伸展核心', defaultMinutes: 30, kcalPerMinute: 3.5 }
];

export const DEFAULT_PROFILE = {
  age: 30,
  heightCm: 172,
  weightKg: 70,
  gender: 'MALE', // 'MALE' | 'FEMALE'
  bodyFatPercent: null,
  muscleMassKg: null,
  bmrFormulaMode: 'AUTO', // 'AUTO' | 'MIFFLIN' | 'KATCH_MCARDLE' | 'CUNNINGHAM' | 'CUSTOM'
  customBmrKcal: null,
  dailyActivityMultiplier: 1.15, // 1.15 (久坐辦公，預設) | 1.20 (一般日常) | 1.00 (僅純 BMR)
  bmrFloorEnabled: true, // 不低於 BMR 保護開關（預設開啟）
  targetWeightKg: null,
  targetWeeks: 12,
  dailyWorkoutGoalKcal: 350,
  dailyAdjustmentKcal: -300,
  macroMode: 'GRAMS_PER_KG', // 'GRAMS_PER_KG' | 'PERCENTAGE'
  // Rest day
  restProteinPerKg: 1.6,
  restFatPerKg: 0.8,
  proteinPercent: 30,
  fatPercent: 25,
  carbsPercent: 45,
  // Workout day
  workoutProteinPerKg: 2.0,
  workoutFatPerKg: 0.8,
  workoutProteinPercent: 35,
  workoutFatPercent: 25,
  workoutCarbsPercent: 40,
  workoutDayThresholdKcal: 250,
  dailyWaterGoalMl: 2500,
  dietaryPreferences: '減脂高蛋白、台灣外食與超商友善、少油炸少含糖飲料'
};

export function clamp(val, min, max) {
  return Math.min(max, Math.max(min, val));
}

export function sanitizeModelId(raw) {
  const cleaned = String(raw || '').trim().replace(/^models\//i, '');
  if (!cleaned) return DEFAULT_MODEL_ID;
  const lower = cleaned.toLowerCase();
  if (FORBIDDEN_LEGACY_PREFIXES.some((prefix) => lower.startsWith(prefix))) {
    return DEFAULT_MODEL_ID;
  }
  return cleaned;
}

export function formatOneDecimal(value) {
  const num = Number(value) || 0;
  if (Math.abs(num - Math.round(num)) < 0.05) {
    return String(Math.round(num));
  }
  return num.toFixed(1);
}

export function getMealTypeLabel(mealTypeId) {
  const found = MEAL_TYPES.find((m) => m.id === mealTypeId);
  return found ? found.label : '點心';
}

export function inferMealType(timestamp = Date.now()) {
  const d = new Date(timestamp);
  const h = d.getHours();
  if (h >= 5 && h <= 10) return 'BREAKFAST';
  if (h >= 11 && h <= 14) return 'LUNCH';
  if (h >= 17 && h <= 21) return 'DINNER';
  return 'SNACK';
}

export function normalizeMealType(raw, fallbackTs = Date.now()) {
  if (raw) {
    const clean = String(raw).trim();
    const match = MEAL_TYPES.find(
      (m) => m.id.toLowerCase() === clean.toLowerCase() || m.label === clean
    );
    if (match) return match.id;
  }
  return inferMealType(fallbackTs);
}

// ============================================================================
// Date Helpers (Local Timezone Safe)
// ============================================================================

export function toLocalDateIso(date = new Date()) {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function getTodayIso() {
  return toLocalDateIso(new Date());
}

export function parseLocalDateIso(iso) {
  const parts = String(iso || '').split('-').map(Number);
  if (parts.length !== 3 || parts.some((n) => !Number.isFinite(n))) {
    return new Date();
  }
  return new Date(parts[0], parts[1] - 1, parts[2], 12, 0, 0, 0);
}

export function shiftDateIso(iso, deltaDays) {
  const dt = parseLocalDateIso(iso);
  dt.setDate(dt.getDate() + deltaDays);
  return toLocalDateIso(dt);
}

export function formatDisplayDate(iso) {
  const dt = parseLocalDateIso(iso);
  const weekdays = ['日', '一', '二', '三', '四', '五', '六'];
  const today = getTodayIso();
  const yesterday = shiftDateIso(today, -1);
  const prefix = iso === today ? '今天 ' : iso === yesterday ? '昨天 ' : '';
  const m = dt.getMonth() + 1;
  const d = dt.getDate();
  return `${prefix}${m}/${d} (週${weekdays[dt.getDay()]})`;
}

export function formatTimeHHmm(timestamp) {
  const d = new Date(timestamp || Date.now());
  const hh = String(d.getHours()).padStart(2, '0');
  const mm = String(d.getMinutes()).padStart(2, '0');
  return `${hh}:${mm}`;
}

/**
 * Replaces ONLY year/month/day of an existing timestamp while strictly preserving HH:mm:ss.
 */
export function replaceDateKeepingTime(originalTimestamp, newDateIso) {
  const orig = new Date(originalTimestamp || Date.now());
  const parts = String(newDateIso || getTodayIso()).split('-').map(Number);
  if (parts.length !== 3 || parts.some((n) => !Number.isFinite(n))) {
    return orig.getTime();
  }
  const updated = new Date(
    parts[0],
    parts[1] - 1,
    parts[2],
    orig.getHours(),
    orig.getMinutes(),
    orig.getSeconds(),
    orig.getMilliseconds()
  );
  return updated.getTime();
}

// ============================================================================
// BMR, Weight Goal Plan, MET Catch-Up & Calorie Budget
// ============================================================================

/**
 * Normalizes dailyActivityMultiplier to a safe value (defaults to 1.15).
 */
export function getSafeActivityMultiplier(profile) {
  const raw = profile?.dailyActivityMultiplier;
  if (raw === null || raw === undefined || raw === '') return 1.15;
  const num = Number(raw);
  if (!Number.isFinite(num)) return 1.15;
  return clamp(Math.round(num * 100) / 100, 1.0, 2.0);
}

/**
 * Supports 4 BMR formulas + AUTO smart selection:
 *   1. Mifflin-St Jeor: 10*W + 6.25*H - 5*A + (MALE ? 5 : -161)
 *   2. Katch-McArdle:   370 + 21.6 * LBM, where LBM = W * (1 - bodyFat% / 100)
 *   3. Cunningham:      500 + 22 * LBM,   where LBM = W * (1 - bodyFat% / 100)
 *   4. Custom BMR:      Direct user-measured value (e.g. InBody)
 * Strictly NEVER substitutes skeletal muscleMassKg for LBM.
 */
export function calculateBmrDetails(profile) {
  const weightKg = Number(profile.weightKg) || 70;
  const heightCm = Number(profile.heightCm) || 172;
  const age = Number(profile.age) || 30;
  const bf =
    profile.bodyFatPercent !== null &&
    profile.bodyFatPercent !== '' &&
    profile.bodyFatPercent !== undefined
      ? Number(profile.bodyFatPercent)
      : null;
  const hasValidBf = bf !== null && Number.isFinite(bf) && bf > 0 && bf < 70;
  const lbm = hasValidBf ? weightKg * (1 - bf / 100) : null;
  const lbmRounded = lbm !== null ? Math.round(lbm * 10) / 10 : null;

  const muscleKg =
    profile.muscleMassKg !== null &&
    profile.muscleMassKg !== '' &&
    profile.muscleMassKg !== undefined
      ? Number(profile.muscleMassKg)
      : null;
  const hasValidMuscle = muscleKg !== null && Number.isFinite(muscleKg) && muscleKg > 0 && weightKg > 0;
  const skeletalMuscleRatePct = hasValidMuscle
    ? Math.round((muscleKg / weightKg) * 1000) / 10
    : null;
  const highMuscleThresholdPct = profile.gender === 'FEMALE' ? 34 : 42;
  const isHighMuscleRate =
    skeletalMuscleRatePct !== null && skeletalMuscleRatePct >= highMuscleThresholdPct;

  const customRaw =
    profile.customBmrKcal !== null &&
    profile.customBmrKcal !== '' &&
    profile.customBmrKcal !== undefined
      ? Number(profile.customBmrKcal)
      : null;
  const hasValidCustom = customRaw !== null && Number.isFinite(customRaw) && customRaw >= 500;

  const requestedMode = String(profile.bmrFormulaMode || 'AUTO').toUpperCase();
  const calcMifflin = () => {
    const base = 10 * weightKg + 6.25 * heightCm - 5 * age;
    const offset = profile.gender === 'FEMALE' ? -161 : 5;
    return Math.max(800, Math.round(base + offset));
  };

  let resolvedMode = requestedMode;
  let fallbackNotice = '';

  if (requestedMode === 'AUTO') {
    resolvedMode = hasValidBf ? 'KATCH_MCARDLE' : 'MIFFLIN';
  } else if (requestedMode === 'KATCH_MCARDLE' && !hasValidBf) {
    resolvedMode = 'MIFFLIN';
    fallbackNotice = '尚未填寫體脂率，暫以 Mifflin-St Jeor 計算';
  } else if (requestedMode === 'CUNNINGHAM' && !hasValidBf) {
    resolvedMode = 'MIFFLIN';
    fallbackNotice = 'Cunningham 需填寫體脂率以換算除脂體重（LBM），暫以 Mifflin-St Jeor 計算';
  } else if (requestedMode === 'CUSTOM' && !hasValidCustom) {
    resolvedMode = hasValidBf ? 'KATCH_MCARDLE' : 'MIFFLIN';
    fallbackNotice = '尚未填寫自訂實測 BMR，暫以系統公式計算';
  }

  let bmrKcal;
  let formulaName;
  let shortLabel;
  let formulaEquation;

  if (resolvedMode === 'CUSTOM') {
    bmrKcal = clamp(Math.round(customRaw), 500, 6000);
    formulaName = '自訂實測';
    shortLabel = '自訂';
    formulaEquation = `實測輸入 ${bmrKcal} kcal`;
  } else if (resolvedMode === 'CUNNINGHAM' && lbm !== null) {
    bmrKcal = Math.max(800, Math.round(500 + 22 * lbm));
    formulaName = 'Cunningham';
    shortLabel = 'CUN';
    formulaEquation = `500 + 22 × LBM ${lbmRounded} kg`;
  } else if (resolvedMode === 'KATCH_MCARDLE' && lbm !== null) {
    bmrKcal = Math.max(800, Math.round(370 + 21.6 * lbm));
    formulaName = 'Katch-McArdle';
    shortLabel = 'KM';
    formulaEquation = `370 + 21.6 × LBM ${lbmRounded} kg`;
  } else {
    bmrKcal = calcMifflin();
    formulaName = 'Mifflin-St Jeor';
    shortLabel = 'MSJ';
    formulaEquation = `10×${formatOneDecimal(weightKg)} + 6.25×${formatOneDecimal(heightCm)} − 5×${age} ${profile.gender === 'FEMALE' ? '− 161' : '+ 5'}`;
  }

  const shouldSuggestCunningham =
    isHighMuscleRate && resolvedMode !== 'CUNNINGHAM' && resolvedMode !== 'CUSTOM';

  return {
    bmrKcal,
    requestedMode,
    resolvedMode,
    formulaName,
    shortLabel,
    formulaEquation,
    leanBodyMassKg: lbmRounded,
    skeletalMuscleRatePct,
    highMuscleThresholdPct,
    isHighMuscleRate,
    shouldSuggestCunningham,
    fallbackNotice
  };
}

export function calculateWeightGoalPlan(profile) {
  const targetW = profile.targetWeightKg !== null && profile.targetWeightKg !== '' && profile.targetWeightKg !== undefined
    ? Number(profile.targetWeightKg)
    : null;
  if (targetW === null || !Number.isFinite(targetW) || targetW <= 20 || targetW >= 300) {
    return null;
  }

  const currentW = Number(profile.weightKg) || 70;
  const { bmrKcal } = calculateBmrDetails(profile);
  const activityMult = getSafeActivityMultiplier(profile);
  const kgToChange = currentW - targetW; // positive = weight loss, negative = gain
  const safeWeeks = clamp(Math.round(Number(profile.targetWeeks) || 12), 1, 200);
  const workoutGoal = clamp(Math.round(Number(profile.dailyWorkoutGoalKcal) || 350), 0, 3000);
  const dailyAdj = Number(profile.dailyAdjustmentKcal) || 0;

  const totalDeficitKcal = Math.round(kgToChange * 7700);
  const requiredDailyDeficit = Math.round(totalDeficitKcal / (safeWeeks * 7));
  const estimatedDailyTdeeWithWorkoutGoal = Math.round(bmrKcal * activityMult) + workoutGoal;
  const recommendedDailyIntakeKcal = estimatedDailyTdeeWithWorkoutGoal - requiredDailyDeficit;
  const isBelowBmrWarning = kgToChange > 0.05 && recommendedDailyIntakeKcal < bmrKcal;

  // Target date based on targetWeeks plan
  const plannedTargetDateIso = shiftDateIso(getTodayIso(), safeWeeks * 7);

  // Projected date based on current dailyAdjustmentKcal
  let projectedWeeksWithCurrentAdjustment = null;
  let projectedTargetDateIso = null;
  if (kgToChange > 0.05 && dailyAdj < 0) {
    const days = Math.max(1, Math.ceil(totalDeficitKcal / Math.abs(dailyAdj)));
    projectedWeeksWithCurrentAdjustment = Math.round((days / 7) * 10) / 10;
    projectedTargetDateIso = shiftDateIso(getTodayIso(), days);
  } else if (kgToChange < -0.05 && dailyAdj > 0) {
    const days = Math.max(1, Math.ceil(Math.abs(totalDeficitKcal) / dailyAdj));
    projectedWeeksWithCurrentAdjustment = Math.round((days / 7) * 10) / 10;
    projectedTargetDateIso = shiftDateIso(getTodayIso(), days);
  }

  return {
    currentWeightKg: currentW,
    targetWeightKg: targetW,
    kgToChange,
    targetWeeks: safeWeeks,
    totalDeficitKcal,
    requiredDailyDeficit,
    estimatedDailyTdeeWithWorkoutGoal,
    recommendedDailyIntakeKcal,
    bmrKcal,
    activityMultiplier: activityMult,
    isBelowBmrWarning,
    plannedTargetDateIso,
    projectedWeeksWithCurrentAdjustment,
    projectedTargetDateIso
  };
}

export function calculateMetCatchUpOptions(gapKcal, weightKg) {
  if (!gapKcal || gapKcal <= 0) return [];
  const safeWeight = clamp(Number(weightKg) || 70, 30, 220);
  const minsFor = (met) => {
    const kcalPerMin = Math.max(0.5, (met * 3.5 * safeWeight) / 200);
    return Math.max(1, Math.ceil(gapKcal / kcalPerMin));
  };
  return [
    { name: '快走', workoutType: '有氧步行', met: 4.3, estimatedMinutes: minsFor(4.3), targetKcal: gapKcal },
    { name: '居家徒手肌力／拉單槓', workoutType: '徒手肌力', met: 5.0, estimatedMinutes: minsFor(5.0), targetKcal: gapKcal },
    { name: '騎單車', workoutType: '有氧騎行', met: 6.0, estimatedMinutes: minsFor(6.0), targetKcal: gapKcal },
    { name: '慢跑', workoutType: '有氧跑步', met: 8.0, estimatedMinutes: minsFor(8.0), targetKcal: gapKcal }
  ];
}

export function calculateCalorieBudget(
  profile,
  entries = [],
  workoutLogs = [],
  manualWorkoutDayOverride = null,
  dailyActivity = null
) {
  const bmrDetails = calculateBmrDetails(profile);
  const bmr = bmrDetails.bmrKcal;
  const activityMult = getSafeActivityMultiplier(profile);
  const baseDailyBurn = Math.round(bmr * activityMult);

  // Synced daily activity (steps / activeKcal / totalKcal) with anti-double-counting
  const syncedSteps = Math.max(0, Math.round(Number(dailyActivity?.steps) || 0));
  const syncedActiveKcal =
    dailyActivity?.syncedActiveKcal !== null &&
    dailyActivity?.syncedActiveKcal !== undefined &&
    dailyActivity?.syncedActiveKcal !== '' &&
    Number(dailyActivity.syncedActiveKcal) > 0
      ? Math.round(Number(dailyActivity.syncedActiveKcal))
      : null;
  const syncedTotalKcal =
    dailyActivity?.totalKcal !== null &&
    dailyActivity?.totalKcal !== undefined &&
    dailyActivity?.totalKcal !== '' &&
    Number(dailyActivity.totalKcal) > 0
      ? Math.round(Number(dailyActivity.totalKcal))
      : null;

  // Rule: When both activeKcal and steps exist, prioritize activeKcal (never double-count steps)
  let syncedActivityBurn = 0;
  let syncedActivitySource = 'NONE'; // 'ACTIVE_KCAL' | 'STEPS' | 'NONE'
  if (syncedActiveKcal !== null && syncedActiveKcal > 0) {
    syncedActivityBurn = syncedActiveKcal;
    syncedActivitySource = 'ACTIVE_KCAL';
  } else if (syncedSteps > 0) {
    syncedActivityBurn = Math.round(syncedSteps * 0.04);
    syncedActivitySource = 'STEPS';
  }

  // Rule: Workouts marked includedInActiveKcal=true are display/trigger-only; only manual workouts add to TDEE
  const manualWorkoutKcal = Math.max(
    0,
    workoutLogs
      .filter((w) => !w.includedInActiveKcal)
      .reduce((sum, w) => sum + (Number(w.caloriesKcal) || 0), 0)
  );
  const includedWorkoutKcal = Math.max(
    0,
    workoutLogs
      .filter((w) => Boolean(w.includedInActiveKcal))
      .reduce((sum, w) => sum + (Number(w.caloriesKcal) || 0), 0)
  );

  const active = syncedActivityBurn + manualWorkoutKcal;

  // Watch totalKcal override mode: only when totalKcal >= BMR AND user opted in
  const canUseTotalKcalOverride = syncedTotalKcal !== null && syncedTotalKcal >= bmr;
  const isUsingTotalKcalOverride =
    Boolean(dailyActivity?.useTotalKcalOverride) && canUseTotalKcalOverride;

  const tdeeCalories = isUsingTotalKcalOverride
    ? syncedTotalKcal + manualWorkoutKcal
    : baseDailyBurn + syncedActivityBurn + manualWorkoutKcal;

  const adjustment = Number(profile.dailyAdjustmentKcal) || 0;
  const rawTargetCalories = tdeeCalories + adjustment;
  const bmrFloorEnabled =
    profile.bmrFloorEnabled !== undefined ? Boolean(profile.bmrFloorEnabled) : true;
  const isBmrFloorApplied = bmrFloorEnabled && rawTargetCalories < bmr;
  const targetCalories = isBmrFloorApplied ? bmr : Math.max(800, rawTargetCalories);

  const threshold = clamp(Number(profile.workoutDayThresholdKcal) || 250, 50, 2000);
  const isAutoWorkoutDay = workoutLogs.length > 0 || active >= threshold;
  const isWorkoutDay = manualWorkoutDayOverride !== null && manualWorkoutDayOverride !== undefined
    ? Boolean(manualWorkoutDayOverride)
    : isAutoWorkoutDay;

  const consumedCalories = entries.reduce((sum, e) => sum + (Number(e.calories) || 0), 0);
  const consumedProteinG = entries.reduce((sum, e) => sum + (Number(e.proteinGrams) || 0), 0);
  const consumedFatG = entries.reduce((sum, e) => sum + (Number(e.fatGrams) || 0), 0);
  const consumedCarbsG = entries.reduce((sum, e) => sum + (Number(e.carbsGrams) || 0), 0);

  let targetProteinG;
  let targetFatG;
  let targetCarbsG;

  if (profile.macroMode === 'GRAMS_PER_KG') {
    const pPerKg = isWorkoutDay ? Number(profile.workoutProteinPerKg) : Number(profile.restProteinPerKg);
    const fPerKg = isWorkoutDay ? Number(profile.workoutFatPerKg) : Number(profile.restFatPerKg);
    const weight = Number(profile.weightKg) || 70;
    targetProteinG = Math.max(30, Math.round(weight * (pPerKg || 1.6)));
    targetFatG = Math.max(20, Math.round(weight * (fPerKg || 0.8)));
    const remainingCarbsKcal = Math.max(100, targetCalories - targetProteinG * 4 - targetFatG * 9);
    targetCarbsG = Math.max(25, Math.round(remainingCarbsKcal / 4));
  } else {
    const pPct = isWorkoutDay ? Number(profile.workoutProteinPercent) : Number(profile.proteinPercent);
    const fPct = isWorkoutDay ? Number(profile.workoutFatPercent) : Number(profile.fatPercent);
    const cPct = isWorkoutDay ? Number(profile.workoutCarbsPercent) : Number(profile.carbsPercent);
    const sumPct = Math.max(1, (pPct || 30) + (fPct || 25) + (cPct || 45));
    targetProteinG = Math.max(30, Math.round((targetCalories * (pPct / sumPct)) / 4));
    targetFatG = Math.max(20, Math.round((targetCalories * (fPct / sumPct)) / 9));
    targetCarbsG = Math.max(25, Math.round((targetCalories * (cPct / sumPct)) / 4));
  }

  const workoutGoalKcal = Math.max(50, Number(profile.dailyWorkoutGoalKcal) || 350);
  const exerciseGapKcal = Math.max(0, workoutGoalKcal - active);

  // Transparent formula breakdown
  const adjSegment =
    adjustment < 0
      ? ` − 赤字 ${Math.abs(adjustment)}`
      : adjustment > 0
        ? ` + 盈餘 ${adjustment}`
        : '';

  let formulaCore;
  if (isUsingTotalKcalOverride) {
    const extraPart = manualWorkoutKcal > 0 ? ` + 手動運動 ${manualWorkoutKcal}` : '';
    formulaCore = `手錶總消耗 ${syncedTotalKcal}${extraPart}${adjSegment}`;
  } else {
    const multText = activityMult.toFixed(2);
    let activitySegment = '';
    if (syncedActivityBurn > 0 && manualWorkoutKcal > 0) {
      const srcTag = syncedActivitySource === 'STEPS' ? '(步數)' : '';
      activitySegment = ` + 活動 ${syncedActivityBurn}${srcTag} + 手動運動 ${manualWorkoutKcal}`;
    } else if (syncedActivityBurn > 0) {
      const srcTag = syncedActivitySource === 'STEPS' ? '(步數)' : '';
      activitySegment = ` + 活動 ${syncedActivityBurn}${srcTag}`;
    } else if (manualWorkoutKcal > 0) {
      activitySegment = ` + 活動 ${manualWorkoutKcal}`;
    } else {
      activitySegment = ` + 活動 0`;
    }
    formulaCore = `BMR ${bmr} × ${multText}${activitySegment}${adjSegment}`;
  }

  const formulaBreakdown = isBmrFloorApplied
    ? `${formulaCore} = ${rawTargetCalories} → BMR 保底 ${targetCalories} kcal`
    : `${formulaCore} = 今日預算 ${targetCalories} kcal`;

  const bmrFloorNote = isBmrFloorApplied
    ? `🛡️ 已啟用不低於 BMR 保底保護（原算式 ${rawTargetCalories} kcal 低於 BMR ${bmr} kcal），建議改由增加運動量來補足赤字。`
    : '';

  return {
    bmrCalories: bmr,
    bmrFormulaName: bmrDetails.formulaName,
    bmrShortLabel: bmrDetails.shortLabel,
    leanBodyMassKg: bmrDetails.leanBodyMassKg,
    skeletalMuscleRatePct: bmrDetails.skeletalMuscleRatePct,
    activityMultiplier: activityMult,
    baseDailyBurn,
    syncedSteps,
    syncedActiveKcal,
    syncedTotalKcal,
    syncedActivityBurn,
    syncedActivitySource,
    manualWorkoutKcal,
    includedWorkoutKcal,
    isUsingTotalKcalOverride,
    tdeeCalories,
    activeCalories: active,
    adjustmentCalories: adjustment,
    rawTargetCalories,
    bmrFloorEnabled,
    isBmrFloorApplied,
    bmrFloorNote,
    targetCalories,
    consumedCalories,
    remainingCalories: targetCalories - consumedCalories,
    targetProteinG,
    targetFatG,
    targetCarbsG,
    consumedProteinG,
    consumedFatG,
    consumedCarbsG,
    isWorkoutDay,
    isAutoWorkoutDay,
    isWorkoutDayManuallyOverridden: manualWorkoutDayOverride !== null && manualWorkoutDayOverride !== undefined,
    workoutGoalKcal,
    exerciseGapKcal,
    formulaBreakdown
  };
}
