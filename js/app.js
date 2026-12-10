// ============================================================================
// VITA log v3.0 — 4-Tab Responsive Dashboard Controller (Offline-First iOS PWA)
// ============================================================================

import {
  APP_VERSION,
  FOOD_CATEGORIES,
  MEAL_TYPES,
  QUICK_ACTIVITY_PRESETS,
  calculateCalorieBudget,
  calculateMetCatchUpOptions,
  calculateQuickActivityKcal,
  formatOneDecimal,
  formatTimeHHmm,
  getTodayIso,
  inferMealType,
  parseLocalDateIso,
  replaceDateKeepingTime,
  shiftDateIso
} from './models.js';
import { store } from './storage.js';
import {
  applyThemeAndLayout,
  getNextThemeId,
  getThemeConfig
} from './theme.js';
import { compressImageToBase64 } from './image.js';
import {
  analyzeFitnessScreenshot,
  analyzeMealPhoto,
  analyzeNutritionLabel,
  recommendHomeWorkout,
  recommendNextMeal
} from './gemini.js';
import {
  PENDING_SHORTCUT_SYNC_KEY,
  openShortcutPasteModal,
  openSyncConfirmModal,
  parseShortcutSyncText,
  renderShortcutGuideAccordion
} from './sync.js';
import {
  attachTwoStepSwipeDelete,
  escapeHtml,
  hideLoading,
  openModal,
  showErrorModal,
  showLoading,
  showToast
} from './ui-helpers.js';
import {
  openCalibrationsModal,
  openHomeWorkoutModal,
  openManualFoodModal,
  openMealPreviewModal,
  openNextMealModal,
  openNutritionLabelModal,
  openQuickFoodEditModal,
  openSettingsModal,
  openTextMealModal,
  openWorkoutLogModal
} from './dialogs.js';
import { renderReportTab } from './report.js';

const state = {
  selectedDateIso: getTodayIso(),
  activeTab: 'dashboard', // 'dashboard' | 'food' | 'activity' | 'report'
  foodSubTab: 'entries', // 'entries' | 'quickfoods'
  reportRange: 7, // 7 | 30 | null
  armedSwipeKey: null, // 'food:123' | 'workout:456'
  // Inline Quick Foods filter state
  qfSearch: '',
  qfCategory: '全部',
  qfFavOnly: false,
  qfMealType: inferMealType(),
  qfExpandedId: null,
  // v2.0.0: Yesterday breakfast toggle ('yesterday' | 'latest') & Quick Activity preset state
  breakfastCopySource: 'auto', // 'auto' | 'older'
  selectedQuickActivityId: null,
  quickActivityMinutes: 30
};

// ============================================================================
// Navigation & Rendering Pipeline
// ============================================================================

function switchTab(tabId) {
  if (!['dashboard', 'food', 'activity', 'report'].includes(tabId)) return;
  state.activeTab = tabId;
  state.armedSwipeKey = null;
  syncTabVisibility();
  renderActiveTab();
  window.scrollTo({ top: 0, behavior: 'instant' });
}

function syncTabVisibility() {
  document.querySelectorAll('#main-tab-nav .tab-nav-btn').forEach((btn) => {
    const isActive = btn.getAttribute('data-tab') === state.activeTab;
    btn.classList.toggle('active', isActive);
    btn.setAttribute('aria-selected', isActive ? 'true' : 'false');
  });
  ['dashboard', 'food', 'activity', 'report'].forEach((id) => {
    document.getElementById(`tab-${id}`)?.classList.toggle('hidden', state.activeTab !== id);
  });
}

function formatCompactDateLabel(iso) {
  const dt = parseLocalDateIso(iso);
  const weekdays = ['日', '一', '二', '三', '四', '五', '六'];
  const today = getTodayIso();
  const yesterday = shiftDateIso(today, -1);
  const m = dt.getMonth() + 1;
  const d = dt.getDate();
  if (iso === today) return `今天 ${m}/${d}`;
  if (iso === yesterday) return `昨天 ${m}/${d}`;
  return `${m}/${d} (${weekdays[dt.getDay()]})`;
}

function renderAll() {
  renderHeaderDateSwitcher(state.selectedDateIso);
  syncTabVisibility();
  renderActiveTab();
}

function renderActiveTab() {
  const dateIso = state.selectedDateIso;
  const profile = store.getProfile();
  const entries = store.getFoodEntriesByDate(dateIso);
  const workouts = store.getWorkoutLogsByDate(dateIso);
  const waterLogs = store.getWaterLogsByDate(dateIso);
  const waterMl = store.getTotalWaterMl(dateIso);
  const snapshot = store.getDailySnapshot(dateIso);
  const override = snapshot?.workoutDayOverride ?? null;
  const budget = calculateCalorieBudget(profile, entries, workouts, override, snapshot);

  if (state.activeTab === 'dashboard') {
    renderDashboardTab({ budget, profile, entries, waterMl, waterGoalMl: profile.dailyWaterGoalMl || 2500 });
  } else if (state.activeTab === 'food') {
    renderFoodTab({ entries, dateIso });
  } else if (state.activeTab === 'activity') {
    renderActivityTab({ budget, profile, workouts, snapshot, waterMl, waterLogs, waterGoalMl: profile.dailyWaterGoalMl || 2500 });
  } else if (state.activeTab === 'report') {
    renderReportTab(document.getElementById('tab-report'), {
      activeRange: state.reportRange,
      onRangeChange: (next) => {
        state.reportRange = next;
        renderActiveTab();
      },
      onJumpToDate: (targetDate) => {
        state.selectedDateIso = targetDate;
        state.activeTab = 'dashboard';
        state.armedSwipeKey = null;
        renderAll();
        showToast(`已切換至 ${targetDate}`);
      },
      onDataChanged: renderAll,
      onOpenCalibrations: () => openCalibrationsModal(),
      onOpenSettings: () => openSettingsModal({ onSaved: renderAll })
    });
  }
}

// ============================================================================
// Header Compact Date Switcher
// ============================================================================

function renderHeaderDateSwitcher(dateIso) {
  const slot = document.getElementById('header-date-slot');
  if (!slot) return;
  const isToday = dateIso === getTodayIso();

  slot.innerHTML = `
    <div class="compact-date-bar">
      <button type="button" class="compact-date-btn" id="btn-date-prev" aria-label="前一天">‹</button>
      <label class="compact-date-picker" title="點擊選擇日期">
        <span>${escapeHtml(formatCompactDateLabel(dateIso))}</span>
        <input type="date" id="input-date-jump" class="date-picker-native" value="${escapeHtml(dateIso)}">
      </label>
      ${!isToday ? `<button type="button" class="compact-today-btn" id="btn-date-today">今</button>` : ''}
      <button type="button" class="compact-date-btn" id="btn-date-next" aria-label="後一天">›</button>
    </div>
  `;

  slot.querySelector('#btn-date-prev')?.addEventListener('click', () => {
    state.selectedDateIso = shiftDateIso(state.selectedDateIso, -1);
    state.armedSwipeKey = null;
    renderAll();
  });
  slot.querySelector('#btn-date-next')?.addEventListener('click', () => {
    state.selectedDateIso = shiftDateIso(state.selectedDateIso, 1);
    state.armedSwipeKey = null;
    renderAll();
  });
  slot.querySelector('#btn-date-today')?.addEventListener('click', () => {
    state.selectedDateIso = getTodayIso();
    state.armedSwipeKey = null;
    renderAll();
  });
  slot.querySelector('#input-date-jump')?.addEventListener('change', (e) => {
    if (e.target.value) {
      state.selectedDateIso = e.target.value;
      state.armedSwipeKey = null;
      renderAll();
    }
  });
}

// ============================================================================
// v2.0.0: Yesterday Breakfast Quick-Swipe Copy Rail (Shared Dashboard + Food)
// ============================================================================

function formatShortMonthDay(iso) {
  const parts = String(iso || '').split('-');
  if (parts.length !== 3) return iso || '';
  return `${Number(parts[1])}/${Number(parts[2])}`;
}

function resolveBreakfastCopyModel(selectedDateIso) {
  const ctx = store.getPreviousBreakfastContext(selectedDateIso);
  const hasYesterday = ctx.yesterdayItems.length > 0;
  const hasLatest = ctx.latestItems.length > 0;
  if (!hasYesterday && !hasLatest) return null;

  const canToggleOlder = hasYesterday && ctx.olderItems.length > 0;
  const useOlder = canToggleOlder && state.breakfastCopySource === 'older';

  if (useOlder) {
    return {
      items: ctx.olderItems,
      sourceDateIso: ctx.olderDateIso,
      isYesterday: false,
      label: `最近一次早餐 (${formatShortMonthDay(ctx.olderDateIso)})`,
      shortLabel: `最近早餐`,
      canToggle: true,
      toggleLabel: '切回昨日早餐'
    };
  }

  if (hasYesterday) {
    return {
      items: ctx.yesterdayItems,
      sourceDateIso: ctx.yesterdayIso,
      isYesterday: true,
      label: '昨日早餐',
      shortLabel: '昨日早餐',
      canToggle: canToggleOlder,
      toggleLabel: ctx.olderDateIso ? `改看 ${formatShortMonthDay(ctx.olderDateIso)} 早餐` : ''
    };
  }

  return {
    items: ctx.latestItems,
    sourceDateIso: ctx.latestDateIso,
    isYesterday: false,
    label: `最近一次早餐 (${formatShortMonthDay(ctx.latestDateIso)})`,
    shortLabel: '最近早餐',
    canToggle: false,
    toggleLabel: ''
  };
}

function buildBreakfastCopySectionHtml(selectedDateIso, compactCard = false) {
  const model = resolveBreakfastCopyModel(selectedDateIso);
  if (!model) return '';

  const totalKcal = model.items.reduce((s, it) => s + (Number(it.calories) || 0), 0);
  const inner = `
    <div class="bf-copy-section">
      <div class="bf-copy-head">
        <div class="bf-copy-title">
          <span>🌅 ${escapeHtml(model.label)}快速複製</span>
          <span class="badge">${model.items.length} 項</span>
        </div>
        ${
          model.canToggle
            ? `<button type="button" class="row-mini-btn bf-toggle-source">${escapeHtml(model.toggleLabel)}</button>`
            : ''
        }
      </div>
      <div class="bf-copy-rail" role="region" aria-label="昨日早餐橫向快選列">
        <button type="button" class="bf-copy-all-card" data-bf-copy-all="1">
          <div class="bf-all-title">⚡ 整組複製${escapeHtml(model.shortLabel)}</div>
          <div class="bf-all-meta">共 ${model.items.length} 項 / ${totalKcal} kcal</div>
        </button>
        ${model.items
          .map(
            (it, idx) => `
              <button type="button" class="bf-item-card" data-bf-item-idx="${idx}">
                <div class="bf-card-name" title="${escapeHtml(it.name)}">${escapeHtml(it.name)}</div>
                <div class="bf-card-kcal">${Math.round(it.calories)} kcal</div>
                <div class="bf-card-macros">P${formatOneDecimal(it.proteinGrams)} F${formatOneDecimal(it.fatGrams)} C${formatOneDecimal(it.carbsGrams)}</div>
              </button>
            `
          )
          .join('')}
      </div>
    </div>
  `;

  return compactCard
    ? `<div class="card" style="padding:12px 14px;">${inner}</div>`
    : `<div style="margin-top:12px;padding-top:12px;border-top:1px solid var(--border);">${inner}</div>`;
}

function wireBreakfastCopySection(rootEl, selectedDateIso) {
  const model = resolveBreakfastCopyModel(selectedDateIso);
  if (!model || !rootEl) return;

  rootEl.querySelector('.bf-toggle-source')?.addEventListener('click', () => {
    state.breakfastCopySource = state.breakfastCopySource === 'older' ? 'auto' : 'older';
    renderAll();
  });

  const copyItemsToTodayBreakfast = (list, labelText) => {
    const baseTs = replaceDateKeepingTime(Date.now(), selectedDateIso);
    const createdIds = [];
    list.forEach((src, i) => {
      const added = store.addFoodEntry(
        {
          dateIso: selectedDateIso,
          name: src.name,
          category: src.category,
          mealType: 'BREAKFAST',
          weightGrams: src.weightGrams,
          calories: src.calories,
          proteinGrams: src.proteinGrams,
          fatGrams: src.fatGrams,
          carbsGrams: src.carbsGrams,
          note: src.note || `複製自 ${model.sourceDateIso} 早餐`,
          sourceType: 'QUICK_COPY_BREAKFAST',
          createdAt: baseTs + i
        },
        { autoRecordQuickFood: false }
      );
      if (added?.id) createdIds.push(added.id);
    });

    renderAll();
    showToast(labelText, {
      durationMs: 4500,
      actionLabel: '復原',
      onAction: () => {
        store.deleteFoodEntries(createdIds);
        renderAll();
        showToast('已復原剛剛複製的早餐項目');
      }
    });
  };

  rootEl.querySelector('[data-bf-copy-all]')?.addEventListener('click', () => {
    const totalKcal = model.items.reduce((s, it) => s + (Number(it.calories) || 0), 0);
    copyItemsToTodayBreakfast(
      model.items,
      `⚡ 已整組複製 ${model.items.length} 項早餐（${totalKcal} kcal）`
    );
  });

  rootEl.querySelectorAll('[data-bf-item-idx]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const idx = Number(btn.getAttribute('data-bf-item-idx'));
      const item = model.items[idx];
      if (!item) return;
      copyItemsToTodayBreakfast([item], `🌅 已加入「${item.name}」至今日早餐`);
    });
  });
}

// ============================================================================
// Tab 1: 🏠 儀表板（SVG 圓形熱量進度環 + 收折算式 + 快速加入 + 精簡雙卡）
// ============================================================================

function renderDashboardTab({ budget, profile, entries, waterMl, waterGoalMl }) {
  const container = document.getElementById('tab-dashboard');
  if (!container) return;

  const radius = 74;
  const circumference = 2 * Math.PI * radius;
  const ratio = budget.consumedCalories / Math.max(1, budget.targetCalories);
  const clampedRatio = Math.min(1, Math.max(0, ratio));
  const dashOffset = circumference * (1 - clampedRatio);
  const isOver = budget.remainingCalories < 0;
  const isNear = !isOver && ratio >= 0.9;
  const ringTone = isOver ? 'over' : isNear ? 'warn' : '';

  const pPct = Math.min(100, Math.round((budget.consumedProteinG / Math.max(1, budget.targetProteinG)) * 100));
  const fPct = Math.min(100, Math.round((budget.consumedFatG / Math.max(1, budget.targetFatG)) * 100));
  const cPct = Math.min(100, Math.round((budget.consumedCarbsG / Math.max(1, budget.targetCarbsG)) * 100));

  const waterPct = Math.min(100, Math.round((waterMl / Math.max(1, waterGoalMl)) * 100));
  const workoutPct = Math.min(100, Math.round((budget.activeCalories / Math.max(1, budget.workoutGoalKcal)) * 100));

  const modeLabel = budget.isWorkoutDay
    ? `🔥 運動日高蛋白${budget.isWorkoutDayManuallyOverridden ? ' (手動)' : ''}`
    : `🌿 休息日模式${budget.isWorkoutDayManuallyOverridden ? ' (手動)' : ''}`;

  container.innerHTML = `
    <div class="dash-grid">
      <!-- Left Column: SVG Calorie Progress Ring + Collapsible Formula + 3-Col Macros -->
      <div class="dash-col">
        <div class="card card-hero">
          <div class="ring-card-top">
            <span class="card-subtitle">BMR ${budget.bmrCalories} (${escapeHtml(budget.bmrShortLabel)})・TDEE ${budget.tdeeCalories}</span>
            <button type="button" class="day-mode-chip ${budget.isWorkoutDay ? 'workout' : ''}" id="btn-toggle-daymode" title="點擊切換運動日／休息日">
              ${modeLabel}
            </button>
          </div>

          <div class="ring-stage">
            <svg class="calorie-ring-svg" viewBox="0 0 180 180" role="img" aria-label="今日熱量進度環">
              <circle class="ring-track" cx="90" cy="90" r="${radius}"></circle>
              <circle
                class="ring-progress ${ringTone}"
                cx="90"
                cy="90"
                r="${radius}"
                stroke-dasharray="${circumference.toFixed(2)}"
                stroke-dashoffset="${dashOffset.toFixed(2)}"
              ></circle>
            </svg>
            <div class="ring-center">
              <div class="ring-label">${isOver ? '今日已超出預算' : '今日剩餘熱量'}</div>
              <div class="ring-value ${ringTone}">
                ${isOver ? `+${Math.abs(budget.remainingCalories)}` : budget.remainingCalories}
              </div>
              <div class="ring-unit">kcal</div>
              <div class="ring-sub">已攝取 ${budget.consumedCalories} / 目標 ${budget.targetCalories}</div>
            </div>
          </div>

          <!-- Collapsed-by-default Formula & BMR Floor Details Pill -->
          <details class="formula-accordion">
            <summary>
              <span>ⓘ 算式與 BMR 保底明細${budget.isBmrFloorApplied ? '（已保底）' : ''}</span>
            </summary>
            <div class="formula-accordion-body">
              <div><strong>算式：</strong>${escapeHtml(budget.formulaBreakdown)}</div>
              <div>
                <strong>公式：</strong>${escapeHtml(budget.bmrFormulaName)}${budget.leanBodyMassKg !== null ? `（LBM ${budget.leanBodyMassKg} kg）` : ''}・靜態係數 ×${budget.activityMultiplier.toFixed(2)}
              </div>
              ${
                budget.isRefWeightCapped
                  ? `<div style="color:var(--primary-bright);">⚖️ ${escapeHtml(budget.refWeightNote)}</div>`
                  : ''
              }
              <div>
                <strong>營養素閉合：</strong>P×4 + F×9 + C×4 = ${budget.macroCaloriesSum} kcal（誤差 ${budget.macroCaloriesDiff >= 0 ? `+${budget.macroCaloriesDiff}` : budget.macroCaloriesDiff} kcal）
              </div>
              ${
                budget.isBmrFloorApplied
                  ? `<div class="bmr-floor-note" style="margin-top:2px;">${escapeHtml(budget.bmrFloorNote)}</div>`
                  : ''
              }
            </div>
          </details>

          <!-- Compact 3-Column Macros -->
          <div class="macros-grid">
            <div class="macro-item">
              <div class="macro-head">
                <span class="macro-name" style="color:var(--protein)">蛋白質</span>
                <span class="macro-nums">${formatOneDecimal(budget.consumedProteinG)}/${budget.targetProteinG}g</span>
              </div>
              <div class="progress-track"><div class="progress-fill protein" style="width:${pPct}%"></div></div>
            </div>
            <div class="macro-item">
              <div class="macro-head">
                <span class="macro-name" style="color:var(--fat)">脂肪</span>
                <span class="macro-nums">${formatOneDecimal(budget.consumedFatG)}/${budget.targetFatG}g</span>
              </div>
              <div class="progress-track"><div class="progress-fill fat" style="width:${fPct}%"></div></div>
            </div>
            <div class="macro-item">
              <div class="macro-head">
                <span class="macro-name" style="color:var(--carbs)">碳水</span>
                <span class="macro-nums">${formatOneDecimal(budget.consumedCarbsG)}/${budget.targetCarbsG}g</span>
              </div>
              <div class="progress-track"><div class="progress-fill carbs" style="width:${cPct}%"></div></div>
            </div>
          </div>

          ${
            !store.getApiKey()
              ? `<div class="alert-box warn" style="margin-top:12px;display:flex;justify-content:space-between;align-items:center;gap:8px;">
                  <span style="font-size:12px;">尚未設定 Gemini API Key，設定後即可啟用 AI 辨識。</span>
                  <button type="button" class="btn btn-warning btn-xs" id="btn-hero-setup-key" style="white-space:nowrap;">前往設定</button>
                </div>`
              : ''
          }
        </div>
      </div>

      <!-- Right Column: Quick Add Food Zone + Twin Water/Workout Cards -->
      <div class="dash-col">
        <div class="card">
          <div class="card-header" style="margin-bottom:10px;">
            <h2 class="card-title">⚡ 快速加入飲食</h2>
            <span class="card-subtitle">已記 ${entries.length} 筆</span>
          </div>

          <!-- Primary Hero Camera Button (Direct iOS Camera capture="environment") -->
          <button type="button" class="hero-camera-btn" id="btn-dash-camera">
            <span>📷</span>
            <span>拍餐點 AI 辨識</span>
          </button>

          <!-- 4 Compact Entry Tiles -->
          <div class="quick-add-grid">
            <button type="button" class="quick-add-tile" id="btn-dash-gallery">
              <span class="quick-add-emoji">🖼️</span>
              <span class="quick-add-label">相簿選圖</span>
            </button>
            <button type="button" class="quick-add-tile" id="btn-dash-label">
              <span class="quick-add-emoji">🏷️</span>
              <span class="quick-add-label">拍成分表</span>
            </button>
            <button type="button" class="quick-add-tile" id="btn-dash-text">
              <span class="quick-add-emoji">✍️</span>
              <span class="quick-add-label">AI 文字記</span>
            </button>
            <button type="button" class="quick-add-tile" id="btn-dash-manual">
              <span class="quick-add-emoji">➕</span>
              <span class="quick-add-label">手動新增</span>
            </button>
          </div>

          <!-- AI Gap Meal Recommendation Pill -->
          <button type="button" class="gap-meal-pill" id="btn-dash-gap-meal">
            ✨ AI 缺口配餐建議
          </button>

          <!-- v2.0.0: Yesterday Breakfast Quick-Swipe Copy Rail -->
          ${buildBreakfastCopySectionHtml(state.selectedDateIso, false)}
        </div>

        <!-- Twin Compact Water & Workout Cards -->
        <div class="twin-cards">
          <!-- Left Twin: Water -->
          <div class="twin-card">
            <div class="twin-card-head twin-card-clickable" id="btn-twin-water-open" title="前往運動與喝水頁">
              <span style="color:var(--water);">💧 喝水</span>
              <span class="card-subtitle">${waterPct}% ›</span>
            </div>
            <div class="twin-card-metric" style="color:var(--water);">
              ${waterMl} <span style="font-size:11.5px;color:var(--text-muted);font-weight:600;">/ ${waterGoalMl}ml</span>
            </div>
            <div class="progress-track">
              <div class="progress-fill water" style="width:${waterPct}%"></div>
            </div>
            <div class="twin-water-btns">
              <button type="button" class="water-chip dash-water-btn" data-ml="250">+250</button>
              <button type="button" class="water-chip dash-water-btn" data-ml="500">+500</button>
            </div>
          </div>

          <!-- Right Twin: Workout & Steps (Click to jump to Tab 3) -->
          <div class="twin-card twin-card-clickable" id="btn-twin-workout-open" role="button" tabindex="0" title="前往運動與喝水分頁">
            <div class="twin-card-head">
              <span style="color:var(--primary-bright);">🔥 運動</span>
              <span class="card-subtitle">${workoutPct}% ›</span>
            </div>
            <div class="twin-card-metric">
              ${budget.activeCalories} <span style="font-size:11.5px;color:var(--text-muted);font-weight:600;">/ ${budget.workoutGoalKcal}kcal</span>
            </div>
            <div class="progress-track">
              <div class="progress-fill" style="width:${workoutPct}%"></div>
            </div>
            <div class="twin-card-sub">
              ${
                budget.syncedSteps > 0
                  ? `👣 ${budget.syncedSteps.toLocaleString()} 步・${budget.exerciseGapKcal > 0 ? `缺口 ${budget.exerciseGapKcal}` : '已達標'}`
                  : budget.exerciseGapKcal > 0
                    ? `距離目標還差 ${budget.exerciseGapKcal} kcal`
                    : '✅ 今日運動目標已達標'
              }
            </div>
          </div>
        </div>
      </div>
    </div>
  `;

  // Wire Dashboard Events
  container.querySelector('#btn-toggle-daymode')?.addEventListener('click', () => {
    const nextIsWorkout = !budget.isWorkoutDay;
    const nextOverride = nextIsWorkout === budget.isAutoWorkoutDay ? null : nextIsWorkout;
    store.setWorkoutDayOverride(state.selectedDateIso, nextOverride);
    showToast(nextIsWorkout ? '已切換為「運動日高蛋白模式」' : '已切換為「休息日模式」');
    renderAll();
  });

  container.querySelector('#btn-hero-setup-key')?.addEventListener('click', () => {
    openSettingsModal({ onSaved: renderAll });
  });

  container.querySelector('#btn-dash-camera')?.addEventListener('click', () => {
    const input = document.getElementById('input-meal-camera');
    if (input) {
      input.value = '';
      input.click();
    }
  });

  container.querySelector('#btn-dash-gallery')?.addEventListener('click', () => {
    const input = document.getElementById('input-meal-gallery');
    if (input) {
      input.value = '';
      input.click();
    }
  });

  container.querySelector('#btn-dash-label')?.addEventListener('click', () => {
    openLabelSourceChooser();
  });

  container.querySelector('#btn-dash-text')?.addEventListener('click', () => {
    openTextMealModal({
      targetDateIso: state.selectedDateIso,
      onAnalyzed: (result, dateIso) => {
        openMealPreviewModal({
          analysisResult: result,
          targetDateIso: dateIso,
          onSaved: (savedDate) => {
            state.selectedDateIso = savedDate;
            renderAll();
          }
        });
      }
    });
  });

  container.querySelector('#btn-dash-manual')?.addEventListener('click', () => {
    openManualFoodModal({
      entry: null,
      targetDateIso: state.selectedDateIso,
      onSaved: (savedDate) => {
        state.selectedDateIso = savedDate;
        renderAll();
      }
    });
  });

  container.querySelector('#btn-dash-gap-meal')?.addEventListener('click', async () => {
    showLoading('AI 規劃缺口配餐中...', '依剩餘熱量與 P/F/C 缺口搭配超商／居家簡易組合');
    try {
      const recResult = await recommendNextMeal({
        apiKey: store.getApiKey(),
        modelId: store.getModelId(),
        budget,
        dietaryPreferences: profile.dietaryPreferences,
        todayEntries: entries,
        onStatusUpdate: (sub) => showLoading('AI 規劃缺口配餐中...', sub)
      });
      hideLoading();
      openNextMealModal({
        recResult,
        targetDateIso: state.selectedDateIso,
        onLogged: renderAll
      });
    } catch (err) {
      hideLoading();
      showErrorModal(err);
    }
  });

  container.querySelectorAll('.dash-water-btn').forEach((btn) => {
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      const ml = Number(btn.getAttribute('data-ml'));
      store.addWaterLog(state.selectedDateIso, ml);
      showToast(`💧 已記錄喝水 +${ml} ml`);
      renderAll();
    });
  });

  container.querySelector('#btn-twin-water-open')?.addEventListener('click', () => {
    switchTab('activity');
  });

  container.querySelector('#btn-twin-workout-open')?.addEventListener('click', () => {
    switchTab('activity');
  });

  wireBreakfastCopySection(container, state.selectedDateIso);
}

function openLabelSourceChooser() {
  openModal({
    title: '🏷️ 拍成分表／營養標示',
    bodyHtml: `
      <div class="field-hint">
        選圖後將自動於本機等比例縮放至長邊上限 1024px 壓縮上傳，辨識營養標示並檢查高糖、高鈉與添加物警示。
      </div>
      <div style="display:flex;flex-direction:column;gap:10px;">
        <button type="button" class="btn btn-primary btn-block" id="btn-lbl-camera">📷 直接開啟相機拍成分表</button>
        <button type="button" class="btn btn-tonal btn-block" id="btn-lbl-gallery">🖼️ 從相簿選擇成分表照片</button>
      </div>
    `,
    onMount: ({ sheet, close }) => {
      sheet.querySelector('#btn-lbl-camera')?.addEventListener('click', () => {
        close();
        const input = document.getElementById('input-label-camera');
        if (input) {
          input.value = '';
          input.click();
        }
      });
      sheet.querySelector('#btn-lbl-gallery')?.addEventListener('click', () => {
        close();
        const input = document.getElementById('input-label-gallery');
        if (input) {
          input.value = '';
          input.click();
        }
      });
    }
  });
}

// ============================================================================
// Tab 2: 🍽️ 飲食明細（今日明細 ＋ 常用快速清單）
// ============================================================================

function renderFoodTab({ entries, dateIso }) {
  const container = document.getElementById('tab-food');
  if (!container) return;

  const quickFoods = store.getQuickFoods();
  const totalKcal = entries.reduce((s, e) => s + (Number(e.calories) || 0), 0);
  const totalP = entries.reduce((s, e) => s + (Number(e.proteinGrams) || 0), 0);
  const totalF = entries.reduce((s, e) => s + (Number(e.fatGrams) || 0), 0);
  const totalC = entries.reduce((s, e) => s + (Number(e.carbsGrams) || 0), 0);

  container.innerHTML = `
    <div class="seg-tabs" role="tablist">
      <button type="button" class="seg-tab ${state.foodSubTab === 'entries' ? 'active' : ''}" data-food-sub="entries">
        🍽️ 今日明細 (${entries.length})
      </button>
      <button type="button" class="seg-tab ${state.foodSubTab === 'quickfoods' ? 'active' : ''}" data-food-sub="quickfoods">
        ⭐ 常用快速清單 (${quickFoods.length})
      </button>
    </div>

    <div id="food-sub-slot"></div>
  `;

  container.querySelectorAll('[data-food-sub]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.foodSubTab = btn.getAttribute('data-food-sub');
      state.armedSwipeKey = null;
      renderFoodTab({ entries, dateIso });
    });
  });

  const subSlot = container.querySelector('#food-sub-slot');
  if (state.foodSubTab === 'entries') {
    renderFoodEntriesSubView(subSlot, { entries, dateIso, totalKcal, totalP, totalF, totalC });
  } else {
    renderQuickFoodsSubView(subSlot, { quickFoods, dateIso });
  }
}

function renderFoodEntriesSubView(slot, { entries, dateIso, totalKcal, totalP, totalF, totalC }) {
  slot.innerHTML = `
    <div style="display:flex;flex-direction:column;gap:12px;">
      ${buildBreakfastCopySectionHtml(dateIso, true)}

      <div class="card">
        <div class="card-header">
          <div>
            <h2 class="card-title">🍽️ 當日飲食紀錄（${entries.length} 筆）</h2>
            <div class="card-subtitle">點擊編輯／改日期與 AI 學習・左滑兩次刪除</div>
          </div>
          <button type="button" class="btn btn-tonal btn-xs" id="btn-foodtab-add">+ 新增</button>
        </div>
        <div class="entry-meta" style="margin-top:0;margin-bottom:12px;">
          <span class="badge badge-ai">${totalKcal} kcal</span>
          <span>P ${formatOneDecimal(totalP)}g</span>
          <span>F ${formatOneDecimal(totalF)}g</span>
          <span>C ${formatOneDecimal(totalC)}g</span>
        </div>
        <div id="food-groups-wrap"></div>
      </div>
    </div>
  `;

  wireBreakfastCopySection(slot, dateIso);

  slot.querySelector('#btn-foodtab-add')?.addEventListener('click', () => {
    openManualFoodModal({
      entry: null,
      targetDateIso: dateIso,
      onSaved: (savedDate) => {
        state.selectedDateIso = savedDate;
        renderAll();
      }
    });
  });

  const wrap = slot.querySelector('#food-groups-wrap');
  if (entries.length === 0) {
    wrap.innerHTML = `
      <div class="empty-state">
        這一天還沒有飲食紀錄。<br>
        可回「🏠 儀表板」拍照／文字記錄，或切到上方「⭐ 常用快速清單」一鍵加入！
      </div>
    `;
    return;
  }

  MEAL_TYPES.forEach((meal) => {
    const groupEntries = entries.filter((e) => e.mealType === meal.id);
    if (groupEntries.length === 0) return;

    const groupKcal = groupEntries.reduce((s, e) => s + (Number(e.calories) || 0), 0);
    const groupEl = document.createElement('div');
    groupEl.className = 'meal-group';
    groupEl.innerHTML = `
      <div class="meal-group-header">
        <span>${meal.emoji} ${meal.label}（${groupEntries.length}）</span>
        <span class="meal-group-kcal">${groupKcal} kcal</span>
      </div>
    `;

    groupEntries.forEach((entry) => {
      const swipeKey = `food:${entry.id}`;
      const isArmed = state.armedSwipeKey === swipeKey;
      const isAi = entry.sourceType && entry.sourceType.startsWith('AI_');

      const rowEl = document.createElement('div');
      rowEl.className = `swipe-container ${isArmed ? 'armed' : ''}`;
      rowEl.innerHTML = `
        <div class="swipe-bg">${isArmed ? '放開確認刪除' : '左滑預備刪除'}</div>
        <div class="swipe-content">
          <div class="entry-top">
            <div class="entry-name">${escapeHtml(entry.name)}</div>
            <div class="entry-kcal">${entry.calories} kcal</div>
          </div>
          <div class="entry-meta">
            <span class="badge">${escapeHtml(entry.category)}</span>
            ${isAi ? `<span class="badge badge-ai">AI</span>` : ''}
            ${entry.weightGrams > 0 ? `<span>${Math.round(entry.weightGrams)}g</span>` : ''}
            <span>P${formatOneDecimal(entry.proteinGrams)}</span>
            <span>F${formatOneDecimal(entry.fatGrams)}</span>
            <span>C${formatOneDecimal(entry.carbsGrams)}</span>
            <span>${formatTimeHHmm(entry.createdAt)}</span>
            <span class="entry-actions">
              <button type="button" class="row-mini-btn btn-row-edit">編輯</button>
              <button type="button" class="row-mini-btn danger ${isArmed ? 'armed-btn' : ''} btn-fallback-del">${isArmed ? '確認刪除' : '刪除'}</button>
            </span>
          </div>
          ${entry.note ? `<div class="field-hint" style="margin-top:4px;">${escapeHtml(entry.note)}</div>` : ''}
          ${isArmed ? `<div class="armed-banner"><span>再左滑一次確認刪除・點擊取消</span></div>` : ''}
        </div>
      `;

      const openEdit = () => {
        state.armedSwipeKey = null;
        openManualFoodModal({
          entry,
          targetDateIso: dateIso,
          onSaved: (savedDate) => {
            state.selectedDateIso = savedDate;
            renderAll();
          }
        });
      };

      const confirmDelete = () => {
        store.deleteFoodEntry(entry.id);
        state.armedSwipeKey = null;
        showToast(`已刪除：${entry.name}`);
        renderAll();
      };

      rowEl.querySelector('.btn-row-edit')?.addEventListener('click', (e) => {
        e.stopPropagation();
        openEdit();
      });

      rowEl.querySelector('.btn-fallback-del')?.addEventListener('click', (e) => {
        e.stopPropagation();
        if (isArmed) {
          confirmDelete();
        } else {
          state.armedSwipeKey = swipeKey;
          renderActiveTab();
        }
      });

      attachTwoStepSwipeDelete(rowEl, {
        isArmed,
        onArm: () => {
          state.armedSwipeKey = swipeKey;
          renderActiveTab();
        },
        onConfirm: confirmDelete,
        onCancel: () => {
          state.armedSwipeKey = null;
          renderActiveTab();
        },
        onNormalClick: openEdit
      });

      groupEl.appendChild(rowEl);
    });

    wrap.appendChild(groupEl);
  });
}

function renderQuickFoodsSubView(slot, { quickFoods, dateIso }) {
  const filtered = quickFoods.filter((q) => {
    if (state.qfFavOnly && !q.isFavorite) return false;
    if (state.qfCategory !== '全部' && q.categoryTag !== state.qfCategory) return false;
    if (state.qfSearch && !q.name.toLowerCase().includes(state.qfSearch.toLowerCase())) return false;
    return true;
  });

  const addWithMultiplier = (qf, mult) => {
    const m = Math.max(0.1, Number(mult) || 1);
    store.addFoodEntry(
      {
        dateIso,
        name: m === 1 ? qf.name : `${qf.name} (${formatOneDecimal(m)}x)`,
        category: qf.categoryTag,
        mealType: state.qfMealType,
        weightGrams: Math.round((qf.defaultGrams || 100) * m),
        calories: Math.round((qf.kcal || 0) * m),
        proteinGrams: Number(((qf.protein || 0) * m).toFixed(1)),
        fatGrams: Number(((qf.fat || 0) * m).toFixed(1)),
        carbsGrams: Number(((qf.carbs || 0) * m).toFixed(1)),
        note: '來自快速食物清單',
        sourceType: 'QUICK_FOOD',
        createdAt: replaceDateKeepingTime(Date.now(), dateIso)
      },
      { autoRecordQuickFood: false }
    );
    store.saveQuickFood({ ...qf, useCount: (qf.useCount || 1) + 1 });
    showToast(`已加入「${qf.name}」× ${formatOneDecimal(m)}`);
    renderAll();
  };

  slot.innerHTML = `
    <div class="card" style="display:flex;flex-direction:column;gap:10px;">
      <div class="card-header" style="margin-bottom:2px;">
        <h2 class="card-title">⭐ 常用快速清單</h2>
        <button type="button" class="btn btn-tonal btn-xs" id="btn-qf-inline-new">➕ 新增常用</button>
      </div>

      <div class="form-row">
        <div class="field">
          <label for="qf-inline-search">搜尋常用食物</label>
          <input type="search" id="qf-inline-search" placeholder="輸入關鍵字..." value="${escapeHtml(state.qfSearch)}">
        </div>
        <div class="field">
          <label for="qf-inline-meal">加入餐別</label>
          <select id="qf-inline-meal">
            ${MEAL_TYPES.map(
              (m) => `<option value="${m.id}" ${m.id === state.qfMealType ? 'selected' : ''}>${m.emoji} ${m.label}</option>`
            ).join('')}
          </select>
        </div>
      </div>

      <div class="chip-scroll">
        <button type="button" class="filter-chip ${state.qfFavOnly ? 'active' : ''}" id="btn-qf-inline-fav">★ 僅看釘選</button>
        ${['全部', ...FOOD_CATEGORIES]
          .map(
            (c) => `<button type="button" class="filter-chip ${state.qfCategory === c ? 'active' : ''}" data-qf-cat="${escapeHtml(c)}">${escapeHtml(c)}</button>`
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
                      state.qfExpandedId === q.id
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

  slot.querySelector('#btn-qf-inline-new')?.addEventListener('click', () => {
    openQuickFoodEditModal({ onSaved: renderAll });
  });

  slot.querySelector('#qf-inline-search')?.addEventListener('input', (e) => {
    state.qfSearch = e.target.value;
    renderQuickFoodsSubView(slot, { quickFoods: store.getQuickFoods(), dateIso });
    const next = slot.querySelector('#qf-inline-search');
    if (next) {
      next.focus();
      next.setSelectionRange(next.value.length, next.value.length);
    }
  });

  slot.querySelector('#qf-inline-meal')?.addEventListener('change', (e) => {
    state.qfMealType = e.target.value;
  });

  slot.querySelector('#btn-qf-inline-fav')?.addEventListener('click', () => {
    state.qfFavOnly = !state.qfFavOnly;
    renderQuickFoodsSubView(slot, { quickFoods: store.getQuickFoods(), dateIso });
  });

  slot.querySelectorAll('[data-qf-cat]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.qfCategory = btn.getAttribute('data-qf-cat');
      renderQuickFoodsSubView(slot, { quickFoods: store.getQuickFoods(), dateIso });
    });
  });

  slot.querySelectorAll('.qf-star').forEach((btn) => {
    btn.addEventListener('click', () => {
      store.toggleQuickFoodFavorite(Number(btn.getAttribute('data-id')));
      renderQuickFoodsSubView(slot, { quickFoods: store.getQuickFoods(), dateIso });
    });
  });

  slot.querySelectorAll('.qf-quick-add').forEach((btn) => {
    btn.addEventListener('click', () => {
      const qf = store.getQuickFoods().find((x) => x.id === Number(btn.getAttribute('data-id')));
      if (qf) addWithMultiplier(qf, 1);
    });
  });

  slot.querySelectorAll('.qf-toggle-mult').forEach((btn) => {
    btn.addEventListener('click', () => {
      const id = Number(btn.getAttribute('data-id'));
      state.qfExpandedId = state.qfExpandedId === id ? null : id;
      renderQuickFoodsSubView(slot, { quickFoods: store.getQuickFoods(), dateIso });
    });
  });

  slot.querySelectorAll('.qf-mult-go').forEach((btn) => {
    btn.addEventListener('click', () => {
      const qf = store.getQuickFoods().find((x) => x.id === Number(btn.getAttribute('data-id')));
      if (qf) addWithMultiplier(qf, Number(btn.getAttribute('data-mult')));
    });
  });

  slot.querySelectorAll('.qf-custom-go').forEach((btn) => {
    btn.addEventListener('click', () => {
      const id = Number(btn.getAttribute('data-id'));
      const input = slot.querySelector(`.qf-custom-mult[data-id="${id}"]`);
      const qf = store.getQuickFoods().find((x) => x.id === id);
      if (qf) addWithMultiplier(qf, Number(input?.value) || 1);
    });
  });

  slot.querySelectorAll('.qf-del').forEach((btn) => {
    btn.addEventListener('click', () => {
      store.deleteQuickFood(Number(btn.getAttribute('data-id')));
      state.qfExpandedId = null;
      showToast('已從快速清單移除');
      renderAll();
    });
  });
}

// ============================================================================
// Tab 3: 🔥 運動與喝水（iOS 雙軌同步 + 運動目標/MET + 喝水完整時間軸）
// ============================================================================

function renderActivityTab({ budget, profile, workouts, snapshot, waterMl, waterLogs, waterGoalMl }) {
  const container = document.getElementById('tab-activity');
  if (!container) return;

  const workoutPct = Math.min(100, Math.round((budget.activeCalories / Math.max(1, budget.workoutGoalKcal)) * 100));
  const metOptions = calculateMetCatchUpOptions(budget.exerciseGapKcal, profile.weightKg);

  const waterPct = Math.min(100, Math.round((waterMl / Math.max(1, waterGoalMl)) * 100));
  const waterRemain = Math.max(0, waterGoalMl - waterMl);

  const hasSyncedStats = Boolean(
    budget.syncedSteps > 0 || budget.syncedActiveKcal || budget.syncedTotalKcal
  );
  const syncedBadges = [];
  if (budget.syncedSteps > 0) syncedBadges.push(`👣 ${budget.syncedSteps.toLocaleString()} 步`);
  if (budget.syncedActiveKcal) {
    syncedBadges.push(`🔥 活動 ${budget.syncedActiveKcal} kcal`);
  } else if (budget.syncedActivitySource === 'STEPS' && budget.syncedActivityBurn > 0) {
    syncedBadges.push(`🔥 步數換算 ${budget.syncedActivityBurn} kcal`);
  }
  if (budget.syncedTotalKcal) {
    syncedBadges.push(`⌚ 總消耗 ${budget.syncedTotalKcal} kcal（供歷史報表對照）`);
  }

  const activePreset = QUICK_ACTIVITY_PRESETS.find((p) => p.id === state.selectedQuickActivityId) || null;
  const activePresetKcal = activePreset
    ? calculateQuickActivityKcal(activePreset.met, profile.weightKg, state.quickActivityMinutes)
    : 0;

  container.innerHTML = `
    <div class="dash-grid">
      <!-- Left Column: Daily Light Activity Quick Presets + Workout Target + Secondary Sync -->
      <div class="dash-col">
        <!-- v2.0.0: Quick Daily Light Activity & Walk Presets -->
        <div class="card">
          <div class="card-header" style="margin-bottom:8px;">
            <h2 class="card-title">⚡ 日常輕運動與步行快記</h2>
            <span class="card-subtitle">依體重 ${formatOneDecimal(profile.weightKg)}kg 換算</span>
          </div>

          <div class="qa-preset-rail" role="group" aria-label="日常輕運動預設標籤">
            ${QUICK_ACTIVITY_PRESETS.map(
              (p) => `
                <button type="button" class="qa-preset-btn ${state.selectedQuickActivityId === p.id ? 'active' : ''}" data-qa-id="${escapeHtml(p.id)}">
                  <span class="qa-preset-name">${p.emoji} ${escapeHtml(p.name)}</span>
                  <span class="qa-preset-met">MET ${p.met}</span>
                </button>
              `
            ).join('')}
          </div>

          ${
            activePreset
              ? `
                <div class="qa-drawer" id="qa-drawer">
                  <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;">
                    <strong style="font-size:13.5px;">${activePreset.emoji} ${escapeHtml(activePreset.name)}（MET ${activePreset.met}）</strong>
                    <button type="button" class="row-mini-btn" id="btn-qa-close">收合</button>
                  </div>
                  <div class="qa-dur-chips">
                    ${[15, 20, 30, 45, 60]
                      .map(
                        (m) => `<button type="button" class="qa-dur-chip ${Number(state.quickActivityMinutes) === m ? 'active' : ''}" data-qa-min="${m}">${m}分</button>`
                      )
                      .join('')}
                  </div>
                  <div class="qa-drawer-row">
                    <div style="display:flex;align-items:center;gap:6px;flex:1;min-width:130px;">
                      <label for="qa-custom-min" class="field-hint" style="margin:0;white-space:nowrap;">自訂分鐘：</label>
                      <input type="number" id="qa-custom-min" inputmode="numeric" min="1" max="600" value="${Math.max(1, Math.round(Number(state.quickActivityMinutes) || 30))}" style="width:88px;padding:7px 10px;">
                    </div>
                    <div class="qa-kcal-preview" id="qa-kcal-preview">預估 ${activePresetKcal} kcal</div>
                  </div>
                  <button type="button" class="btn btn-primary btn-sm btn-block" id="btn-qa-confirm">
                    ✅ 確認加入（+${activePresetKcal} kcal）
                  </button>
                </div>
              `
              : `<div class="field-hint" style="margin-top:8px;">點選上方任一日常活動，即可選擇時間並一鍵加入當日運動消耗。</div>`
          }
        </div>

        <!-- Workout Target, MET Catch-Up & Logs -->
        <div class="card">
          <div class="card-header">
            <h2 class="card-title">🔥 運動目標與 MET 補量</h2>
            <button type="button" class="btn btn-tonal btn-xs" id="btn-add-workout">+ 記運動</button>
          </div>

          <div style="display:flex;justify-content:space-between;font-size:12.5px;margin-bottom:6px;">
            <span>已消耗 <strong>${budget.activeCalories}</strong> / 目標 ${budget.workoutGoalKcal} kcal</span>
            <span style="color:${budget.exerciseGapKcal > 0 ? 'var(--warning)' : 'var(--primary-bright)'};font-weight:700;">
              ${budget.exerciseGapKcal > 0 ? `缺口 ${budget.exerciseGapKcal} kcal` : '✅ 今日達標'}
            </span>
          </div>
          <div class="progress-track">
            <div class="progress-fill" style="width:${workoutPct}%"></div>
          </div>

          ${
            metOptions.length > 0
              ? `
                <div class="field-hint" style="margin-top:10px;">MET 即時補量換算（依體重 ${formatOneDecimal(profile.weightKg)}kg，點擊直接帶入手動記運動）：</div>
                <div class="met-grid">
                  ${metOptions
                    .map(
                      (opt, idx) => `
                        <button type="button" class="met-chip" data-met-idx="${idx}">
                          <span class="met-chip-name">${escapeHtml(opt.name)}</span>
                          <span class="met-chip-meta">約 ${opt.estimatedMinutes} 分鐘（MET ${opt.met}）</span>
                        </button>
                      `
                    )
                    .join('')}
                </div>
                <button type="button" class="btn btn-tonal btn-sm btn-block" id="btn-ai-home-workout" style="margin-top:9px;">
                  ✨ AI 推薦居家徒手補量菜單（補 ${budget.exerciseGapKcal} kcal）
                </button>
              `
              : `
                <button type="button" class="btn btn-secondary btn-sm btn-block" id="btn-ai-home-workout" style="margin-top:10px;">
                  ✨ AI 產生 200 kcal 居家加練菜單
                </button>
              `
          }

          ${
            workouts.length > 0
              ? `
                <div style="margin-top:12px;padding-top:10px;border-top:1px solid var(--border);">
                  <div class="field-hint" style="margin-bottom:8px;">今日運動明細（左滑兩次刪除）</div>
                  <div id="workout-rows"></div>
                </div>
              `
              : `<div class="field-hint" style="margin-top:10px;">尚無運動明細，可點上方日常快記、右上「+ 記運動」或下方截圖／捷徑同步。</div>`
          }
        </div>

        <!-- Secondary Action Card: iOS Zero-Server Dual-Track Sync -->
        <div class="card">
          <div class="card-header" style="margin-bottom:8px;">
            <h2 class="card-title">📲 iOS 步數與運動雙軌同步</h2>
            <span class="badge badge-ai">零伺服器</span>
          </div>
          <div class="field-hint">
            有 <code>activeKcal</code> 時以活動熱量為主（不重複疊加步數）；僅有步數時依體重以 <code>步數 × 體重 × 0.0005</code> 換算。
          </div>

          <div class="sync-action-row">
            <button type="button" class="btn btn-tonal btn-sm" id="btn-sync-screenshot">📷 截圖同步步數／運動</button>
            <button type="button" class="btn btn-secondary btn-sm" id="btn-sync-shortcut">📋 從 iOS 捷徑同步</button>
          </div>

          ${
            hasSyncedStats
              ? `
                <div class="synced-stats-box">
                  <div class="synced-stats-text">${escapeHtml(syncedBadges.join('・'))}</div>
                  <div class="synced-stats-actions">
                    <button type="button" class="row-mini-btn" id="btn-sync-edit">微調</button>
                    <button type="button" class="row-mini-btn danger" id="btn-sync-clear">清除</button>
                  </div>
                </div>
              `
              : ''
          }

          <div style="margin-top:10px;">
            ${renderShortcutGuideAccordion(false)}
          </div>
        </div>
      </div>

      <!-- Right Column: Full Water Panel + Timeline -->
      <div class="dash-col">
        <div class="card">
          <div class="card-header">
            <h2 class="card-title" style="color:var(--water);">💧 喝水完整紀錄</h2>
            <span class="card-subtitle">${waterMl} / ${waterGoalMl} ml (${waterPct}%)</span>
          </div>

          <div class="progress-track" style="height:12px;">
            <div class="progress-fill water" style="width:${waterPct}%"></div>
          </div>
          <div class="field-hint" style="margin-top:7px;">
            ${waterRemain === 0 ? '🎉 今日喝水目標已達成！' : `距離今日目標還差 ${waterRemain} ml`}
          </div>

          <div class="water-chips">
            <button type="button" class="water-chip" data-ml="150">+150ml</button>
            <button type="button" class="water-chip" data-ml="250">+250ml</button>
            <button type="button" class="water-chip" data-ml="500">+500ml</button>
            <button type="button" class="btn btn-secondary btn-xs" id="btn-water-custom">自訂</button>
            <button type="button" class="btn btn-secondary btn-xs" id="btn-water-undo" ${waterLogs.length === 0 ? 'disabled style="opacity:0.45;"' : ''}>復原</button>
          </div>

          <div class="water-timeline">
            <div class="field-hint" style="font-weight:700;color:var(--text-secondary);">今日喝水時間軸（共 ${waterLogs.length} 筆）</div>
            ${
              waterLogs.length === 0
                ? `<div class="empty-state" style="padding:14px;">今天還沒有喝水紀錄，點上方按鈕快速記一杯！</div>`
                : [...waterLogs]
                    .reverse()
                    .map(
                      (w) => `
                        <div class="water-timeline-item">
                          <span style="color:var(--text-muted);">🕒 ${formatTimeHHmm(w.timestamp)}</span>
                          <span style="color:var(--water);font-weight:700;">+${w.amountMl} ml</span>
                        </div>
                      `
                    )
                    .join('')
            }
          </div>
        </div>
      </div>
    </div>
  `;

  // v2.0.0: Quick Daily Light Activity Preset Wiring
  container.querySelectorAll('.qa-preset-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      const id = btn.getAttribute('data-qa-id');
      if (state.selectedQuickActivityId === id) {
        state.selectedQuickActivityId = null;
      } else {
        const preset = QUICK_ACTIVITY_PRESETS.find((p) => p.id === id);
        state.selectedQuickActivityId = id;
        if (preset) state.quickActivityMinutes = preset.defaultMinutes || 30;
      }
      renderAll();
    });
  });

  container.querySelector('#btn-qa-close')?.addEventListener('click', () => {
    state.selectedQuickActivityId = null;
    renderAll();
  });

  const refreshQaDrawerKcal = (mins) => {
    if (!activePreset) return;
    const safeMin = Math.max(1, Math.min(600, Math.round(Number(mins) || 1)));
    state.quickActivityMinutes = safeMin;
    const kcal = calculateQuickActivityKcal(activePreset.met, profile.weightKg, safeMin);
    const previewEl = container.querySelector('#qa-kcal-preview');
    const confirmEl = container.querySelector('#btn-qa-confirm');
    if (previewEl) previewEl.textContent = `預估 ${kcal} kcal`;
    if (confirmEl) confirmEl.textContent = `✅ 確認加入（+${kcal} kcal）`;
    container.querySelectorAll('.qa-dur-chip').forEach((chip) => {
      chip.classList.toggle('active', Number(chip.getAttribute('data-qa-min')) === safeMin);
    });
  };

  container.querySelectorAll('.qa-dur-chip').forEach((btn) => {
    btn.addEventListener('click', () => {
      const m = Number(btn.getAttribute('data-qa-min')) || 30;
      const customInput = container.querySelector('#qa-custom-min');
      if (customInput) customInput.value = String(m);
      refreshQaDrawerKcal(m);
    });
  });

  container.querySelector('#qa-custom-min')?.addEventListener('input', (e) => {
    refreshQaDrawerKcal(e.target.value);
  });

  container.querySelector('#btn-qa-confirm')?.addEventListener('click', () => {
    if (!activePreset) return;
    const mins = Math.max(
      1,
      Math.min(600, Math.round(Number(container.querySelector('#qa-custom-min')?.value) || state.quickActivityMinutes || 30))
    );
    const kcal = calculateQuickActivityKcal(activePreset.met, profile.weightKg, mins);
    const added = store.addWorkoutLog({
      dateKey: state.selectedDateIso,
      name: `${activePreset.emoji} ${activePreset.name}`,
      workoutType: activePreset.workoutType,
      durationMin: mins,
      caloriesKcal: kcal,
      source: 'QUICK_PRESET',
      timestamp: replaceDateKeepingTime(Date.now(), state.selectedDateIso)
    });
    state.selectedQuickActivityId = null;
    renderAll();
    showToast(`🔥 已記錄「${activePreset.name}」${mins}分（+${kcal} kcal）`, {
      durationMs: 4200,
      actionLabel: '復原',
      onAction: () => {
        if (added?.id) {
          store.deleteWorkoutLog(added.id);
          renderAll();
          showToast('已復原剛剛新增的運動紀錄');
        }
      }
    });
  });

  // Track A: AI Vision Screenshot Sync
  container.querySelector('#btn-sync-screenshot')?.addEventListener('click', () => {
    const input = document.getElementById('input-fitness-screenshot');
    if (input) {
      input.value = '';
      input.click();
    }
  });

  // Track B: iOS Shortcut Sync Modal (One-Tap Install, Launch Shortcut & Clipboard Import)
  container.querySelector('#btn-sync-shortcut')?.addEventListener('click', () => {
    openShortcutPasteModal({
      initialText: '',
      clipboardBlocked: false,
      targetDateIso: state.selectedDateIso,
      onSaved: renderAll
    });
  });

  container.querySelector('#btn-sync-edit')?.addEventListener('click', () => {
    openSyncConfirmModal({
      syncData: {
        sourceApp: '已同步數據',
        summary: '可微調當日的步數、活動消耗與紀錄數值。',
        steps: snapshot?.steps ?? null,
        activeKcal: snapshot?.syncedActiveKcal ?? null,
        totalKcal: snapshot?.totalKcal ?? null,
        weightKg: snapshot?.syncedWeightKg ?? null,
        workouts: [],
        syncSource: 'EDIT'
      },
      targetDateIso: state.selectedDateIso,
      onSaved: renderAll
    });
  });

  container.querySelector('#btn-sync-clear')?.addEventListener('click', () => {
    store.clearDailyActivity(state.selectedDateIso);
    showToast('已清除當日同步的步數與活動消耗');
    renderAll();
  });

  container.querySelector('#btn-add-workout')?.addEventListener('click', () => {
    openWorkoutLogModal({ targetDateIso: state.selectedDateIso, onSaved: renderAll });
  });

  container.querySelectorAll('.met-chip').forEach((btn) => {
    btn.addEventListener('click', () => {
      const opt = metOptions[Number(btn.getAttribute('data-met-idx'))];
      if (!opt) return;
      openWorkoutLogModal({
        targetDateIso: state.selectedDateIso,
        prefill: {
          name: opt.name,
          workoutType: opt.workoutType,
          durationMin: opt.estimatedMinutes,
          caloriesKcal: opt.targetKcal
        },
        onSaved: renderAll
      });
    });
  });

  container.querySelector('#btn-ai-home-workout')?.addEventListener('click', async () => {
    const gap = budget.exerciseGapKcal > 0 ? budget.exerciseGapKcal : 200;
    showLoading('AI 設計居家補量菜單中...', `針對 ${gap} kcal 缺口規劃徒手訓練`);
    try {
      const planResult = await recommendHomeWorkout({
        apiKey: store.getApiKey(),
        modelId: store.getModelId(),
        gapKcal: gap,
        weightKg: profile.weightKg,
        onStatusUpdate: (sub) => showLoading('AI 設計居家補量菜單中...', sub)
      });
      hideLoading();
      openHomeWorkoutModal({
        planResult,
        targetDateIso: state.selectedDateIso,
        onLogged: renderAll
      });
    } catch (err) {
      hideLoading();
      showErrorModal(err);
    }
  });

  // Water actions
  container.querySelectorAll('.water-chip').forEach((btn) => {
    btn.addEventListener('click', () => {
      const ml = Number(btn.getAttribute('data-ml'));
      store.addWaterLog(state.selectedDateIso, ml);
      showToast(`💧 已記錄喝水 +${ml} ml`);
      renderAll();
    });
  });

  container.querySelector('#btn-water-custom')?.addEventListener('click', () => {
    openModal({
      title: '💧 自訂喝水量',
      bodyHtml: `
        <div class="field">
          <label for="custom-water-ml">輸入本次喝水量（ml）</label>
          <input type="number" id="custom-water-ml" inputmode="numeric" min="10" max="5000" value="350">
        </div>
      `,
      footerHtml: `
        <button type="button" class="btn btn-secondary" id="btn-cw-cancel">取消</button>
        <button type="button" class="btn btn-primary" id="btn-cw-ok">加入喝水</button>
      `,
      onMount: ({ sheet, close }) => {
        sheet.querySelector('#btn-cw-cancel')?.addEventListener('click', close);
        sheet.querySelector('#btn-cw-ok')?.addEventListener('click', () => {
          const ml = Math.round(Number(sheet.querySelector('#custom-water-ml').value) || 0);
          if (ml <= 0) {
            showToast('請輸入大於 0 的毫升數');
            return;
          }
          store.addWaterLog(state.selectedDateIso, ml);
          showToast(`💧 已記錄喝水 +${ml} ml`);
          close();
          renderAll();
        });
      }
    });
  });

  container.querySelector('#btn-water-undo')?.addEventListener('click', () => {
    const undone = store.undoLastWaterLog(state.selectedDateIso);
    if (undone) {
      showToast(`已復原最近一筆喝水（-${undone.amountMl} ml）`);
      renderAll();
    }
  });

  // Workout rows with two-step swipe delete
  const rowsWrap = container.querySelector('#workout-rows');
  if (rowsWrap) {
    workouts.forEach((w) => {
      const swipeKey = `workout:${w.id}`;
      const isArmed = state.armedSwipeKey === swipeKey;
      const rowEl = document.createElement('div');
      rowEl.className = `swipe-container ${isArmed ? 'armed' : ''}`;
      rowEl.innerHTML = `
        <div class="swipe-bg">${isArmed ? '放開確認刪除' : '左滑預備刪除'}</div>
        <div class="swipe-content">
          <div class="entry-top">
            <div class="entry-name">🏃 ${escapeHtml(w.name)}</div>
            <div class="entry-kcal">${w.includedInActiveKcal ? `${w.caloriesKcal} kcal` : `-${w.caloriesKcal} kcal`}</div>
          </div>
          <div class="entry-meta">
            <span class="badge">${escapeHtml(w.workoutType)}</span>
            ${w.includedInActiveKcal ? `<span class="badge badge-ai">已計入活動</span>` : ''}
            <span>${w.durationMin} 分鐘</span>
            <span>${formatTimeHHmm(w.timestamp)}</span>
            <span class="entry-actions">
              <button type="button" class="row-mini-btn danger ${isArmed ? 'armed-btn' : ''} btn-fallback-del">${isArmed ? '確認刪除' : '刪除'}</button>
            </span>
          </div>
          ${isArmed ? `<div class="armed-banner"><span>再左滑一次確認刪除・點擊取消</span></div>` : ''}
        </div>
      `;

      const confirmDelete = () => {
        store.deleteWorkoutLog(w.id);
        state.armedSwipeKey = null;
        showToast(`已刪除運動紀錄：${w.name}`);
        renderAll();
      };

      rowEl.querySelector('.btn-fallback-del')?.addEventListener('click', (e) => {
        e.stopPropagation();
        if (isArmed) {
          confirmDelete();
        } else {
          state.armedSwipeKey = swipeKey;
          renderActiveTab();
        }
      });

      attachTwoStepSwipeDelete(rowEl, {
        isArmed,
        onArm: () => {
          state.armedSwipeKey = swipeKey;
          renderActiveTab();
        },
        onConfirm: confirmDelete,
        onCancel: () => {
          state.armedSwipeKey = null;
          renderActiveTab();
        },
        onNormalClick: null
      });

      rowsWrap.appendChild(rowEl);
    });
  }
}

// ============================================================================
// Image Input Pipeline (Meal Photo, Nutrition Label & Fitness Screenshot)
// ============================================================================

async function handleSelectedImage(file, kind) {
  if (!file) return;
  const isFitness = kind === 'fitness';
  showLoading(
    '正在壓縮圖片...',
    isFitness
      ? '等比例縮放至 1024px JPEG (品質 0.80)'
      : '等比例縮放至 1024px JPEG (品質 0.82)'
  );
  try {
    const compressed = await compressImageToBase64(
      file,
      isFitness ? { maxLongEdge: 1024, quality: 0.80 } : { maxLongEdge: 1024, quality: 0.82 }
    );
    if (kind === 'meal') {
      showLoading(
        'AI 餐點視覺分析中...',
        `圖片已壓縮至 ${compressed.width}×${compressed.height} (${compressed.approxKb} KB)`
      );
      const result = await analyzeMealPhoto({
        apiKey: store.getApiKey(),
        modelId: store.getModelId(),
        imageBase64: compressed.base64,
        imageDataUrl: compressed.dataUrl,
        mimeType: compressed.mimeType,
        calibrations: store.getCalibrations(20),
        onStatusUpdate: (sub) => showLoading('AI 餐點視覺分析中...', sub)
      });
      hideLoading();
      openMealPreviewModal({
        analysisResult: result,
        targetDateIso: state.selectedDateIso,
        onSaved: (savedDate) => {
          state.selectedDateIso = savedDate;
          renderAll();
        }
      });
    } else if (kind === 'fitness') {
      showLoading(
        'AI 辨識運動／步數截圖中...',
        `截圖已壓縮至 ${compressed.width}×${compressed.height} (${compressed.approxKb} KB)`
      );
      const syncData = await analyzeFitnessScreenshot({
        apiKey: store.getApiKey(),
        modelId: store.getModelId(),
        imageBase64: compressed.base64,
        imageDataUrl: compressed.dataUrl,
        mimeType: compressed.mimeType,
        onStatusUpdate: (sub) => showLoading('AI 辨識運動／步數截圖中...', sub)
      });
      hideLoading();
      openSyncConfirmModal({
        syncData,
        targetDateIso: state.selectedDateIso,
        onSaved: renderAll
      });
    } else {
      showLoading(
        'AI 判讀營養標示與成分表中...',
        `圖片已壓縮至 ${compressed.width}×${compressed.height} (${compressed.approxKb} KB)`
      );
      const labelResult = await analyzeNutritionLabel({
        apiKey: store.getApiKey(),
        modelId: store.getModelId(),
        imageBase64: compressed.base64,
        imageDataUrl: compressed.dataUrl,
        mimeType: compressed.mimeType,
        onStatusUpdate: (sub) => showLoading('AI 判讀營養標示與成分表中...', sub)
      });
      hideLoading();
      openNutritionLabelModal({
        labelResult,
        targetDateIso: state.selectedDateIso,
        onSaved: (savedDate) => {
          state.selectedDateIso = savedDate;
          renderAll();
        }
      });
    }
  } catch (err) {
    hideLoading();
    showErrorModal(err);
  }
}

function wireFileInputs() {
  const bindings = [
    ['input-meal-camera', 'meal'],
    ['input-meal-gallery', 'meal'],
    ['input-label-camera', 'label'],
    ['input-label-gallery', 'label'],
    ['input-fitness-screenshot', 'fitness']
  ];
  bindings.forEach(([id, kind]) => {
    const el = document.getElementById(id);
    if (!el) return;
    el.addEventListener('change', () => {
      const file = el.files?.[0];
      el.value = '';
      if (file) handleSelectedImage(file, kind);
    });
  });
}

// ============================================================================
// Global Wiring, Offline Indicator & Service Worker Registration
// ============================================================================

function wireGlobalControls() {
  document.getElementById('btn-quick-theme')?.addEventListener('click', () => {
    const profile = store.getProfile();
    const nextThemeId = getNextThemeId(profile.themeStyle);
    store.saveProfile({ themeStyle: nextThemeId });
    const { theme } = applyThemeAndLayout(nextThemeId, profile.layoutDensity);
    showToast(`🎨 主題已切換為「${theme.name}」`);
  });

  document.getElementById('btn-open-settings')?.addEventListener('click', () => {
    openSettingsModal({ onSaved: renderAll });
  });

  document.querySelectorAll('#main-tab-nav .tab-nav-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      switchTab(btn.getAttribute('data-tab'));
    });
  });
}

function wireOfflineIndicator() {
  const badge = document.getElementById('offline-badge');
  const sync = () => {
    if (!badge) return;
    badge.classList.toggle('hidden', navigator.onLine);
  };
  window.addEventListener('online', sync);
  window.addEventListener('offline', sync);
  sync();
}

function registerServiceWorker() {
  if ('serviceWorker' in navigator) {
    const hadController = Boolean(navigator.serviceWorker.controller);
    let hasReloaded = false;

    navigator.serviceWorker.addEventListener('controllerchange', () => {
      if (hadController && !hasReloaded) {
        hasReloaded = true;
        window.location.reload();
      }
    });

    window.addEventListener('load', () => {
      navigator.serviceWorker
        .register('./sw.js', { scope: './', updateViaCache: 'none' })
        .then((reg) => {
          reg.update().catch(() => {});
          document.addEventListener('visibilitychange', () => {
            if (document.visibilityState === 'visible') {
              reg.update().catch(() => {});
            }
          });
        })
        .catch((err) => {
          console.warn('Service Worker registration failed:', err);
        });
    });
  }
}

// ============================================================================
// iOS Shortcut Return Auto-Banner & One-Tap Clipboard Import
// ============================================================================

const SHORTCUT_RETURN_WINDOW_MS = 3 * 60 * 1000;

function dismissShortcutReturnBanner() {
  const root = document.getElementById('shortcut-return-banner-root');
  if (root) root.innerHTML = '';
}

function showShortcutReturnBanner() {
  const root = document.getElementById('shortcut-return-banner-root');
  if (!root) return;

  root.innerHTML = `
    <div class="shortcut-return-banner" role="region" aria-label="iOS 捷徑返回匯入提示">
      <button type="button" class="shortcut-banner-action" id="btn-shortcut-banner-import">
        <span>⚡ 已從 iOS 捷徑返回，點此一鍵匯入今日數據</span>
      </button>
      <button type="button" class="shortcut-banner-close" id="btn-shortcut-banner-close" aria-label="關閉">&times;</button>
    </div>
  `;

  root.querySelector('#btn-shortcut-banner-close')?.addEventListener('click', dismissShortcutReturnBanner);

  // CRITICAL: Synchronously invoke navigator.clipboard.readText() as the VERY FIRST
  // call inside the click handler (zero await beforehand) for iOS Safari user-gesture rules.
  root.querySelector('#btn-shortcut-banner-import')?.addEventListener('click', () => {
    const readPromise =
      navigator.clipboard && typeof navigator.clipboard.readText === 'function'
        ? navigator.clipboard.readText()
        : Promise.reject(new Error('Clipboard API unavailable'));

    dismissShortcutReturnBanner();

    readPromise
      .then((clipText) => {
        const text = String(clipText || '').trim();
        if (text) {
          const parsed = parseShortcutSyncText(text);
          if (parsed.hasAnyData) {
            openSyncConfirmModal({
              syncData: {
                sourceApp: 'iOS 捷徑',
                summary: `已自動讀取剪貼簿（${parsed.formatDetected === 'JSON' ? 'JSON 格式' : '中文關鍵字格式'}）`,
                steps: parsed.steps,
                activeKcal: parsed.activeKcal,
                totalKcal: parsed.totalKcal,
                weightKg: parsed.weightKg,
                workouts: parsed.workouts,
                syncSource: 'SHORTCUT'
              },
              targetDateIso: state.selectedDateIso,
              onSaved: renderAll
            });
            return;
          }
        }
        openShortcutPasteModal({
          initialText: text,
          clipboardBlocked: true,
          focusManualPaste: true,
          targetDateIso: state.selectedDateIso,
          onSaved: renderAll
        });
      })
      .catch(() => {
        openShortcutPasteModal({
          initialText: '',
          clipboardBlocked: true,
          focusManualPaste: true,
          targetDateIso: state.selectedDateIso,
          onSaved: renderAll
        });
      });
  });
}

function checkPendingShortcutReturn() {
  let rawTs = null;
  try {
    rawTs = sessionStorage.getItem(PENDING_SHORTCUT_SYNC_KEY);
  } catch {
    return;
  }
  if (!rawTs) return;

  const elapsed = Date.now() - Number(rawTs);
  try {
    sessionStorage.removeItem(PENDING_SHORTCUT_SYNC_KEY);
  } catch {
    // Ignore storage removal errors
  }

  if (Number.isFinite(elapsed) && elapsed >= 0 && elapsed <= SHORTCUT_RETURN_WINDOW_MS) {
    showShortcutReturnBanner();
  }
}

function wireShortcutReturnListener() {
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') {
      checkPendingShortcutReturn();
    }
  });
  window.addEventListener('focus', () => {
    checkPendingShortcutReturn();
  });
  checkPendingShortcutReturn();
}

// ============================================================================
// Boot
// ============================================================================

function boot() {
  const profile = store.getProfile();
  applyThemeAndLayout(profile.themeStyle, profile.layoutDensity);
  const versionBadge = document.getElementById('app-version-badge');
  if (versionBadge) versionBadge.textContent = APP_VERSION;
  wireGlobalControls();
  wireFileInputs();
  wireOfflineIndicator();
  wireShortcutReturnListener();
  registerServiceWorker();
  renderAll();
}

boot();
