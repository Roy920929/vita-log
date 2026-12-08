// ============================================================================
// VITA log — Feature Modals (Settings, AI Preview, Label, Manual, Quick, Calib, Workout)
// ============================================================================

import {
  APP_VERSION,
  BMR_FORMULA_MODES,
  DAILY_ACTIVITY_MULTIPLIERS,
  DEFAULT_MODEL_ID,
  FOOD_CATEGORIES,
  MEAL_TYPES,
  PROTEIN_ACTIVITY_TIERS,
  WORKOUT_PRESETS,
  calculateBmrDetails,
  calculateCalorieBudget,
  calculateWeightGoalPlan,
  clamp,
  formatOneDecimal,
  formatTimeHHmm,
  getProteinTierPreset,
  getSafeActivityMultiplier,
  getTodayIso,
  inferMealType,
  replaceDateKeepingTime,
  sanitizeModelId
} from './models.js';
import {
  analyzeMealFromText,
  autoFillFoodNutrition,
  detectAvailableModels,
  recalculateMealAnalysis
} from './gemini.js';
import { store } from './storage.js';
import {
  escapeHtml,
  hideLoading,
  openModal,
  showErrorModal,
  showLoading,
  showToast
} from './ui-helpers.js';

function renderCategoryOptions(selected) {
  return FOOD_CATEGORIES.map(
    (c) => `<option value="${escapeHtml(c)}" ${c === selected ? 'selected' : ''}>${escapeHtml(c)}</option>`
  ).join('');
}

function renderMealTypeOptions(selected) {
  return MEAL_TYPES.map(
    (m) => `<option value="${m.id}" ${m.id === selected ? 'selected' : ''}>${m.emoji} ${m.label}</option>`
  ).join('');
}

// ============================================================================
// 1. Settings Modal (Gemini API, Body Comp BMR, Weight Goal, Dual Macros)
// ============================================================================

export function openSettingsModal({ onSaved }) {
  const profile = store.getProfile();
  const apiKey = store.getApiKey();
  const modelId = store.getModelId();

  openModal({
    title: '⚙️ 個人設定與代謝目標',
    bodyHtml: `
      <!-- Gemini API Section -->
      <div class="form-section">
        <div class="form-section-title">
          <span>Gemini API 連線（瀏覽器直連）</span>
          <span class="badge badge-ai">v1beta</span>
        </div>
        <div class="field">
          <label for="set-apikey">Gemini API Key（僅存於本機瀏覽器）</label>
          <input type="password" id="set-apikey" autocomplete="off" placeholder="貼上 AIza... 金鑰" value="${escapeHtml(apiKey)}">
        </div>
        <div class="field">
          <label for="set-model">使用模型（預設 ${DEFAULT_MODEL_ID}）</label>
          <input type="text" id="set-model" value="${escapeHtml(modelId)}" placeholder="${DEFAULT_MODEL_ID}">
          <span class="field-hint">每次請求具備 25 秒逾時保護；遇 HTTP 503/429/500 或逾時自動等待 1.5 秒重試，失敗或遇 404 時將自動降級切換備援視覺模型（不覆蓋您此處儲存的預設模型）。</span>
        </div>
        <button type="button" class="btn btn-tonal btn-sm" id="btn-test-gemini">🔍 測試連線 / 自動偵測可用模型</button>
        <div id="gemini-detect-box" class="alert-box hidden" style="white-space:pre-wrap;font-size:12.5px;"></div>
      </div>

      <!-- Body Composition & BMR -->
      <div class="form-section">
        <div class="form-section-title">
          <span>身體組成與基礎代謝（BMR）</span>
          <span id="bmr-formula-badge" class="badge badge-ai"></span>
        </div>
        <div class="form-row">
          <div class="field">
            <label for="set-gender">性別</label>
            <select id="set-gender">
              <option value="MALE" ${profile.gender === 'MALE' ? 'selected' : ''}>男性</option>
              <option value="FEMALE" ${profile.gender === 'FEMALE' ? 'selected' : ''}>女性</option>
            </select>
          </div>
          <div class="field">
            <label for="set-age">年齡（歲）</label>
            <input type="number" id="set-age" inputmode="numeric" min="10" max="120" value="${profile.age}">
          </div>
        </div>
        <div class="form-row">
          <div class="field">
            <label for="set-height">身高（cm）</label>
            <input type="number" id="set-height" inputmode="decimal" step="0.1" value="${profile.heightCm}">
          </div>
          <div class="field">
            <label for="set-weight">目前體重（kg）</label>
            <input type="number" id="set-weight" inputmode="decimal" step="0.1" value="${profile.weightKg}">
          </div>
        </div>
        <div class="form-row">
          <div class="field">
            <label for="set-bf">體脂率 %（選填）</label>
            <input type="number" id="set-bf" inputmode="decimal" step="0.1" placeholder="換算 LBM 除脂體重" value="${profile.bodyFatPercent ?? ''}">
          </div>
          <div class="field">
            <label for="set-muscle">骨骼肌／肌肉量 kg（選填）</label>
            <input type="number" id="set-muscle" inputmode="decimal" step="0.1" placeholder="自動換算骨骼肌率 %" value="${profile.muscleMassKg ?? ''}">
          </div>
        </div>
        <div class="field">
          <label for="set-bmr-mode">BMR 計算公式模式</label>
          <select id="set-bmr-mode">
            ${BMR_FORMULA_MODES.map(
              (m) => `<option value="${m.id}" ${(profile.bmrFormulaMode || 'AUTO') === m.id ? 'selected' : ''}>${escapeHtml(m.label)}</option>`
            ).join('')}
          </select>
        </div>
        <div class="field ${(profile.bmrFormulaMode || 'AUTO') === 'CUSTOM' ? '' : 'hidden'}" id="set-custom-bmr-wrap">
          <label for="set-custom-bmr">自訂實測 BMR（kcal，例：InBody 實測基礎代謝）</label>
          <input type="number" id="set-custom-bmr" inputmode="numeric" min="500" max="6000" placeholder="例如：1760" value="${profile.customBmrKcal ?? ''}">
        </div>
        <div id="bmr-cunningham-tip" class="hidden"></div>
        <div id="bmr-live-box" class="alert-box"></div>
        <div class="field">
          <label for="set-activity-mult">靜態活動係數（涵蓋食物產熱效應 TEF）</label>
          <select id="set-activity-mult">
            ${(() => {
              const currentMult = getSafeActivityMultiplier(profile);
              const options = [...DAILY_ACTIVITY_MULTIPLIERS];
              if (!options.some((o) => Math.abs(o.value - currentMult) < 0.005)) {
                options.push({
                  value: currentMult,
                  label: `${currentMult.toFixed(2)}（原設定值，建議改為 1.10 或 1.20）`
                });
              }
              return options
                .map((opt) => {
                  const isSel = Math.abs(currentMult - opt.value) < 0.005;
                  return `<option value="${opt.value.toFixed(2)}" ${isSel ? 'selected' : ''}>${escapeHtml(opt.label)}</option>`;
                })
                .join('');
            })()}
          </select>
        </div>
        <label class="checkbox-row">
          <input type="checkbox" id="set-bmr-floor" ${profile.bmrFloorEnabled !== false ? 'checked' : ''}>
          <span>🛡️ 不低於 BMR 保底保護開關（扣除赤字若低於 BMR 自動保底為 BMR）</span>
        </label>
      </div>

      <!-- Weight Goal Calculator -->
      <div class="form-section">
        <div class="form-section-title">
          <span>減重目標試算（7700 kcal / kg）</span>
        </div>
        <div class="form-row-3">
          <div class="field">
            <label for="set-target-weight">目標體重 kg</label>
            <input type="number" id="set-target-weight" inputmode="decimal" step="0.1" placeholder="如 65" value="${profile.targetWeightKg ?? ''}">
          </div>
          <div class="field">
            <label for="set-target-weeks">目標週數</label>
            <input type="number" id="set-target-weeks" inputmode="numeric" min="1" max="200" value="${profile.targetWeeks}">
          </div>
          <div class="field">
            <label for="set-workout-goal">每日運動目標</label>
            <input type="number" id="set-workout-goal" inputmode="numeric" min="50" max="3000" value="${profile.dailyWorkoutGoalKcal}">
          </div>
        </div>
        <div id="weight-plan-live-box"></div>
        <div class="form-row">
          <div class="field">
            <label for="set-adj">每日熱量調整（kcal）</label>
            <input type="number" id="set-adj" inputmode="text" value="${profile.dailyAdjustmentKcal}">
            <span class="field-hint">負數＝熱量赤字（如 -300），正數＝增肌盈餘</span>
          </div>
          <div class="field">
            <label for="set-water-goal">每日喝水目標（ml）</label>
            <input type="number" id="set-water-goal" inputmode="numeric" min="500" max="10000" step="100" value="${profile.dailyWaterGoalMl}">
          </div>
        </div>
      </div>

      <!-- Dual Macro Settings (Protein Tiers + High-BF Reference Cap + Closed-Loop Macros) -->
      <div class="form-section">
        <div class="form-section-title">
          <span>蛋白質分級與三大營養素閉合算法</span>
        </div>

        <div class="field">
          <label for="set-habit-tier">運動習慣／蛋白質分級（快速套用，仍可手動微調）</label>
          <select id="set-habit-tier">
            ${PROTEIN_ACTIVITY_TIERS.map(
              (t) => `<option value="${t.id}" ${(profile.activityHabitTier || 'STRENGTH') === t.id ? 'selected' : ''}>${escapeHtml(t.label)}（${escapeHtml(t.desc)}）</option>`
            ).join('')}
          </select>
        </div>

        <label class="checkbox-row">
          <input type="checkbox" id="set-high-bf-ref" ${profile.highBodyFatRefWeightEnabled !== false ? 'checked' : ''}>
          <span>⚖️ 高體脂基準體重防灌水（男體脂 > 25%／女 > 32% 自動取 min(體重, LBM÷0.8)）</span>
        </label>

        <div class="form-row">
          <div class="field">
            <label for="set-macro-mode">計算模式</label>
            <select id="set-macro-mode">
              <option value="GRAMS_PER_KG" ${profile.macroMode === 'GRAMS_PER_KG' ? 'selected' : ''}>科學閉合 (蛋白 g/kg＋脂肪 %/底線)</option>
              <option value="PERCENTAGE" ${profile.macroMode === 'PERCENTAGE' ? 'selected' : ''}>依熱量比例 (%)</option>
            </select>
          </div>
          <div class="field">
            <label for="set-workout-threshold">運動日自動門檻 (kcal)</label>
            <input type="number" id="set-workout-threshold" inputmode="numeric" min="50" max="2000" value="${profile.workoutDayThresholdKcal}">
          </div>
        </div>

        <div id="macro-gkg-fields" class="${profile.macroMode === 'GRAMS_PER_KG' ? '' : 'hidden'}">
          <div class="field-hint" style="margin-bottom:6px;color:var(--text-secondary);">蛋白質依基準體重計算；脂肪取 <code>max(熱量×脂肪比例, 基準體重×0.65g)</code> 守住荷爾蒙底線；碳水精準閉合剩餘熱量。</div>
          <div class="form-row-3" style="margin-bottom:8px;">
            <div class="field">
              <label for="set-rest-p-kg">休息日 蛋白 g/kg</label>
              <input type="number" id="set-rest-p-kg" inputmode="decimal" step="0.05" value="${profile.restProteinPerKg}">
            </div>
            <div class="field">
              <label for="set-work-p-kg">運動日 蛋白 g/kg</label>
              <input type="number" id="set-work-p-kg" inputmode="decimal" step="0.05" value="${profile.workoutProteinPerKg}">
            </div>
            <div class="field">
              <label for="set-fat-ratio">脂肪比例 %</label>
              <input type="number" id="set-fat-ratio" inputmode="numeric" min="15" max="45" value="${profile.fatPercent ?? 25}">
            </div>
          </div>
        </div>

        <div id="macro-pct-fields" class="${profile.macroMode === 'PERCENTAGE' ? '' : 'hidden'}">
          <div class="field-hint" style="margin-bottom:6px;font-weight:700;color:var(--text-secondary);">休息日熱量比例（%）</div>
          <div class="form-row-3" style="margin-bottom:10px;">
            <div class="field">
              <label for="set-rest-p-pct">蛋白 %</label>
              <input type="number" id="set-rest-p-pct" inputmode="numeric" value="${profile.proteinPercent}">
            </div>
            <div class="field">
              <label for="set-rest-f-pct">脂肪 %</label>
              <input type="number" id="set-rest-f-pct" inputmode="numeric" value="${profile.fatPercent}">
            </div>
            <div class="field">
              <label for="set-rest-c-pct">碳水 %</label>
              <input type="number" id="set-rest-c-pct" inputmode="numeric" value="${profile.carbsPercent}">
            </div>
          </div>
          <div class="field-hint" style="margin-bottom:6px;font-weight:700;color:var(--primary-bright);">運動日熱量比例（%）</div>
          <div class="form-row-3">
            <div class="field">
              <label for="set-work-p-pct">蛋白 %</label>
              <input type="number" id="set-work-p-pct" inputmode="numeric" value="${profile.workoutProteinPercent}">
            </div>
            <div class="field">
              <label for="set-work-f-pct">脂肪 %</label>
              <input type="number" id="set-work-f-pct" inputmode="numeric" value="${profile.workoutFatPercent}">
            </div>
            <div class="field">
              <label for="set-work-c-pct">碳水 %</label>
              <input type="number" id="set-work-c-pct" inputmode="numeric" value="${profile.workoutCarbsPercent}">
            </div>
          </div>
        </div>

        <div id="macro-closure-preview" class="alert-box"></div>
      </div>

      <!-- Dietary Preferences -->
      <div class="form-section">
        <div class="form-section-title"><span>AI 飲食偏好設定</span></div>
        <div class="field">
          <label for="set-pref">下一餐推薦參考偏好</label>
          <textarea id="set-pref" rows="2">${escapeHtml(profile.dietaryPreferences || '')}</textarea>
        </div>
        <div class="field">
          <label for="set-ios-shortcut-name">iOS 捷徑名稱（預設 VITA同步）</label>
          <input type="text" id="set-ios-shortcut-name" placeholder="VITA同步" value="${escapeHtml(profile.iosShortcutName || 'VITA同步')}">
        </div>
      </div>

      <!-- App Version Info -->
      <div class="form-section" style="align-items:center;text-align:center;">
        <div class="field-hint">
          VITA log 網頁版（iOS PWA）目前版本：<strong>${escapeHtml(APP_VERSION)}</strong>
        </div>
        <button type="button" class="btn btn-secondary btn-xs" id="btn-force-refresh-pwa">🔄 檢查並套用最新版（不清除個人資料）</button>
      </div>
    `,
    footerHtml: `
      <button type="button" class="btn btn-secondary" id="btn-set-cancel">取消</button>
      <button type="button" class="btn btn-primary" id="btn-set-save">儲存設定</button>
    `,
    onMount: ({ sheet, close }) => {
      const readDraftProfile = () => {
        const bfVal = sheet.querySelector('#set-bf').value.trim();
        const muscleVal = sheet.querySelector('#set-muscle').value.trim();
        const customBmrVal = sheet.querySelector('#set-custom-bmr').value.trim();
        const twVal = sheet.querySelector('#set-target-weight').value.trim();
        const macroMode = sheet.querySelector('#set-macro-mode').value;
        const fatRatioVal =
          macroMode === 'GRAMS_PER_KG'
            ? clamp(Number(sheet.querySelector('#set-fat-ratio')?.value) || 25, 15, 45)
            : clamp(Number(sheet.querySelector('#set-rest-f-pct')?.value) || 25, 10, 60);

        return {
          gender: sheet.querySelector('#set-gender').value,
          age: clamp(Number(sheet.querySelector('#set-age').value) || 30, 10, 120),
          heightCm: clamp(Number(sheet.querySelector('#set-height').value) || 172, 100, 250),
          weightKg: clamp(Number(sheet.querySelector('#set-weight').value) || 70, 25, 300),
          bodyFatPercent: bfVal === '' ? null : clamp(Number(bfVal), 3, 69),
          muscleMassKg: muscleVal === '' ? null : clamp(Number(muscleVal), 10, 150),
          bmrFormulaMode: sheet.querySelector('#set-bmr-mode').value || 'AUTO',
          customBmrKcal: customBmrVal === '' ? null : clamp(Math.round(Number(customBmrVal)), 500, 6000),
          dailyActivityMultiplier: clamp(Number(sheet.querySelector('#set-activity-mult').value) || 1.10, 1.0, 2.0),
          bmrFloorEnabled: Boolean(sheet.querySelector('#set-bmr-floor')?.checked),
          activityHabitTier: sheet.querySelector('#set-habit-tier')?.value || 'STRENGTH',
          highBodyFatRefWeightEnabled: Boolean(sheet.querySelector('#set-high-bf-ref')?.checked),
          targetWeightKg: twVal === '' ? null : clamp(Number(twVal), 25, 250),
          targetWeeks: clamp(Number(sheet.querySelector('#set-target-weeks').value) || 12, 1, 200),
          dailyWorkoutGoalKcal: clamp(Number(sheet.querySelector('#set-workout-goal').value) || 350, 50, 3000),
          dailyAdjustmentKcal: clamp(Number(sheet.querySelector('#set-adj').value) || 0, -1500, 1500),
          dailyWaterGoalMl: clamp(Number(sheet.querySelector('#set-water-goal').value) || 2500, 500, 10000),
          macroMode,
          workoutDayThresholdKcal: clamp(Number(sheet.querySelector('#set-workout-threshold').value) || 250, 50, 2000),
          restProteinPerKg: clamp(Number(sheet.querySelector('#set-rest-p-kg').value) || 1.6, 0.6, 4.0),
          restFatPerKg: profile.restFatPerKg ?? 0.8,
          workoutProteinPerKg: clamp(Number(sheet.querySelector('#set-work-p-kg').value) || 1.85, 0.6, 4.5),
          workoutFatPerKg: profile.workoutFatPerKg ?? 0.8,
          proteinPercent: clamp(Number(sheet.querySelector('#set-rest-p-pct').value) || 30, 10, 60),
          fatPercent: fatRatioVal,
          carbsPercent: clamp(Number(sheet.querySelector('#set-rest-c-pct').value) || 45, 5, 75),
          workoutProteinPercent: clamp(Number(sheet.querySelector('#set-work-p-pct').value) || 35, 10, 65),
          workoutFatPercent:
            macroMode === 'GRAMS_PER_KG'
              ? fatRatioVal
              : clamp(Number(sheet.querySelector('#set-work-f-pct').value) || 25, 10, 60),
          workoutCarbsPercent: clamp(Number(sheet.querySelector('#set-work-c-pct').value) || 40, 5, 75),
          dietaryPreferences: sheet.querySelector('#set-pref').value.trim(),
          iosShortcutName: sheet.querySelector('#set-ios-shortcut-name')?.value.trim() || 'VITA同步'
        };
      };

      const updateLiveCalculators = () => {
        const draft = readDraftProfile();
        sheet
          .querySelector('#set-custom-bmr-wrap')
          ?.classList.toggle('hidden', draft.bmrFormulaMode !== 'CUSTOM');

        const bmr = calculateBmrDetails(draft);
        const mult = getSafeActivityMultiplier(draft);
        const baseDaily = Math.round(bmr.bmrKcal * mult);
        const badge = sheet.querySelector('#bmr-formula-badge');
        const bmrBox = sheet.querySelector('#bmr-live-box');
        const cunTip = sheet.querySelector('#bmr-cunningham-tip');

        badge.textContent = bmr.formulaName;

        const muscleLine =
          bmr.skeletalMuscleRatePct !== null
            ? `<div style="margin-top:4px;">💪 骨骼肌率：<strong>${formatOneDecimal(bmr.skeletalMuscleRatePct)}%</strong>（${formatOneDecimal(draft.muscleMassKg)} ÷ ${formatOneDecimal(draft.weightKg)} kg${bmr.isHighMuscleRate ? '・高肌肉量族群' : ''}）</div>`
            : '';
        const lbmLine =
          bmr.leanBodyMassKg !== null
            ? `・除脂體重 LBM ${bmr.leanBodyMassKg} kg`
            : '';
        const fallbackLine = bmr.fallbackNotice
          ? `<div style="margin-top:4px;color:var(--warning);font-size:12px;">ℹ️ ${escapeHtml(bmr.fallbackNotice)}</div>`
          : '';

        bmrBox.innerHTML = `
          <div>基礎代謝 <strong>${bmr.bmrKcal} kcal/日</strong>（<strong>${escapeHtml(bmr.formulaName)}</strong>：${escapeHtml(bmr.formulaEquation)}${lbmLine}）</div>
          <div style="margin-top:4px;font-size:12.5px;color:var(--text-secondary);">日常靜態消耗（BMR × ${mult.toFixed(2)}）：<strong>${baseDaily} kcal/日</strong></div>
          ${muscleLine}
          ${fallbackLine}
        `;

        if (cunTip) {
          if (bmr.shouldSuggestCunningham) {
            cunTip.classList.remove('hidden');
            cunTip.innerHTML = `
              <div class="alert-box warn" style="display:flex;flex-direction:column;gap:6px;">
                <div>
                  🏋️ 您的骨骼肌率為 <strong>${formatOneDecimal(bmr.skeletalMuscleRatePct)}%</strong>（達${draft.gender === 'FEMALE' ? '女性 ≥ 34%' : '男性 ≥ 42%'}高肌肉量標準），建議切換為 <strong>Cunningham（500 + 22 × LBM）</strong>公式以避免基礎代謝低估！
                  ${bmr.leanBodyMassKg === null ? '<br><span style="font-size:12px;">（提醒：切換前請先填寫上方「體脂率 %」以準確換算除脂體重 LBM）</span>' : ''}
                </div>
                <div>
                  <button type="button" class="btn btn-warning btn-xs" id="btn-switch-cunningham">✨ 一鍵切換為 Cunningham 公式</button>
                </div>
              </div>
            `;
            cunTip.querySelector('#btn-switch-cunningham')?.addEventListener('click', () => {
              sheet.querySelector('#set-bmr-mode').value = 'CUNNINGHAM';
              updateLiveCalculators();
              showToast('已切換為 Cunningham 公式');
            });
          } else {
            cunTip.classList.add('hidden');
            cunTip.innerHTML = '';
          }
        }

        const macroPreview = sheet.querySelector('#macro-closure-preview');
        if (macroPreview) {
          const restPreview = calculateCalorieBudget(draft, [], [], false, null);
          const workPreview = calculateCalorieBudget(
            draft,
            [],
            [{ caloriesKcal: draft.dailyWorkoutGoalKcal || 350, includedInActiveKcal: false }],
            true,
            null
          );
          const refNote = restPreview.isRefWeightCapped
            ? `<div style="color:var(--primary-bright);font-size:12px;">⚖️ ${escapeHtml(restPreview.refWeightNote)}</div>`
            : `<div style="font-size:12px;color:var(--text-muted);">基準體重：${formatOneDecimal(restPreview.referenceWeightKg)} kg（荷爾蒙脂肪底線 ≥ ${formatOneDecimal(restPreview.fatFloorGrams)} g）</div>`;
          macroPreview.innerHTML = `
            <div style="display:flex;flex-direction:column;gap:4px;font-size:12.5px;">
              <strong>閉合試算預覽（誤差 ≤ ±5 kcal）</strong>
              ${refNote}
              <div>• 休息日（${restPreview.targetCalories} kcal）：P <strong>${restPreview.targetProteinG}g</strong> / F <strong>${restPreview.targetFatG}g</strong> / C <strong>${restPreview.targetCarbsG}g</strong>（合計 ${restPreview.macroCaloriesSum} kcal）</div>
              <div>• 運動日（含目標 ${draft.dailyWorkoutGoalKcal} kcal → ${workPreview.targetCalories} kcal）：P <strong>${workPreview.targetProteinG}g</strong> / F <strong>${workPreview.targetFatG}g</strong> / C <strong>${workPreview.targetCarbsG}g</strong>（合計 ${workPreview.macroCaloriesSum} kcal）</div>
            </div>
          `;
        }

        const plan = calculateWeightGoalPlan(draft);
        const planBox = sheet.querySelector('#weight-plan-live-box');
        if (!plan) {
          planBox.innerHTML = `<div class="field-hint">填寫「目標體重」後將自動試算總赤字、每日建議攝取上限與預計達標日。</div>`;
          return;
        }

        const isLoss = plan.kgToChange >= 0;
        const actionWord = isLoss ? '減重' : '增重';
        const diffKg = Math.abs(plan.kgToChange).toFixed(1);
        const suggestedAdj = -plan.requiredDailyDeficit;
        const suggestedAdjText = suggestedAdj >= 0 ? `+${suggestedAdj}` : `${suggestedAdj}`;

        planBox.innerHTML = `
          <div class="alert-box ${plan.isBelowBmrWarning ? 'warn' : ''}" style="display:flex;flex-direction:column;gap:6px;">
            <div>
              目標${actionWord} <strong>${diffKg} kg</strong>（共需 ${Math.abs(plan.totalDeficitKcal).toLocaleString()} kcal）
            </div>
            <div>
              • 每日需${isLoss ? '赤字' : '盈餘'}：<strong>${Math.abs(plan.requiredDailyDeficit)} kcal/日</strong>（含係數 ${plan.activityMultiplier.toFixed(2)} 與運動目標 TDEE 約 ${plan.estimatedDailyTdeeWithWorkoutGoal} kcal）<br>
              • 建議每日攝取上限：<strong>${plan.recommendedDailyIntakeKcal} kcal</strong><br>
              • 按計畫（${plan.targetWeeks} 週）預計達標日：<strong>${plan.plannedTargetDateIso}</strong>
              ${
                plan.projectedTargetDateIso
                  ? `<br>• 按目前設定調整（${draft.dailyAdjustmentKcal} kcal/日）預估達標：<strong>${plan.projectedTargetDateIso}</strong>（約 ${plan.projectedWeeksWithCurrentAdjustment} 週）`
                  : ''
              }
            </div>
            ${
              plan.isBelowBmrWarning
                ? `<div style="font-weight:700;color:#fb923c;">⚠️ 防掉肌提醒：建議攝取上限（${plan.recommendedDailyIntakeKcal} kcal）低於您的 BMR（${plan.bmrKcal} kcal），長期過低可能導致肌肉流失與代謝下降，建議拉長週數或適度提高運動目標！</div>`
                : ''
            }
            <div>
              <button type="button" class="btn btn-tonal btn-xs" id="btn-apply-suggested-adj">✨ 一鍵套用建議每日調整（${suggestedAdjText} kcal）</button>
            </div>
          </div>
        `;

        planBox.querySelector('#btn-apply-suggested-adj')?.addEventListener('click', () => {
          sheet.querySelector('#set-adj').value = String(clamp(suggestedAdj, -1500, 1500));
          updateLiveCalculators();
          showToast(`已套用建議每日熱量調整：${suggestedAdjText} kcal`);
        });
      };

      // Protein activity tier quick-apply
      sheet.querySelector('#set-habit-tier')?.addEventListener('change', (e) => {
        const adj = Number(sheet.querySelector('#set-adj').value) || 0;
        const preset = getProteinTierPreset(e.target.value, adj);
        sheet.querySelector('#set-rest-p-kg').value = String(preset.restPerKg);
        sheet.querySelector('#set-work-p-kg').value = String(preset.workoutPerKg);
        updateLiveCalculators();
        showToast(`已套用分級蛋白質：休息日 ${preset.restPerKg} / 運動日 ${preset.workoutPerKg} g/kg`);
      });

      // Keep SEDENTARY tier protein synced when deficit sign toggles (1.0 maintain vs 1.25 deficit)
      sheet.querySelector('#set-adj')?.addEventListener('change', () => {
        if (sheet.querySelector('#set-habit-tier')?.value === 'SEDENTARY') {
          const curRest = Number(sheet.querySelector('#set-rest-p-kg').value);
          const curWork = Number(sheet.querySelector('#set-work-p-kg').value);
          if ((curRest === 1.0 || curRest === 1.25) && curRest === curWork) {
            const preset = getProteinTierPreset('SEDENTARY', Number(sheet.querySelector('#set-adj').value) || 0);
            sheet.querySelector('#set-rest-p-kg').value = String(preset.restPerKg);
            sheet.querySelector('#set-work-p-kg').value = String(preset.workoutPerKg);
            updateLiveCalculators();
          }
        }
      });

      // Mode switcher
      sheet.querySelector('#set-macro-mode')?.addEventListener('change', (e) => {
        const isGkg = e.target.value === 'GRAMS_PER_KG';
        sheet.querySelector('#macro-gkg-fields').classList.toggle('hidden', !isGkg);
        sheet.querySelector('#macro-pct-fields').classList.toggle('hidden', isGkg);
        updateLiveCalculators();
      });

      [
        '#set-gender',
        '#set-age',
        '#set-height',
        '#set-weight',
        '#set-bf',
        '#set-muscle',
        '#set-bmr-mode',
        '#set-custom-bmr',
        '#set-activity-mult',
        '#set-bmr-floor',
        '#set-high-bf-ref',
        '#set-rest-p-kg',
        '#set-work-p-kg',
        '#set-fat-ratio',
        '#set-rest-p-pct',
        '#set-rest-f-pct',
        '#set-rest-c-pct',
        '#set-work-p-pct',
        '#set-work-f-pct',
        '#set-work-c-pct',
        '#set-target-weight',
        '#set-target-weeks',
        '#set-workout-goal',
        '#set-adj'
      ].forEach((sel) => {
        sheet.querySelector(sel)?.addEventListener('input', updateLiveCalculators);
        sheet.querySelector(sel)?.addEventListener('change', updateLiveCalculators);
      });

      // Gemini Connection Test & Model Detection
      sheet.querySelector('#btn-test-gemini')?.addEventListener('click', async () => {
        const key = sheet.querySelector('#set-apikey').value.trim();
        const box = sheet.querySelector('#gemini-detect-box');
        showLoading('正在測試 Gemini API 連線...', '查詢 v1beta/models 並篩選最佳視覺模型');
        try {
          const result = await detectAvailableModels(key);
          hideLoading();
          sheet.querySelector('#set-model').value = result.selectedModel;
          box.textContent = result.statusDetail;
          box.classList.remove('hidden', 'danger');
          showToast(`已自動偵測最佳模型：${result.selectedModel}`);
        } catch (err) {
          hideLoading();
          showErrorModal(err);
        }
      });

      sheet.querySelector('#btn-force-refresh-pwa')?.addEventListener('click', async () => {
        showLoading('正在檢查最新版本...', '僅刷新靜態快取，完整保留您的本機飲食與設定資料');
        try {
          if ('caches' in window) {
            const keys = await caches.keys();
            await Promise.all(keys.map((k) => caches.delete(k)));
          }
          if ('serviceWorker' in navigator) {
            const regs = await navigator.serviceWorker.getRegistrations();
            await Promise.all(regs.map((r) => r.update().catch(() => {})));
          }
        } catch {
          // Safe to proceed with reload
        }
        window.location.reload();
      });

      sheet.querySelector('#btn-set-cancel')?.addEventListener('click', close);
      sheet.querySelector('#btn-set-save')?.addEventListener('click', () => {
        const draft = readDraftProfile();
        const newKey = sheet.querySelector('#set-apikey').value.trim();
        const newModel = sanitizeModelId(sheet.querySelector('#set-model').value);
        store.saveProfile(draft);
        store.saveApiKey(newKey);
        store.saveModelId(newModel);
        showToast('個人設定已儲存');
        close();
        if (typeof onSaved === 'function') onSaved();
      });

      updateLiveCalculators();
    }
  });
}

// ============================================================================
// 2. AI Meal Preview & Confirm Modal (With Refinement Recalculate & Learning)
// ============================================================================

export function openMealPreviewModal({ analysisResult, targetDateIso, onSaved }) {
  let currentResult = analysisResult;
  let items = analysisResult.items.map((it) => ({ ...it }));
  let chosenDateIso = targetDateIso || getTodayIso();
  let chosenMealType = analysisResult.defaultMealType || inferMealType();

  openModal({
    title: '🍽️ AI 飲食分析預覽與確認',
    closeOnBackdrop: false,
    bodyHtml: `<div id="meal-preview-body"></div>`,
    footerHtml: `
      <button type="button" class="btn btn-secondary" id="btn-mp-cancel">取消</button>
      <button type="button" class="btn btn-primary" id="btn-mp-save">確認寫入紀錄</button>
    `,
    onMount: ({ sheet, bodyEl, close }) => {
      const container = bodyEl.querySelector('#meal-preview-body');

      const syncItemsFromDom = () => {
        container.querySelectorAll('[data-item-idx]').forEach((card) => {
          const i = Number(card.getAttribute('data-item-idx'));
          if (!items[i]) return;
          items[i].selected = card.querySelector('.mp-sel')?.checked ?? true;
          items[i].name = card.querySelector('.mp-name')?.value.trim() || items[i].name;
          items[i].category = card.querySelector('.mp-cat')?.value || items[i].category;
          items[i].weightGrams = Math.max(0, Number(card.querySelector('.mp-grams')?.value) || 0);
          items[i].calories = Math.max(0, Math.round(Number(card.querySelector('.mp-kcal')?.value) || 0));
          items[i].proteinGrams = Math.max(0, Number(card.querySelector('.mp-p')?.value) || 0);
          items[i].fatGrams = Math.max(0, Number(card.querySelector('.mp-f')?.value) || 0);
          items[i].carbsGrams = Math.max(0, Number(card.querySelector('.mp-c')?.value) || 0);
          items[i].calibrationNote = card.querySelector('.mp-cal-note')?.value.trim() || '';
        });
        const dEl = container.querySelector('#mp-date');
        const mEl = container.querySelector('#mp-meal');
        if (dEl?.value) chosenDateIso = dEl.value;
        if (mEl?.value) chosenMealType = mEl.value;
      };

      const render = () => {
        const selectedItems = items.filter((it) => it.selected);
        const totalKcal = selectedItems.reduce((s, it) => s + (Number(it.calories) || 0), 0);
        const totalP = selectedItems.reduce((s, it) => s + (Number(it.proteinGrams) || 0), 0);

        container.innerHTML = `
          <div style="display:flex;flex-direction:column;gap:12px;">
            ${
              currentResult.imageDataUrl
                ? `<img src="${currentResult.imageDataUrl}" alt="餐點預覽" style="width:100%;max-height:190px;object-fit:cover;border-radius:14px;border:1px solid var(--border);">`
                : ''
            }
            <div class="alert-box">
              <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:8px;margin-bottom:4px;">
                <strong>分析摘要（已選 ${selectedItems.length} 項・${totalKcal} kcal・P ${formatOneDecimal(totalP)}g）</strong>
                <span class="badge ${currentResult.wasAutoSwitched ? 'badge-warn' : 'badge-ai'}">${escapeHtml(currentResult.modelDisplayLabel || currentResult.modelUsed)}</span>
              </div>
              <div style="font-size:12.5px;color:var(--text-secondary);">${escapeHtml(currentResult.overallSummary)}</div>
            </div>

            <!-- Date & Meal Type -->
            <div class="form-row">
              <div class="field">
                <label for="mp-date">寫入日期</label>
                <input type="date" id="mp-date" value="${escapeHtml(chosenDateIso)}">
              </div>
              <div class="field">
                <label for="mp-meal">餐別</label>
                <select id="mp-meal">${renderMealTypeOptions(chosenMealType)}</select>
              </div>
            </div>

            <!-- Refinement & Recalculate -->
            <div class="form-section">
              <div class="form-section-title">
                <span>✨ 補充說明並重算（去皮／醬另放／只吃一半）</span>
              </div>
              <div style="display:flex;gap:8px;">
                <input type="text" id="mp-refine-input" placeholder="例如：雞腿去皮、白飯只吃一半、無糖去冰">
                <button type="button" class="btn btn-tonal btn-sm" id="btn-mp-recalc" style="white-space:nowrap;">🔄 重算</button>
              </div>
              <div class="chip-scroll">
                ${['雞腿去皮', '醬另放不淋汁', '飯只吃一半', '飲料改無糖', '少油過水']
                  .map((txt) => `<button type="button" class="filter-chip mp-hint-chip" data-hint="${txt}">+ ${txt}</button>`)
                  .join('')}
              </div>
            </div>

            <!-- Items -->
            ${items
              .map(
                (it, idx) => `
                  <div class="preview-item-card ${it.selected ? '' : 'unchecked'}" data-item-idx="${idx}">
                    <div style="display:flex;align-items:center;gap:8px;">
                      <input type="checkbox" class="mp-sel" ${it.selected ? 'checked' : ''} aria-label="勾選項目">
                      <input type="text" class="mp-name" value="${escapeHtml(it.name)}" placeholder="食物名稱" style="flex:1;font-weight:700;">
                    </div>
                    <div class="form-row">
                      <div class="field">
                        <label>分類</label>
                        <select class="mp-cat">${renderCategoryOptions(it.category)}</select>
                      </div>
                      <div class="field">
                        <label>重量 (g)</label>
                        <input type="number" class="mp-grams" inputmode="decimal" step="1" value="${Math.round(it.weightGrams)}">
                      </div>
                    </div>
                    <div class="form-row-3" style="grid-template-columns:repeat(4,1fr);">
                      <div class="field">
                        <label>熱量</label>
                        <input type="number" class="mp-kcal" inputmode="numeric" value="${Math.round(it.calories)}">
                      </div>
                      <div class="field">
                        <label>蛋白 g</label>
                        <input type="number" class="mp-p" inputmode="decimal" step="0.1" value="${formatOneDecimal(it.proteinGrams)}">
                      </div>
                      <div class="field">
                        <label>脂肪 g</label>
                        <input type="number" class="mp-f" inputmode="decimal" step="0.1" value="${formatOneDecimal(it.fatGrams)}">
                      </div>
                      <div class="field">
                        <label>碳水 g</label>
                        <input type="number" class="mp-c" inputmode="decimal" step="0.1" value="${formatOneDecimal(it.carbsGrams)}">
                      </div>
                    </div>
                    ${
                      it.reasoning
                        ? `<div class="field-hint">💡 估算依據：${escapeHtml(it.reasoning)}</div>`
                        : ''
                    }
                    <div class="field">
                      <input type="text" class="mp-cal-note" value="${escapeHtml(it.calibrationNote || '')}" placeholder="選填：個人校準筆記（若修改數值將寫入 AI 學習記憶庫）">
                    </div>
                  </div>
                `
              )
              .join('')}

            <label class="checkbox-row">
              <input type="checkbox" id="mp-learn-check" checked>
              <span>若有修改估算數值或填寫筆記，自動讓 AI 學習此次修正</span>
            </label>
          </div>
        `;

        container.querySelectorAll('.mp-sel').forEach((cb) => {
          cb.addEventListener('change', () => {
            syncItemsFromDom();
            render();
          });
        });

        container.querySelectorAll('.mp-hint-chip').forEach((chip) => {
          chip.addEventListener('click', () => {
            const input = container.querySelector('#mp-refine-input');
            const hint = chip.getAttribute('data-hint');
            input.value = input.value.trim() ? `${input.value.trim()}、${hint}` : hint;
            input.focus();
          });
        });

        container.querySelector('#btn-mp-recalc')?.addEventListener('click', async () => {
          syncItemsFromDom();
          const note = container.querySelector('#mp-refine-input').value.trim();
          if (!note) {
            showToast('請先輸入補充說明再重算');
            return;
          }
          showLoading('AI 重新計算中...', `套用補充細節：${note}`);
          try {
            const recalc = await recalculateMealAnalysis({
              apiKey: store.getApiKey(),
              modelId: store.getModelId(),
              currentResult,
              currentItems: items,
              refinementNote: note,
              calibrations: store.getCalibrations(20),
              onStatusUpdate: (sub) => showLoading('AI 重新計算中...', sub)
            });
            hideLoading();
            currentResult = recalc;
            items = recalc.items.map((it) => ({ ...it }));
            render();
            showToast('已依補充說明完成重算！');
          } catch (err) {
            hideLoading();
            showErrorModal(err);
          }
        });
      };

      sheet.querySelector('#btn-mp-cancel')?.addEventListener('click', close);
      sheet.querySelector('#btn-mp-save')?.addEventListener('click', () => {
        syncItemsFromDom();
        const selected = items.filter((it) => it.selected && it.name.trim());
        if (selected.length === 0) {
          showToast('請至少勾選一筆食物');
          return;
        }
        const shouldLearn = container.querySelector('#mp-learn-check')?.checked ?? true;
        const baseNow = Date.now();
        const targetTs = replaceDateKeepingTime(baseNow, chosenDateIso);

        let learnedCount = 0;
        selected.forEach((it, idx) => {
          store.addFoodEntry({
            dateIso: chosenDateIso,
            name: it.name,
            category: it.category,
            mealType: chosenMealType,
            weightGrams: it.weightGrams,
            calories: it.calories,
            proteinGrams: it.proteinGrams,
            fatGrams: it.fatGrams,
            carbsGrams: it.carbsGrams,
            note: it.reasoning || '',
            sourceType: currentResult.sourceType || 'AI_MEAL',
            aiOriginalGrams: it.aiOriginalGrams,
            aiOriginalCalories: it.aiOriginalCalories,
            createdAt: targetTs + idx
          });

          const modified =
            it.name.trim() !== String(it.aiOriginalName || '').trim() ||
            Math.abs(it.weightGrams - (it.aiOriginalGrams || 0)) >= 1 ||
            it.calories !== (it.aiOriginalCalories || 0) ||
            Boolean(it.calibrationNote);

          if (shouldLearn && modified) {
            store.upsertCalibration({
              category: it.category,
              foodName: it.name,
              aiGrams: it.aiOriginalGrams,
              aiCalories: it.aiOriginalCalories,
              userGrams: it.weightGrams,
              userCalories: it.calories,
              note: it.calibrationNote || '預覽確認時手動微調'
            });
            learnedCount++;
          }
        });

        showToast(
          learnedCount > 0
            ? `已寫入 ${selected.length} 筆飲食，並學習 ${learnedCount} 條校準規則`
            : `已寫入 ${selected.length} 筆飲食紀錄`
        );
        close();
        if (typeof onSaved === 'function') onSaved(chosenDateIso);
      });

      render();
    }
  });
}

// ============================================================================
// 3. Nutrition Label Modal (Fractional Serving Conversion & Warnings)
// ============================================================================

export function openNutritionLabelModal({ labelResult, targetDateIso, onSaved }) {
  let servings = 1.0;
  let chosenDateIso = targetDateIso || getTodayIso();
  let chosenMealType = inferMealType();

  openModal({
    title: '🏷️ 營養標示與成分表分析',
    closeOnBackdrop: false,
    bodyHtml: `<div id="label-modal-body"></div>`,
    footerHtml: `
      <button type="button" class="btn btn-secondary" id="btn-lbl-cancel">取消</button>
      <button type="button" class="btn btn-primary" id="btn-lbl-save">寫入飲食紀錄</button>
    `,
    onMount: ({ sheet, bodyEl, close }) => {
      const container = bodyEl.querySelector('#label-modal-body');

      const updateComputed = () => {
        const mult = Math.max(0.05, Number(container.querySelector('#lbl-servings')?.value) || 1);
        servings = mult;
        const grams = labelResult.servingSizeGrams * mult;
        const kcal = Math.round(labelResult.perServingCalories * mult);
        const p = labelResult.perServingProtein * mult;
        const f = labelResult.perServingFat * mult;
        const c = labelResult.perServingCarbs * mult;
        const sugar = labelResult.perServingSugar * mult;
        const sodium = Math.round(labelResult.perServingSodiumMg * mult);

        const preview = container.querySelector('#lbl-calc-preview');
        if (preview) {
          preview.innerHTML = `
            <div class="budget-stats-row" style="margin-top:0;">
              <div class="mini-stat">
                <div class="mini-stat-label">總熱量 (${formatOneDecimal(grams)}g)</div>
                <div class="mini-stat-value" style="color:var(--primary-bright)">${kcal} kcal</div>
              </div>
              <div class="mini-stat">
                <div class="mini-stat-label">P / F / C</div>
                <div class="mini-stat-value" style="font-size:13px;">${formatOneDecimal(p)} / ${formatOneDecimal(f)} / ${formatOneDecimal(c)} g</div>
              </div>
              <div class="mini-stat">
                <div class="mini-stat-label">糖 / 鈉</div>
                <div class="mini-stat-value" style="font-size:13px;">${formatOneDecimal(sugar)}g / ${sodium}mg</div>
              </div>
            </div>
          `;
        }
      };

      container.innerHTML = `
        <div style="display:flex;flex-direction:column;gap:12px;">
          ${
            labelResult.imageDataUrl
              ? `<img src="${labelResult.imageDataUrl}" alt="營養標示" style="width:100%;max-height:160px;object-fit:cover;border-radius:12px;border:1px solid var(--border);">`
              : ''
          }
          <div class="alert-box">
            <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:8px;margin-bottom:4px;">
              <strong>${escapeHtml(labelResult.conversionNote)}</strong>
              <span class="badge ${labelResult.wasAutoSwitched ? 'badge-warn' : 'badge-ai'}">${escapeHtml(labelResult.modelDisplayLabel || labelResult.modelUsed)}</span>
            </div>
          </div>

          ${
            labelResult.warnings.length > 0
              ? `<div style="display:flex;flex-direction:column;gap:6px;">
                  ${labelResult.warnings
                    .map(
                      (w) => `
                        <div class="alert-box ${w.level === 'HIGH' ? 'danger' : 'warn'}">
                          <strong>⚠️ ${escapeHtml(w.type)}</strong>：${escapeHtml(w.detail)}
                        </div>
                      `
                    )
                    .join('')}
                </div>`
              : `<div class="alert-box">✅ 未檢出明顯高糖、高鈉或高風險添加物警示。</div>`
          }

          <div class="form-row">
            <div class="field">
              <label for="lbl-name">品名</label>
              <input type="text" id="lbl-name" value="${escapeHtml(labelResult.productName)}">
            </div>
            <div class="field">
              <label for="lbl-cat">分類</label>
              <select id="lbl-cat">${renderCategoryOptions(labelResult.category)}</select>
            </div>
          </div>

          <div class="form-section">
            <div class="form-section-title">
              <span>食用份數換算（支援小數份數）</span>
              <span class="field-hint">全包裝含 ${formatOneDecimal(labelResult.servingsPerContainer)} 份</span>
            </div>
            <div class="chip-scroll">
              ${[0.5, 1, 1.5, 2, labelResult.servingsPerContainer]
                .filter((v, idx, arr) => v > 0 && arr.indexOf(v) === idx)
                .map(
                  (v) => `<button type="button" class="filter-chip lbl-mult-btn" data-mult="${v}">${v === labelResult.servingsPerContainer && v !== 1 ? `整包 (${formatOneDecimal(v)}份)` : `${formatOneDecimal(v)} 份`}</button>`
                )
                .join('')}
            </div>
            <div class="field">
              <label for="lbl-servings">實際食用份數（例：0.5、1、1.5）</label>
              <input type="number" id="lbl-servings" inputmode="decimal" step="0.1" min="0.1" value="1">
            </div>
            <div id="lbl-calc-preview"></div>
          </div>

          <div class="form-row">
            <div class="field">
              <label for="lbl-date">寫入日期</label>
              <input type="date" id="lbl-date" value="${escapeHtml(chosenDateIso)}">
            </div>
            <div class="field">
              <label for="lbl-meal">餐別</label>
              <select id="lbl-meal">${renderMealTypeOptions(chosenMealType)}</select>
            </div>
          </div>

          <div class="form-section">
            <div class="form-section-title"><span>成分表摘要</span></div>
            <div class="field-hint" style="line-height:1.5;color:var(--text-secondary);">${escapeHtml(labelResult.ingredientsSummary)}</div>
          </div>
        </div>
      `;

      container.querySelector('#lbl-servings')?.addEventListener('input', updateComputed);
      container.querySelectorAll('.lbl-mult-btn').forEach((btn) => {
        btn.addEventListener('click', () => {
          container.querySelector('#lbl-servings').value = btn.getAttribute('data-mult');
          updateComputed();
        });
      });

      sheet.querySelector('#btn-lbl-cancel')?.addEventListener('click', close);
      sheet.querySelector('#btn-lbl-save')?.addEventListener('click', () => {
        const name = container.querySelector('#lbl-name').value.trim() || labelResult.productName;
        const category = container.querySelector('#lbl-cat').value;
        const dateIso = container.querySelector('#lbl-date').value || chosenDateIso;
        const mealType = container.querySelector('#lbl-meal').value;
        const mult = Math.max(0.05, Number(container.querySelector('#lbl-servings').value) || 1);

        store.addFoodEntry({
          dateIso,
          name: mult === 1 ? name : `${name} (${formatOneDecimal(mult)}份)`,
          category,
          mealType,
          weightGrams: Math.round(labelResult.servingSizeGrams * mult),
          calories: Math.round(labelResult.perServingCalories * mult),
          proteinGrams: Number((labelResult.perServingProtein * mult).toFixed(1)),
          fatGrams: Number((labelResult.perServingFat * mult).toFixed(1)),
          carbsGrams: Number((labelResult.perServingCarbs * mult).toFixed(1)),
          note: `成分表掃描・糖${formatOneDecimal(labelResult.perServingSugar * mult)}g・鈉${Math.round(labelResult.perServingSodiumMg * mult)}mg`,
          sourceType: 'AI_LABEL',
          createdAt: replaceDateKeepingTime(Date.now(), dateIso)
        });

        showToast('已從營養標示寫入飲食紀錄');
        close();
        if (typeof onSaved === 'function') onSaved(dateIso);
      });

      updateComputed();
    }
  });
}

// ============================================================================
// 4. Natural Language Text / Voice Meal Input Modal
// ============================================================================

export function openTextMealModal({ targetDateIso, onAnalyzed }) {
  const SpeechRec = window.SpeechRecognition || window.webkitSpeechRecognition || null;
  let recognition = null;
  let listening = false;

  openModal({
    title: '🗣️ 一句話文字／語音記飲食',
    bodyHtml: `
      <div class="field">
        <label for="txt-meal-input">描述您剛剛吃了什麼（支援口語與台灣外食／超商品項）</label>
        <textarea id="txt-meal-input" rows="4" placeholder="例如：7-11 舒肥雞胸肉一份＋無糖豆漿 400ml＋茶葉蛋兩顆"></textarea>
      </div>
      <div style="display:flex;gap:8px;align-items:center;">
        ${
          SpeechRec
            ? `<button type="button" class="btn btn-tonal btn-sm" id="btn-voice-rec">🎙️ 語音輸入</button>`
            : `<span class="field-hint">💡 iPhone Safari 可直接點鍵盤右下角 🎤 麥克風進行中文語音聽寫</span>`
        }
      </div>
      <div class="form-section">
        <div class="form-section-title"><span>快速範例</span></div>
        <div class="chip-scroll">
          ${[
            '超商無糖拿鐵中杯＋茶葉蛋兩顆',
            '去皮滷雞腿便當、飯吃一半、三樣配菜',
            '水煮雞胸肉 150g＋烤地瓜中條＋燙青菜',
            '乾意麵一碗＋燙空心菜＋滷蛋一顆'
          ]
            .map((ex) => `<button type="button" class="filter-chip txt-ex-chip" data-ex="${escapeHtml(ex)}">${escapeHtml(ex)}</button>`)
            .join('')}
        </div>
      </div>
    `,
    footerHtml: `
      <button type="button" class="btn btn-secondary" id="btn-txt-cancel">取消</button>
      <button type="button" class="btn btn-primary" id="btn-txt-go">✨ 送出 AI 分析</button>
    `,
    onMount: ({ sheet, close }) => {
      const input = sheet.querySelector('#txt-meal-input');
      sheet.querySelectorAll('.txt-ex-chip').forEach((chip) => {
        chip.addEventListener('click', () => {
          input.value = chip.getAttribute('data-ex');
          input.focus();
        });
      });

      const voiceBtn = sheet.querySelector('#btn-voice-rec');
      if (voiceBtn && SpeechRec) {
        voiceBtn.addEventListener('click', () => {
          if (listening && recognition) {
            recognition.stop();
            return;
          }
          recognition = new SpeechRec();
          recognition.lang = 'zh-TW';
          recognition.interimResults = false;
          recognition.onstart = () => {
            listening = true;
            voiceBtn.textContent = '⏹️ 聆聽中...點擊停止';
          };
          recognition.onresult = (e) => {
            const transcript = Array.from(e.results)
              .map((r) => r[0]?.transcript || '')
              .join('');
            if (transcript) {
              input.value = input.value.trim() ? `${input.value.trim()} ${transcript}` : transcript;
            }
          };
          recognition.onerror = (e) => {
            showToast(`語音辨識未完成（${e.error}），也可改用鍵盤麥克風`);
          };
          recognition.onend = () => {
            listening = false;
            voiceBtn.textContent = '🎙️ 語音輸入';
          };
          recognition.start();
        });
      }

      sheet.querySelector('#btn-txt-cancel')?.addEventListener('click', () => {
        if (listening && recognition) recognition.stop();
        close();
      });

      sheet.querySelector('#btn-txt-go')?.addEventListener('click', async () => {
        const text = input.value.trim();
        if (!text) {
          showToast('請先輸入餐點描述');
          return;
        }
        if (listening && recognition) recognition.stop();
        showLoading('AI 解析文字餐點中...', '套用個人校準庫並拆解單品營養素');
        try {
          const result = await analyzeMealFromText({
            apiKey: store.getApiKey(),
            modelId: store.getModelId(),
            mealDescription: text,
            calibrations: store.getCalibrations(20),
            onStatusUpdate: (sub) => showLoading('AI 解析文字餐點中...', sub)
          });
          hideLoading();
          close();
          if (typeof onAnalyzed === 'function') onAnalyzed(result, targetDateIso);
        } catch (err) {
          hideLoading();
          showErrorModal(err);
        }
      });
    },
    onClose: () => {
      if (listening && recognition) recognition.stop();
    }
  });
}

// ============================================================================
// 5. Manual Add / Edit Food Modal (AI Auto-Fill Locked Calories + Date Edit + Learn)
// ============================================================================

export function openManualFoodModal({ entry = null, targetDateIso, onSaved }) {
  const isEdit = Boolean(entry);
  const initDate = entry?.dateIso || targetDateIso || getTodayIso();
  const initMeal = entry?.mealType || inferMealType();
  const origTimeText = entry?.createdAt ? formatTimeHHmm(entry.createdAt) : null;

  openModal({
    title: isEdit ? '✏️ 編輯飲食紀錄' : '➕ 手動新增飲食',
    bodyHtml: `
      <div class="form-row">
        <div class="field">
          <label for="mf-date">紀錄日期${origTimeText ? `（保留原時間 ${origTimeText}）` : ''}</label>
          <input type="date" id="mf-date" value="${escapeHtml(initDate)}">
        </div>
        <div class="field">
          <label for="mf-meal">餐別</label>
          <select id="mf-meal">${renderMealTypeOptions(initMeal)}</select>
        </div>
      </div>

      <div class="field">
        <label for="mf-name">食物品名與份量</label>
        <input type="text" id="mf-name" placeholder="例如：去皮滷雞腿 1 隻、手搖微糖紅茶" value="${escapeHtml(entry?.name || '')}">
      </div>

      <div class="form-row">
        <div class="field">
          <label for="mf-cat">分類</label>
          <select id="mf-cat">${renderCategoryOptions(entry?.category || '其他')}</select>
        </div>
        <div class="field">
          <label for="mf-grams">重量 (g，選填)</label>
          <input type="number" id="mf-grams" inputmode="decimal" step="1" placeholder="選填" value="${entry ? Math.round(entry.weightGrams || 0) : ''}">
        </div>
      </div>

      <div class="form-section">
        <div class="form-section-title">
          <span>熱量與三大營養素</span>
          <button type="button" class="btn btn-tonal btn-xs" id="btn-mf-autofill">✨ AI 自動填寫營養素</button>
        </div>
        <div class="field-hint">可只填熱量直接儲存；若已填熱量而 P/F/C 留白，點擊 AI 自動填寫將「鎖定該熱量」反推 P/F/C！</div>
        <div class="form-row">
          <div class="field">
            <label for="mf-kcal">熱量 (kcal) *</label>
            <input type="number" id="mf-kcal" inputmode="numeric" placeholder="必填" value="${entry ? Math.round(entry.calories) : ''}">
          </div>
          <div class="field">
            <label for="mf-p">蛋白質 (g)</label>
            <input type="number" id="mf-p" inputmode="decimal" step="0.1" placeholder="留白可為 0" value="${entry ? formatOneDecimal(entry.proteinGrams) : ''}">
          </div>
        </div>
        <div class="form-row">
          <div class="field">
            <label for="mf-f">脂肪 (g)</label>
            <input type="number" id="mf-f" inputmode="decimal" step="0.1" placeholder="留白可為 0" value="${entry ? formatOneDecimal(entry.fatGrams) : ''}">
          </div>
          <div class="field">
            <label for="mf-c">碳水化合物 (g)</label>
            <input type="number" id="mf-c" inputmode="decimal" step="0.1" placeholder="留白可為 0" value="${entry ? formatOneDecimal(entry.carbsGrams) : ''}">
          </div>
        </div>
      </div>

      <div class="field">
        <label for="mf-note">備註（選填）</label>
        <input type="text" id="mf-note" placeholder="估算依據或備註" value="${escapeHtml(entry?.note || '')}">
      </div>

      ${
        isEdit
          ? `
            <div class="form-section">
              <label class="checkbox-row">
                <input type="checkbox" id="mf-learn">
                <span>🧠 讓 AI 學習此次修正（寫入個人校準庫）</span>
              </label>
              <div class="field hidden" id="mf-learn-note-wrap">
                <label for="mf-learn-note">個人校準筆記（例：我家飯碗固定 160g、這間雞腿固定去皮）</label>
                <input type="text" id="mf-learn-note" placeholder="選填：讓 AI 下次看到更準確">
              </div>
            </div>
          `
          : ''
      }
    `,
    footerHtml: `
      <button type="button" class="btn btn-secondary" id="btn-mf-cancel">取消</button>
      <button type="button" class="btn btn-primary" id="btn-mf-save">${isEdit ? '儲存變更' : '新增紀錄'}</button>
    `,
    onMount: ({ sheet, close }) => {
      const learnCheck = sheet.querySelector('#mf-learn');
      const learnWrap = sheet.querySelector('#mf-learn-note-wrap');
      learnCheck?.addEventListener('change', () => {
        learnWrap?.classList.toggle('hidden', !learnCheck.checked);
      });

      sheet.querySelector('#btn-mf-autofill')?.addEventListener('click', async () => {
        const name = sheet.querySelector('#mf-name').value.trim();
        if (!name) {
          showToast('請先輸入食物品名');
          return;
        }
        const rawGrams = sheet.querySelector('#mf-grams').value.trim();
        const rawKcal = sheet.querySelector('#mf-kcal').value.trim();
        const rawP = sheet.querySelector('#mf-p').value.trim();
        const rawF = sheet.querySelector('#mf-f').value.trim();
        const rawC = sheet.querySelector('#mf-c').value.trim();

        const kcalVal = rawKcal !== '' ? Number(rawKcal) : null;
        const macrosBlank =
          (rawP === '' || Number(rawP) === 0) &&
          (rawF === '' || Number(rawF) === 0) &&
          (rawC === '' || Number(rawC) === 0);
        const lockedCalories = kcalVal && kcalVal > 0 && macrosBlank ? Math.round(kcalVal) : null;

        showLoading(
          'AI 估算營養素中...',
          lockedCalories ? `鎖定 ${lockedCalories} kcal 反推 P / F / C` : `估算「${name}」的熱量與三大營養素`
        );
        try {
          const res = await autoFillFoodNutrition({
            apiKey: store.getApiKey(),
            modelId: store.getModelId(),
            foodName: name,
            weightHintGrams: rawGrams !== '' ? Number(rawGrams) : null,
            lockedCalories,
            calibrations: store.getCalibrations(20),
            onStatusUpdate: (sub) => showLoading('AI 估算營養素中...', sub)
          });
          hideLoading();
          sheet.querySelector('#mf-cat').value = res.category;
          sheet.querySelector('#mf-grams').value = Math.round(res.weightGrams);
          sheet.querySelector('#mf-kcal').value = res.calories;
          sheet.querySelector('#mf-p').value = formatOneDecimal(res.proteinGrams);
          sheet.querySelector('#mf-f').value = formatOneDecimal(res.fatGrams);
          sheet.querySelector('#mf-c').value = formatOneDecimal(res.carbsGrams);
          if (res.note && !sheet.querySelector('#mf-note').value.trim()) {
            sheet.querySelector('#mf-note').value = res.note;
          }
          const switchSuffix = res.wasAutoSwitched ? `（${res.modelDisplayLabel}）` : '';
          showToast(
            lockedCalories
              ? `已鎖定 ${lockedCalories} kcal 完成 P/F/C 反推${switchSuffix}`
              : `AI 已填寫完成（${res.calories} kcal）${switchSuffix}`
          );
        } catch (err) {
          hideLoading();
          showErrorModal(err);
        }
      });

      sheet.querySelector('#btn-mf-cancel')?.addEventListener('click', close);
      sheet.querySelector('#btn-mf-save')?.addEventListener('click', () => {
        const name = sheet.querySelector('#mf-name').value.trim();
        const rawKcal = sheet.querySelector('#mf-kcal').value.trim();
        if (!name) {
          showToast('請輸入食物品名');
          return;
        }
        if (rawKcal === '' || !Number.isFinite(Number(rawKcal))) {
          showToast('請輸入熱量（kcal）');
          return;
        }

        const newDateIso = sheet.querySelector('#mf-date').value || initDate;
        const mealType = sheet.querySelector('#mf-meal').value;
        const category = sheet.querySelector('#mf-cat').value;
        const weightGrams = Math.max(0, Number(sheet.querySelector('#mf-grams').value) || 0);
        const calories = Math.max(0, Math.round(Number(rawKcal)));
        const proteinGrams = Math.max(0, Number(sheet.querySelector('#mf-p').value) || 0);
        const fatGrams = Math.max(0, Number(sheet.querySelector('#mf-f').value) || 0);
        const carbsGrams = Math.max(0, Number(sheet.querySelector('#mf-c').value) || 0);
        const note = sheet.querySelector('#mf-note').value.trim();

        if (isEdit) {
          const updatedTs =
            newDateIso !== entry.dateIso
              ? replaceDateKeepingTime(entry.createdAt, newDateIso)
              : entry.createdAt;
          store.updateFoodEntry({
            ...entry,
            dateIso: newDateIso,
            name,
            category,
            mealType,
            weightGrams,
            calories,
            proteinGrams,
            fatGrams,
            carbsGrams,
            note,
            createdAt: updatedTs
          });

          if (learnCheck?.checked) {
            const calNote = sheet.querySelector('#mf-learn-note')?.value.trim() || '';
            store.upsertCalibration({
              category,
              foodName: name,
              aiGrams: entry.aiOriginalGrams ?? entry.weightGrams,
              aiCalories: entry.aiOriginalCalories ?? entry.calories,
              userGrams: weightGrams,
              userCalories: calories,
              note: calNote
            });
            showToast('已更新紀錄並寫入 AI 個人校準庫');
          } else {
            showToast('已更新飲食紀錄');
          }
        } else {
          store.addFoodEntry({
            dateIso: newDateIso,
            name,
            category,
            mealType,
            weightGrams,
            calories,
            proteinGrams,
            fatGrams,
            carbsGrams,
            note,
            sourceType: 'MANUAL',
            createdAt: replaceDateKeepingTime(Date.now(), newDateIso)
          });
          showToast('已新增飲食紀錄');
        }

        close();
        if (typeof onSaved === 'function') onSaved(newDateIso);
      });
    }
  });
}

// ============================================================================
// 6. Quick Foods Manager Modal (Search, Category Filter, Star Pin, Multiplier)
// ============================================================================

export function openQuickFoodsModal({ targetDateIso, onAdded }) {
  let search = '';
  let categoryFilter = '全部';
  let favOnly = false;
  let chosenMealType = inferMealType();
  let expandedId = null;

  openModal({
    title: '⭐ 快速食物清單',
    bodyHtml: `<div id="qf-body"></div>`,
    footerHtml: `
      <button type="button" class="btn btn-tonal btn-sm" id="btn-qf-new">➕ 新增常用</button>
      <button type="button" class="btn btn-secondary" id="btn-qf-close">關閉</button>
    `,
    onMount: ({ sheet, bodyEl, close }) => {
      const container = bodyEl.querySelector('#qf-body');

      const addWithMultiplier = (qf, mult) => {
        const m = Math.max(0.1, Number(mult) || 1);
        store.addFoodEntry(
          {
            dateIso: targetDateIso,
            name: m === 1 ? qf.name : `${qf.name} (${formatOneDecimal(m)}x)`,
            category: qf.categoryTag,
            mealType: chosenMealType,
            weightGrams: Math.round((qf.defaultGrams || 100) * m),
            calories: Math.round((qf.kcal || 0) * m),
            proteinGrams: Number(((qf.protein || 0) * m).toFixed(1)),
            fatGrams: Number(((qf.fat || 0) * m).toFixed(1)),
            carbsGrams: Number(((qf.carbs || 0) * m).toFixed(1)),
            note: '來自快速食物清單',
            sourceType: 'QUICK_FOOD',
            createdAt: replaceDateKeepingTime(Date.now(), targetDateIso)
          },
          { autoRecordQuickFood: false }
        );
        // bump useCount without overwriting base serving
        store.saveQuickFood({ ...qf, useCount: (qf.useCount || 1) + 1 });
        showToast(`已加入「${qf.name}」× ${formatOneDecimal(m)}`);
        if (typeof onAdded === 'function') onAdded();
        render();
      };

      const render = () => {
        const all = store.getQuickFoods();
        const filtered = all.filter((q) => {
          if (favOnly && !q.isFavorite) return false;
          if (categoryFilter !== '全部' && q.categoryTag !== categoryFilter) return false;
          if (search && !q.name.toLowerCase().includes(search.toLowerCase())) return false;
          return true;
        });

        container.innerHTML = `
          <div style="display:flex;flex-direction:column;gap:10px;">
            <div class="form-row">
              <div class="field">
                <label for="qf-search">搜尋常用食物</label>
                <input type="search" id="qf-search" placeholder="輸入關鍵字..." value="${escapeHtml(search)}">
              </div>
              <div class="field">
                <label for="qf-meal">加入餐別</label>
                <select id="qf-meal">${renderMealTypeOptions(chosenMealType)}</select>
              </div>
            </div>

            <div class="chip-scroll">
              <button type="button" class="filter-chip ${favOnly ? 'active' : ''}" id="btn-qf-favonly">★ 僅看釘選</button>
              ${['全部', ...FOOD_CATEGORIES]
                .map(
                  (c) => `<button type="button" class="filter-chip ${categoryFilter === c ? 'active' : ''}" data-cat="${escapeHtml(c)}">${escapeHtml(c)}</button>`
                )
                .join('')}
            </div>

            ${
              filtered.length === 0
                ? `<div class="empty-state">目前沒有符合條件的快速食物。<br>每次新增飲食時系統都會自動去重收錄到此清單！</div>`
                : filtered
                    .map(
                      (q) => `
                        <div class="preview-item-card">
                          <div class="entry-top">
                            <div style="display:flex;align-items:center;gap:6px;min-width:0;">
                              <button type="button" class="row-mini-btn qf-star" data-id="${q.id}" title="置頂星號" style="font-size:16px;color:${q.isFavorite ? '#fbbf24' : 'var(--text-muted)'};">${q.isFavorite ? '★' : '☆'}</button>
                              <div style="min-width:0;">
                                <div class="entry-name">${escapeHtml(q.name)}</div>
                                <div class="entry-meta" style="margin-top:2px;">
                                  <span class="badge">${escapeHtml(q.categoryTag)}</span>
                                  <span>${Math.round(q.defaultGrams)}g</span>
                                  <span>P${formatOneDecimal(q.protein)} F${formatOneDecimal(q.fat)} C${formatOneDecimal(q.carbs)}</span>
                                </div>
                              </div>
                            </div>
                            <div style="display:flex;align-items:center;gap:5px;flex-shrink:0;">
                              <span class="entry-kcal">${q.kcal}</span>
                              <button type="button" class="btn btn-primary btn-xs qf-quick-add" data-id="${q.id}">+1</button>
                              <button type="button" class="btn btn-secondary btn-xs qf-toggle-mult" data-id="${q.id}">倍率</button>
                            </div>
                          </div>
                          ${
                            expandedId === q.id
                              ? `
                                <div style="display:flex;flex-wrap:wrap;gap:6px;padding-top:8px;border-top:1px solid var(--border);align-items:center;">
                                  ${[0.5, 1, 1.5, 2]
                                    .map(
                                      (m) => `<button type="button" class="btn btn-tonal btn-xs qf-mult-go" data-id="${q.id}" data-mult="${m}">+${m}x (${Math.round(q.kcal * m)} kcal)</button>`
                                    )
                                    .join('')}
                                  <div style="display:flex;align-items:center;gap:4px;">
                                    <input type="number" class="qf-custom-mult" data-id="${q.id}" inputmode="decimal" step="0.1" min="0.1" value="0.75" style="width:76px;padding:5px 8px;">
                                    <button type="button" class="btn btn-secondary btn-xs qf-custom-go" data-id="${q.id}">自訂倍率</button>
                                  </div>
                                  <button type="button" class="btn btn-danger btn-xs qf-del" data-id="${q.id}" style="margin-left:auto;">刪除</button>
                                </div>
                              `
                              : ''
                          }
                        </div>
                      `
                    )
                    .join('')
            }
          </div>
        `;

        const searchEl = container.querySelector('#qf-search');
        searchEl?.addEventListener('input', (e) => {
          search = e.target.value;
          render();
          // Restore focus smoothly
          const next = container.querySelector('#qf-search');
          if (next) {
            next.focus();
            next.setSelectionRange(next.value.length, next.value.length);
          }
        });

        container.querySelector('#qf-meal')?.addEventListener('change', (e) => {
          chosenMealType = e.target.value;
        });

        container.querySelector('#btn-qf-favonly')?.addEventListener('click', () => {
          favOnly = !favOnly;
          render();
        });

        container.querySelectorAll('[data-cat]').forEach((btn) => {
          btn.addEventListener('click', () => {
            categoryFilter = btn.getAttribute('data-cat');
            render();
          });
        });

        container.querySelectorAll('.qf-star').forEach((btn) => {
          btn.addEventListener('click', () => {
            store.toggleQuickFoodFavorite(Number(btn.getAttribute('data-id')));
            render();
          });
        });

        container.querySelectorAll('.qf-quick-add').forEach((btn) => {
          btn.addEventListener('click', () => {
            const id = Number(btn.getAttribute('data-id'));
            const qf = store.getQuickFoods().find((x) => x.id === id);
            if (qf) addWithMultiplier(qf, 1);
          });
        });

        container.querySelectorAll('.qf-toggle-mult').forEach((btn) => {
          btn.addEventListener('click', () => {
            const id = Number(btn.getAttribute('data-id'));
            expandedId = expandedId === id ? null : id;
            render();
          });
        });

        container.querySelectorAll('.qf-mult-go').forEach((btn) => {
          btn.addEventListener('click', () => {
            const id = Number(btn.getAttribute('data-id'));
            const mult = Number(btn.getAttribute('data-mult'));
            const qf = store.getQuickFoods().find((x) => x.id === id);
            if (qf) addWithMultiplier(qf, mult);
          });
        });

        container.querySelectorAll('.qf-custom-go').forEach((btn) => {
          btn.addEventListener('click', () => {
            const id = Number(btn.getAttribute('data-id'));
            const input = container.querySelector(`.qf-custom-mult[data-id="${id}"]`);
            const mult = Number(input?.value) || 1;
            const qf = store.getQuickFoods().find((x) => x.id === id);
            if (qf) addWithMultiplier(qf, mult);
          });
        });

        container.querySelectorAll('.qf-del').forEach((btn) => {
          btn.addEventListener('click', () => {
            store.deleteQuickFood(Number(btn.getAttribute('data-id')));
            expandedId = null;
            showToast('已從快速清單移除');
            render();
          });
        });
      };

      sheet.querySelector('#btn-qf-new')?.addEventListener('click', () => {
        openQuickFoodEditModal({ onSaved: render });
      });
      sheet.querySelector('#btn-qf-close')?.addEventListener('click', close);

      render();
    }
  });
}

export function openQuickFoodEditModal({ onSaved }) {
  openModal({
    title: '➕ 新增常用食物',
    bodyHtml: `
      <div class="field">
        <label for="qfe-name">食物名稱</label>
        <input type="text" id="qfe-name" placeholder="例如：7-11 義式嫩雞胸">
      </div>
      <div class="form-row">
        <div class="field">
          <label for="qfe-cat">分類</label>
          <select id="qfe-cat">${renderCategoryOptions('蛋白質')}</select>
        </div>
        <div class="field">
          <label for="qfe-grams">預設重量 (g)</label>
          <input type="number" id="qfe-grams" inputmode="decimal" value="100">
        </div>
      </div>
      <div class="form-row">
        <div class="field">
          <label for="qfe-kcal">熱量 (kcal)</label>
          <input type="number" id="qfe-kcal" inputmode="numeric" value="130">
        </div>
        <div class="field">
          <label for="qfe-p">蛋白質 (g)</label>
          <input type="number" id="qfe-p" inputmode="decimal" step="0.1" value="23">
        </div>
      </div>
      <div class="form-row">
        <div class="field">
          <label for="qfe-f">脂肪 (g)</label>
          <input type="number" id="qfe-f" inputmode="decimal" step="0.1" value="2.5">
        </div>
        <div class="field">
          <label for="qfe-c">碳水 (g)</label>
          <input type="number" id="qfe-c" inputmode="decimal" step="0.1" value="2">
        </div>
      </div>
    `,
    footerHtml: `
      <button type="button" class="btn btn-secondary" id="btn-qfe-cancel">取消</button>
      <button type="button" class="btn btn-primary" id="btn-qfe-save">儲存</button>
    `,
    onMount: ({ sheet, close }) => {
      sheet.querySelector('#btn-qfe-cancel')?.addEventListener('click', close);
      sheet.querySelector('#btn-qfe-save')?.addEventListener('click', () => {
        const name = sheet.querySelector('#qfe-name').value.trim();
        if (!name) {
          showToast('請輸入名稱');
          return;
        }
        store.saveQuickFood({
          name,
          categoryTag: sheet.querySelector('#qfe-cat').value,
          defaultGrams: Number(sheet.querySelector('#qfe-grams').value) || 100,
          kcal: Number(sheet.querySelector('#qfe-kcal').value) || 0,
          protein: Number(sheet.querySelector('#qfe-p').value) || 0,
          fat: Number(sheet.querySelector('#qfe-f').value) || 0,
          carbs: Number(sheet.querySelector('#qfe-c').value) || 0,
          isFavorite: true
        });
        showToast('已加入快速清單並釘選');
        close();
        if (typeof onSaved === 'function') onSaved();
      });
    }
  });
}

// ============================================================================
// 7. AI Self-Learning Calibration Memory Manager
// ============================================================================

export function openCalibrationsModal() {
  openModal({
    title: '🧠 AI 個人校準記憶庫',
    bodyHtml: `<div id="cal-body"></div>`,
    footerHtml: `
      <button type="button" class="btn btn-tonal btn-sm" id="btn-cal-add">➕ 新增規則</button>
      <button type="button" class="btn btn-secondary" id="btn-cal-close">關閉</button>
    `,
    onMount: ({ sheet, bodyEl, close }) => {
      const container = bodyEl.querySelector('#cal-body');

      const render = () => {
        const list = store.getCalibrations();
        container.innerHTML = `
          <div style="display:flex;flex-direction:column;gap:10px;">
            <div class="alert-box">
              每次進行「拍餐點」、「文字記飲食」、「補充重算」與「AI 自動填寫」時，系統會自動將<strong>最近 20 筆</strong>個人校準規則注入 Gemini Prompt，讓估算越用越準確（目前共 ${list.length} 筆）。
            </div>
            ${
              list.length === 0
                ? `<div class="empty-state">尚未建立個人校準規則。<br>編輯食物紀錄時勾選「讓 AI 學習此次修正」，或點左下角「新增規則」建立您的餐具／常吃餐點標準！</div>`
                : list
                    .map(
                      (c) => `
                        <div class="preview-item-card">
                          <div class="entry-top">
                            <div>
                              <div class="entry-name">${escapeHtml(c.foodName)}</div>
                              <div class="entry-meta">
                                <span class="badge">${escapeHtml(c.category)}</span>
                                <span>AI 原估 ${Math.round(c.aiGrams)}g / ${c.aiCalories}kcal</span>
                                <span style="color:var(--primary-bright);font-weight:700;">→ 修正 ${Math.round(c.userGrams)}g / ${c.userCalories}kcal</span>
                              </div>
                              ${c.note ? `<div class="field-hint" style="margin-top:4px;">📝 ${escapeHtml(c.note)}</div>` : ''}
                            </div>
                            <div style="display:flex;gap:4px;">
                              <button type="button" class="row-mini-btn cal-edit" data-id="${c.id}">編輯</button>
                              <button type="button" class="row-mini-btn danger cal-del" data-id="${c.id}">刪除</button>
                            </div>
                          </div>
                        </div>
                      `
                    )
                    .join('')
            }
          </div>
        `;

        container.querySelectorAll('.cal-edit').forEach((btn) => {
          btn.addEventListener('click', () => {
            const id = Number(btn.getAttribute('data-id'));
            const rule = store.getCalibrations().find((x) => x.id === id);
            if (rule) openCalibrationFormModal({ rule, onSaved: render });
          });
        });

        container.querySelectorAll('.cal-del').forEach((btn) => {
          btn.addEventListener('click', () => {
            store.deleteCalibration(Number(btn.getAttribute('data-id')));
            showToast('已刪除校準規則');
            render();
          });
        });
      };

      sheet.querySelector('#btn-cal-add')?.addEventListener('click', () => {
        openCalibrationFormModal({ rule: null, onSaved: render });
      });
      sheet.querySelector('#btn-cal-close')?.addEventListener('click', close);
      render();
    }
  });
}

function openCalibrationFormModal({ rule, onSaved }) {
  openModal({
    title: rule ? '編輯 AI 校準規則' : '新增 AI 校準規則',
    bodyHtml: `
      <div class="form-row">
        <div class="field">
          <label for="cf-name">食物／餐具名稱</label>
          <input type="text" id="cf-name" placeholder="例：我家白飯一碗" value="${escapeHtml(rule?.foodName || '')}">
        </div>
        <div class="field">
          <label for="cf-cat">分類</label>
          <select id="cf-cat">${renderCategoryOptions(rule?.category || '主食')}</select>
        </div>
      </div>
      <div class="form-row">
        <div class="field">
          <label for="cf-user-g">實際標準克數 (g)</label>
          <input type="number" id="cf-user-g" inputmode="decimal" value="${rule ? Math.round(rule.userGrams) : 160}">
        </div>
        <div class="field">
          <label for="cf-user-kcal">實際標準熱量 (kcal)</label>
          <input type="number" id="cf-user-kcal" inputmode="numeric" value="${rule ? rule.userCalories : 230}">
        </div>
      </div>
      <div class="field">
        <label for="cf-note">個人校準筆記（會直接提供給 Gemini）</label>
        <textarea id="cf-note" rows="2" placeholder="例：我家藍色瓷碗八分滿約 160g；常吃的便當店雞腿會去皮">${escapeHtml(rule?.note || '')}</textarea>
      </div>
    `,
    footerHtml: `
      <button type="button" class="btn btn-secondary" id="btn-cf-cancel">取消</button>
      <button type="button" class="btn btn-primary" id="btn-cf-save">儲存規則</button>
    `,
    onMount: ({ sheet, close }) => {
      sheet.querySelector('#btn-cf-cancel')?.addEventListener('click', close);
      sheet.querySelector('#btn-cf-save')?.addEventListener('click', () => {
        const foodName = sheet.querySelector('#cf-name').value.trim();
        if (!foodName) {
          showToast('請輸入食物或餐具名稱');
          return;
        }
        store.upsertCalibration({
          id: rule?.id,
          foodName,
          category: sheet.querySelector('#cf-cat').value,
          aiGrams: rule?.aiGrams ?? (Number(sheet.querySelector('#cf-user-g').value) || 0),
          aiCalories: rule?.aiCalories ?? (Number(sheet.querySelector('#cf-user-kcal').value) || 0),
          userGrams: Number(sheet.querySelector('#cf-user-g').value) || 0,
          userCalories: Number(sheet.querySelector('#cf-user-kcal').value) || 0,
          note: sheet.querySelector('#cf-note').value.trim()
        });
        showToast('已儲存 AI 校準規則');
        close();
        if (typeof onSaved === 'function') onSaved();
      });
    }
  });
}

// ============================================================================
// 8. Manual Workout Log Modal & AI Home Workout Plan Modal
// ============================================================================

export function openWorkoutLogModal({ targetDateIso, prefill = null, onSaved }) {
  openModal({
    title: '🏋️ 手動記錄運動消耗',
    bodyHtml: `
      <div class="form-section">
        <div class="form-section-title"><span>常見運動快捷</span></div>
        <div class="chip-scroll">
          ${WORKOUT_PRESETS.map(
            (p, idx) => `<button type="button" class="filter-chip wk-preset" data-idx="${idx}">${escapeHtml(p.name)} (${p.defaultMinutes}分)</button>`
          ).join('')}
        </div>
      </div>

      <div class="form-row">
        <div class="field">
          <label for="wk-name">運動名稱</label>
          <input type="text" id="wk-name" placeholder="例：快走、拉單槓" value="${escapeHtml(prefill?.name || '快走')}">
        </div>
        <div class="field">
          <label for="wk-type">運動類型</label>
          <input type="text" id="wk-type" placeholder="例：有氧步行" value="${escapeHtml(prefill?.workoutType || '有氧步行')}">
        </div>
      </div>
      <div class="form-row">
        <div class="field">
          <label for="wk-min">時長（分鐘）</label>
          <input type="number" id="wk-min" inputmode="numeric" min="1" value="${prefill?.durationMin || 30}">
        </div>
        <div class="field">
          <label for="wk-kcal">消耗熱量（kcal）</label>
          <input type="number" id="wk-kcal" inputmode="numeric" min="1" value="${prefill?.caloriesKcal || 150}">
        </div>
      </div>
    `,
    footerHtml: `
      <button type="button" class="btn btn-secondary" id="btn-wk-cancel">取消</button>
      <button type="button" class="btn btn-primary" id="btn-wk-save">記錄運動</button>
    `,
    onMount: ({ sheet, close }) => {
      sheet.querySelectorAll('.wk-preset').forEach((btn) => {
        btn.addEventListener('click', () => {
          const p = WORKOUT_PRESETS[Number(btn.getAttribute('data-idx'))];
          if (!p) return;
          sheet.querySelector('#wk-name').value = p.name;
          sheet.querySelector('#wk-type').value = p.workoutType;
          sheet.querySelector('#wk-min').value = p.defaultMinutes;
          sheet.querySelector('#wk-kcal').value = Math.round(p.defaultMinutes * p.kcalPerMinute);
        });
      });

      sheet.querySelector('#btn-wk-cancel')?.addEventListener('click', close);
      sheet.querySelector('#btn-wk-save')?.addEventListener('click', () => {
        const name = sheet.querySelector('#wk-name').value.trim();
        const kcal = Number(sheet.querySelector('#wk-kcal').value);
        if (!name || !kcal || kcal <= 0) {
          showToast('請填寫運動名稱與有效消耗熱量');
          return;
        }
        store.addWorkoutLog({
          dateKey: targetDateIso,
          name,
          workoutType: sheet.querySelector('#wk-type').value.trim() || '手動運動',
          durationMin: Math.max(1, Number(sheet.querySelector('#wk-min').value) || 20),
          caloriesKcal: Math.round(kcal),
          timestamp: replaceDateKeepingTime(Date.now(), targetDateIso)
        });
        showToast(`已記錄運動：${name}（-${Math.round(kcal)} kcal）`);
        close();
        if (typeof onSaved === 'function') onSaved();
      });
    }
  });
}

export function openHomeWorkoutModal({ planResult, targetDateIso, onLogged }) {
  openModal({
    title: `🔥 ${planResult.title}`,
    bodyHtml: `
      <div class="alert-box">
        <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:8px;margin-bottom:4px;">
          <strong>約 ${planResult.totalMinutes} 分鐘・預估消耗 ${planResult.estimatedCalories} kcal</strong>
          <span class="badge ${planResult.wasAutoSwitched ? 'badge-warn' : 'badge-ai'}">${escapeHtml(planResult.modelDisplayLabel || planResult.modelUsed)}</span>
        </div>
        <div style="font-size:12.5px;color:var(--text-secondary);">${escapeHtml(planResult.summary)}</div>
      </div>

      ${planResult.exercises
        .map(
          (ex, idx) => `
            <div class="preview-item-card">
              <div class="entry-top">
                <div class="entry-name">${idx + 1}. ${escapeHtml(ex.name)}</div>
                <span class="badge badge-ai">${escapeHtml(ex.setsAndReps)}</span>
              </div>
              <div class="field-hint">⏱️ 組間休息 ${ex.restSeconds} 秒・💡 ${escapeHtml(ex.tip)}</div>
            </div>
          `
        )
        .join('')}
    `,
    footerHtml: `
      <button type="button" class="btn btn-secondary" id="btn-hw-close">關閉</button>
      <button type="button" class="btn btn-primary" id="btn-hw-log">✅ 做完了！一鍵記錄運動</button>
    `,
    onMount: ({ sheet, close }) => {
      sheet.querySelector('#btn-hw-close')?.addEventListener('click', close);
      sheet.querySelector('#btn-hw-log')?.addEventListener('click', () => {
        store.addWorkoutLog({
          dateKey: targetDateIso,
          name: planResult.title,
          workoutType: '居家徒手訓練',
          durationMin: planResult.totalMinutes,
          caloriesKcal: planResult.estimatedCalories,
          source: 'AI_HOME_WORKOUT',
          timestamp: replaceDateKeepingTime(Date.now(), targetDateIso)
        });
        showToast(`已記錄「${planResult.title}」消耗 ${planResult.estimatedCalories} kcal`);
        close();
        if (typeof onLogged === 'function') onLogged();
      });
    }
  });
}

// ============================================================================
// 9. AI Next-Meal Recommendation Modal
// ============================================================================

export function openNextMealModal({ recResult, targetDateIso, onLogged }) {
  openModal({
    title: '✨ AI 缺口配餐建議',
    bodyHtml: `
      <div class="alert-box">
        <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:8px;margin-bottom:4px;">
          <strong>今日缺口策略建議</strong>
          <span class="badge ${recResult.wasAutoSwitched ? 'badge-warn' : 'badge-ai'}">${escapeHtml(recResult.modelDisplayLabel || recResult.modelUsed)}</span>
        </div>
        <div style="font-size:12.5px;color:var(--text-secondary);">${escapeHtml(recResult.adviceSummary)}</div>
      </div>

      ${recResult.recommendations
        .map(
          (r, idx) => `
            <div class="preview-item-card">
              <div class="entry-top">
                <div class="entry-name">${escapeHtml(r.title)}</div>
                <span class="badge badge-ai">${escapeHtml(r.channelTag)}</span>
              </div>
              <div style="font-size:13px;color:var(--text-secondary);">${escapeHtml(r.comboDetails)}</div>
              <div class="entry-meta">
                <span style="color:var(--primary-bright);font-weight:700;">${r.calories} kcal</span>
                <span>P ${formatOneDecimal(r.proteinGrams)}g</span>
                <span>F ${formatOneDecimal(r.fatGrams)}g</span>
                <span>C ${formatOneDecimal(r.carbsGrams)}g</span>
                <span>約 ${Math.round(r.estimatedWeightGrams)}g</span>
              </div>
              <div class="field-hint">💡 ${escapeHtml(r.reason)}</div>
              <button type="button" class="btn btn-tonal btn-xs rec-log-btn" data-idx="${idx}">➕ 一鍵寫入這組餐點</button>
            </div>
          `
        )
        .join('')}
    `,
    footerHtml: `
      <button type="button" class="btn btn-secondary" id="btn-rec-close">關閉</button>
    `,
    onMount: ({ sheet, close }) => {
      sheet.querySelector('#btn-rec-close')?.addEventListener('click', close);
      sheet.querySelectorAll('.rec-log-btn').forEach((btn) => {
        btn.addEventListener('click', () => {
          const r = recResult.recommendations[Number(btn.getAttribute('data-idx'))];
          if (!r) return;
          store.addFoodEntry({
            dateIso: targetDateIso,
            name: r.title,
            category: '便當/餐盒',
            mealType: inferMealType(),
            weightGrams: r.estimatedWeightGrams,
            calories: r.calories,
            proteinGrams: r.proteinGrams,
            fatGrams: r.fatGrams,
            carbsGrams: r.carbsGrams,
            note: r.comboDetails,
            sourceType: 'AI_RECOMMEND',
            createdAt: replaceDateKeepingTime(Date.now(), targetDateIso)
          });
          showToast(`已寫入推薦餐點：${r.title}`);
          close();
          if (typeof onLogged === 'function') onLogged();
        });
      });
    }
  });
}
