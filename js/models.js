// ============================================================================
// VITA log — Domain Models, BMR/Weight Goal Math, Macro Budget & Date Helpers
// ============================================================================

export const APP_VERSION = 'v2.0.0';

export const DEFAULT_MODEL_ID = 'gemini-3.5-flash-lite';

export const DEFAULT_IOS_SHORTCUT_URL = './assets/VITA同步.shortcut';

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
  { id: 'AUTO', label: '自動智慧選擇（有體脂→Katch-McArdle；無→Mifflin-St Jeor）' },
  { id: 'KATCH_MCARDLE', label: 'Katch-McArdle（370 + 21.6 × LBM）' },
  { id: 'MIFFLIN', label: 'Mifflin-St Jeor（身高/體重/年齡/性別）' },
  { id: 'CUNNINGHAM', label: 'Cunningham（500 + 22 × LBM，適合低體脂高肌量・數值偏高）' },
  { id: 'CUSTOM', label: '自訂實測 BMR（如 InBody 實測值）' }
];

export const DAILY_ACTIVITY_MULTIPLIERS = [
  { value: 1.10, label: '1.10（有同步手錶／步數時推薦・僅補 10% TEF 防重複）' },
  { value: 1.20, label: '1.20（未同步手錶／步數之久坐日常基準）' },
  { value: 1.00, label: '1.00（純 BMR，不含 TEF）' }
];

export const PROTEIN_ACTIVITY_TIERS = [
  {
    id: 'SEDENTARY',
    label: '久坐／無運動習慣',
    desc: '維持體重 1.0 g/kg・減脂赤字中 1.25 g/kg',
    maintainPerKg: 1.0,
    deficitPerKg: 1.25,
    restPerKg: 1.25,
    workoutPerKg: 1.25
  },
  {
    id: 'LIGHT',
    label: '輕度活動／偶爾運動（每週 1～2 次）',
    desc: '休息日 1.3 g/kg・運動日 1.5 g/kg',
    restPerKg: 1.3,
    workoutPerKg: 1.5
  },
  {
    id: 'STRENGTH',
    label: '規律肌力訓練（每週 3 次以上）',
    desc: '休息日 1.6 g/kg・運動日 1.85 g/kg',
    restPerKg: 1.6,
    workoutPerKg: 1.85
  }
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

export const QUICK_ACTIVITY_PRESETS = [
  { id: 'walk', emoji: '🚶', name: '慢走 / 散步', workoutType: '日常步行', met: 2.8, defaultMinutes: 30 },
  { id: 'dog', emoji: '🐕', name: '遛狗', workoutType: '日常步行', met: 3.0, defaultMinutes: 20 },
  { id: 'bike', emoji: '🚴', name: '騎車 / 通勤', workoutType: '日常通勤', met: 4.5, defaultMinutes: 30 },
  { id: 'home_strength', emoji: '🏋️', name: '居家肌力 / 引體', workoutType: '徒手肌力', met: 4.5, defaultMinutes: 20 },
  { id: 'jog', emoji: '🏃', name: '慢跑', workoutType: '有氧跑步', met: 7.0, defaultMinutes: 30 },
  { id: 'chores', emoji: '🧹', name: '家務 / 陪玩', workoutType: '日常活動', met: 3.3, defaultMinutes: 30 }
];

export function calculateQuickActivityKcal(met, weightKg, minutes) {
  const safeMet = Math.max(1.0, Number(met) || 2.8);
  const safeWeight = clamp(Number(weightKg) || 70, 30, 220);
  const safeMin = Math.max(1, Number(minutes) || 15);
  return Math.max(1, Math.round(safeMet * safeWeight * (safeMin / 60)));
}

export const DEFAULT_PROFILE = {
  age: 30,
  heightCm: 172,
  weightKg: 70,
  gender: 'MALE', // 'MALE' | 'FEMALE'
  bodyFatPercent: null,
  muscleMassKg: null,
  bmrFormulaMode: 'AUTO', // 'AUTO' | 'MIFFLIN' | 'KATCH_MCARDLE' | 'CUNNINGHAM' | 'CUSTOM'
  customBmrKcal: null,
  dailyActivityMultiplier: 1.10, // 1.10 (預設，僅補 10% TEF 防重複) | 1.20 (未同步久坐基準) | 1.00 (純 BMR)
  bmrFloorEnabled: true, // 不低於 BMR 保護開關（預設開啟）
  activityHabitTier: 'STRENGTH', // 'SEDENTARY' | 'LIGHT' | 'STRENGTH'
  highBodyFatRefWeightEnabled: true, // 高體脂基準體重防灌水開關（預設開啟）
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
  workoutProteinPerKg: 1.85,
  workoutFatPerKg: 0.8,
  workoutProteinPercent: 35,
  workoutFatPercent: 25,
  workoutCarbsPercent: 40,
  workoutDayThresholdKcal: 250,
  dailyWaterGoalMl: 2500,
  dietaryPreferences: '減脂高蛋白、台灣外食與超商友善、少油炸少含糖飲料',
  iosShortcutName: 'VITA同步',
  themeStyle: 'emerald-dark',
  layoutDensity: 'comfort'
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
 * Normalizes dailyActivityMultiplier to a safe value (defaults to 1.10).
 */
export function getSafeActivityMultiplier(profile) {
  const raw = profile?.dailyActivityMultiplier;
  if (raw === null || raw === undefined || raw === '') return 1.10;
  const num = Number(raw);
  if (!Number.isFinite(num)) return 1.10;
  return clamp(Math.round(num * 100) / 100, 1.0, 2.0);
}

/**
 * Returns recommended protein g/kg preset for the selected activity habit tier.
 */
export function getProteinTierPreset(tierId, dailyAdjustmentKcal = 0) {
  const id = String(tierId || 'STRENGTH').toUpperCase();
  const isDeficit = Number(dailyAdjustmentKcal) < 0;
  if (id === 'SEDENTARY') {
    const val = isDeficit ? 1.25 : 1.0;
    return { id: 'SEDENTARY', restPerKg: val, workoutPerKg: val };
  }
  if (id === 'LIGHT') {
    return { id: 'LIGHT', restPerKg: 1.3, workoutPerKg: 1.5 };
  }
  return { id: 'STRENGTH', restPerKg: 1.6, workoutPerKg: 1.85 };
}

/**
 * Steps-to-kcal formula linked to body weight: steps * weightKg * 0.0005.
 */
export function calculateStepsKcal(steps, weightKg) {
  const s = Math.max(0, Math.round(Number(steps) || 0));
  const w = clamp(Number(weightKg) || 70, 25, 300);
  if (s <= 0) return 0;
  return Math.round(s * w * 0.0005);
}

/**
 * High body-fat reference weight anti-inflation helper:
 * When male BF > 25% or female BF > 32% (or targetWeightKg <= weightKg * 0.9),
 * caps reference weight to min(weightKg, LBM / 0.8), or min(weightKg, targetWeightKg) when BF is absent.
 */
export function calculateReferenceWeight(profile, leanBodyMassKg = null) {
  const weightKg = clamp(Number(profile.weightKg) || 70, 25, 300);
  const enabled =
    profile.highBodyFatRefWeightEnabled !== undefined
      ? Boolean(profile.highBodyFatRefWeightEnabled)
      : true;

  if (!enabled) {
    return { refWeightKg: weightKg, isCapped: false, reason: '' };
  }

  const bf =
    profile.bodyFatPercent !== null &&
    profile.bodyFatPercent !== '' &&
    profile.bodyFatPercent !== undefined
      ? Number(profile.bodyFatPercent)
      : null;
  const hasValidBf = bf !== null && Number.isFinite(bf) && bf > 0 && bf < 70;
  const bfThreshold = profile.gender === 'FEMALE' ? 32 : 25;
  const isHighBf = hasValidBf && bf > bfThreshold;

  const targetW =
    profile.targetWeightKg !== null &&
    profile.targetWeightKg !== '' &&
    profile.targetWeightKg !== undefined
      ? Number(profile.targetWeightKg)
      : null;
  const hasValidTarget = targetW !== null && Number.isFinite(targetW) && targetW > 20 && targetW < 300;
  const isSignificantTargetLower = hasValidTarget && targetW <= weightKg * 0.9;

  if (!isHighBf && !isSignificantTargetLower) {
    return { refWeightKg: weightKg, isCapped: false, reason: '' };
  }

  if (hasValidBf) {
    const lbm = leanBodyMassKg !== null ? leanBodyMassKg : weightKg * (1 - bf / 100);
    const capped = Math.min(weightKg, lbm / 0.8);
    const rounded = Math.round(capped * 10) / 10;
    if (rounded < weightKg - 0.05) {
      return {
        refWeightKg: rounded,
        isCapped: true,
        reason: isHighBf
          ? `體脂 ${formatOneDecimal(bf)}% > ${bfThreshold}%，基準體重取 LBM÷0.8 = ${formatOneDecimal(rounded)} kg`
          : `目標體重顯著低於現況，基準體重取 LBM÷0.8 = ${formatOneDecimal(rounded)} kg`
      };
    }
  } else if (hasValidTarget) {
    const capped = Math.min(weightKg, targetW);
    const rounded = Math.round(capped * 10) / 10;
    if (rounded < weightKg - 0.05) {
      return {
        refWeightKg: rounded,
        isCapped: true,
        reason: `無體脂率且目標體重顯著較低，基準體重取目標體重 ${formatOneDecimal(rounded)} kg`
      };
    }
  }

  return { refWeightKg: weightKg, isCapped: false, reason: '' };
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
  const weightKg = clamp(Number(profile.weightKg) || 70, 25, 300);
  const bmrDetails = calculateBmrDetails(profile);
  const bmr = bmrDetails.bmrKcal;
  const activityMult = getSafeActivityMultiplier(profile);
  const baseDailyBurn = Math.round(bmr * activityMult);

  // Synced daily activity (steps / activeKcal / totalKcal) with strict anti-double-counting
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

  // Strict priority: activeKcal ALWAYS overrides steps (never double-count).
  // When activeKcal is absent, steps kcal = steps * weightKg * 0.0005.
  let syncedActivityBurn = 0;
  let syncedActivitySource = 'NONE'; // 'ACTIVE_KCAL' | 'STEPS' | 'NONE'
  if (syncedActiveKcal !== null && syncedActiveKcal > 0) {
    syncedActivityBurn = syncedActiveKcal;
    syncedActivitySource = 'ACTIVE_KCAL';
  } else if (syncedSteps > 0) {
    syncedActivityBurn = calculateStepsKcal(syncedSteps, weightKg);
    syncedActivitySource = 'STEPS';
  }

  // Workouts marked includedInActiveKcal=true are display/trigger-only; only manual workouts add to TDEE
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

  // v3.0: Today's TDEE ALWAYS uses (BMR * static multiplier) + today's active burn.
  // Live same-day totalKcal is NEVER used to override today's budget (stored for historical report reference only).
  const isUsingTotalKcalOverride = false;
  const tdeeCalories = baseDailyBurn + active;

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

  // Reference weight with high body-fat anti-inflation cap
  const refWeight = calculateReferenceWeight(profile, bmrDetails.leanBodyMassKg);
  const refWeightKg = refWeight.refWeightKg;
  const fatFloorGrams = Math.round(refWeightKg * 0.65 * 10) / 10;

  let targetProteinG;
  let targetFatG;
  let targetCarbsG;
  let appliedProteinPerKg = null;

  if (profile.macroMode === 'PERCENTAGE') {
    const pPct = isWorkoutDay ? Number(profile.workoutProteinPercent) : Number(profile.proteinPercent);
    const fPct = isWorkoutDay ? Number(profile.workoutFatPercent) : Number(profile.fatPercent);
    const cPct = isWorkoutDay ? Number(profile.workoutCarbsPercent) : Number(profile.carbsPercent);
    const sumPct = Math.max(1, (pPct || 30) + (fPct || 25) + (cPct || 45));
    targetProteinG = Math.max(20, Math.round((targetCalories * ((pPct || 30) / sumPct)) / 4));
    const fatByPct = (targetCalories * ((fPct || 25) / sumPct)) / 9;
    targetFatG = Math.max(15, Math.round(Math.max(fatByPct, refWeightKg * 0.65)));
    targetCarbsG = Math.max(0, Math.round((targetCalories - targetProteinG * 4 - targetFatG * 9) / 4));
  } else {
    // Closed-loop scientific macro calculation:
    // P = refWeight * proteinPerKg
    // F = max(targetCalories * fatRatio(default 25%) / 9, refWeight * 0.65)
    // C = max(0, (targetCalories - P*4 - F*9) / 4)
    const tierPreset = getProteinTierPreset(profile.activityHabitTier, adjustment);
    const rawPPerKg = isWorkoutDay
      ? (profile.workoutProteinPerKg !== undefined && profile.workoutProteinPerKg !== null
          ? Number(profile.workoutProteinPerKg)
          : tierPreset.workoutPerKg)
      : (profile.restProteinPerKg !== undefined && profile.restProteinPerKg !== null
          ? Number(profile.restProteinPerKg)
          : tierPreset.restPerKg);
    appliedProteinPerKg = clamp(Number.isFinite(rawPPerKg) && rawPPerKg > 0 ? rawPPerKg : tierPreset.restPerKg, 0.6, 4.5);

    const fatPctRaw = isWorkoutDay
      ? Number(profile.workoutFatPercent ?? profile.fatPercent ?? 25)
      : Number(profile.fatPercent ?? 25);
    const fatRatio = clamp(Number.isFinite(fatPctRaw) && fatPctRaw > 0 ? fatPctRaw : 25, 15, 45) / 100;

    targetProteinG = Math.max(20, Math.round(refWeightKg * appliedProteinPerKg));
    const fatFromRatio = (targetCalories * fatRatio) / 9;
    const fatFromFloor = refWeightKg * 0.65;
    targetFatG = Math.max(15, Math.round(Math.max(fatFromRatio, fatFromFloor)));
    const remainingKcalForCarbs = targetCalories - targetProteinG * 4 - targetFatG * 9;
    targetCarbsG = Math.max(0, Math.round(remainingKcalForCarbs / 4));
  }

  const macroCaloriesSum = targetProteinG * 4 + targetFatG * 9 + targetCarbsG * 4;
  const macroCaloriesDiff = macroCaloriesSum - targetCalories;

  const workoutGoalKcal = Math.max(50, Number(profile.dailyWorkoutGoalKcal) || 350);
  const exerciseGapKcal = Math.max(0, workoutGoalKcal - active);

  // Transparent formula breakdown
  const adjSegment =
    adjustment < 0
      ? ` − 赤字 ${Math.abs(adjustment)}`
      : adjustment > 0
        ? ` + 盈餘 ${adjustment}`
        : '';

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
  const formulaCore = `BMR ${bmr} × ${multText}${activitySegment}${adjSegment}`;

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
    referenceWeightKg: refWeightKg,
    isRefWeightCapped: refWeight.isCapped,
    refWeightNote: refWeight.reason,
    appliedProteinPerKg,
    fatFloorGrams,
    targetProteinG,
    targetFatG,
    targetCarbsG,
    macroCaloriesSum,
    macroCaloriesDiff,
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

/**
 * 14-day empirical TDEE back-calculation calibration:
 * Requires >= 7 valid food-logged days AND >= 2 cross-day weight records within the last 14 days.
 * Empirical TDEE = avgDailyIntake - (weightDeltaKg * 7700 / spanDays).
 */
export function calculateEmpiricalTdee14d({
  dailyIntakes = [], // [{ dateKey, calories, formulaTdee }] within 14-day window
  weightRecords = [], // [{ dateKey, weightKg }] sorted ascending by dateKey within 14-day window
  fallbackFormulaTdee = 0
}) {
  const validFoodDays = dailyIntakes.filter((d) => Number(d.calories) > 0);
  const sortedWeights = [...weightRecords]
    .filter((w) => w.dateKey && Number(w.weightKg) > 20 && Number(w.weightKg) < 300)
    .sort((a, b) => (a.dateKey < b.dateKey ? -1 : a.dateKey > b.dateKey ? 1 : 0));

  const validFoodDaysCount = validFoodDays.length;
  const weightCount = sortedWeights.length;

  let spanDays = 0;
  let earliestWeight = null;
  let latestWeight = null;
  if (weightCount >= 2) {
    earliestWeight = sortedWeights[0];
    latestWeight = sortedWeights[weightCount - 1];
    const startDt = parseLocalDateIso(earliestWeight.dateKey);
    const endDt = parseLocalDateIso(latestWeight.dateKey);
    spanDays = Math.round((endDt.getTime() - startDt.getTime()) / (24 * 60 * 60 * 1000));
  }

  const isReady = validFoodDaysCount >= 7 && weightCount >= 2 && spanDays >= 1;
  const avgDailyIntake =
    validFoodDaysCount > 0
      ? Math.round(validFoodDays.reduce((s, d) => s + Number(d.calories), 0) / validFoodDaysCount)
      : 0;

  const formulaDaysWithTdee = validFoodDays.filter((d) => Number(d.formulaTdee) > 0);
  const avgFormulaTdee =
    formulaDaysWithTdee.length > 0
      ? Math.round(
          formulaDaysWithTdee.reduce((s, d) => s + Number(d.formulaTdee), 0) / formulaDaysWithTdee.length
        )
      : Math.round(Number(fallbackFormulaTdee) || 0);

  if (!isReady) {
    return {
      isReady: false,
      validFoodDaysCount,
      requiredFoodDays: 7,
      weightCount,
      requiredWeights: 2,
      spanDays,
      avgDailyIntake,
      avgFormulaTdee,
      earliestWeight,
      latestWeight,
      weightDeltaKg: null,
      empiricalTdee: null,
      diffFromFormula: null,
      insight: `累積滿 7 天飲食紀錄與 2 筆跨日體重後，將自動反推您的真實實測 TDEE。`
    };
  }

  const weightDeltaKg = Math.round((latestWeight.weightKg - earliestWeight.weightKg) * 10) / 10;
  const empiricalTdee = Math.round(avgDailyIntake - (weightDeltaKg * 7700) / spanDays);
  const diffFromFormula = empiricalTdee - avgFormulaTdee;

  let insight;
  if (Math.abs(diffFromFormula) <= 100) {
    insight = '✅ 實測 TDEE 與公式推估誤差在 ±100 kcal 內，目前設定相當精準！';
  } else if (diffFromFormula > 100) {
    insight = `📈 實測代謝比公式高約 ${diffFromFormula} kcal/日，若減重速度過快或常感飢餓，可適度調高靜態係數或設定自訂 BMR。`;
  } else {
    insight = `📉 實測代謝比公式低約 ${Math.abs(diffFromFormula)} kcal/日，建議留意烹調隱藏油脂記錄，或調低靜態係數／設定自訂 BMR 校正。`;
  }

  return {
    isReady: true,
    validFoodDaysCount,
    requiredFoodDays: 7,
    weightCount,
    requiredWeights: 2,
    spanDays,
    avgDailyIntake,
    avgFormulaTdee,
    earliestWeight,
    latestWeight,
    weightDeltaKg,
    empiricalTdee,
    diffFromFormula,
    insight
  };
}
