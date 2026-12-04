// ============================================================================
// VITA log — Main Application Controller (Offline-First iOS Safari PWA)
// ============================================================================

import {
  APP_VERSION,
  MEAL_TYPES,
  calculateCalorieBudget,
  calculateMetCatchUpOptions,
  formatDisplayDate,
  formatOneDecimal,
  formatTimeHHmm,
  getTodayIso,
  shiftDateIso
} from './models.js';
import { store } from './storage.js';
import { compressImageToBase64 } from './image.js';
import {
  analyzeFitnessScreenshot,
  analyzeMealPhoto,
  analyzeNutritionLabel,
  recommendHomeWorkout,
  recommendNextMeal
} from './gemini.js';
import {
  openShortcutPasteModal,
  openSyncConfirmModal,
  parseShortcutSyncText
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
  openQuickFoodsModal,
  openSettingsModal,
  openTextMealModal,
  openWorkoutLogModal
} from './dialogs.js';
import { openReportModal } from './report.js';

const state = {
  selectedDateIso: getTodayIso(),
  armedSwipeKey: null // e.g. 'food:123' or 'workout:456'
};

// ============================================================================
// Rendering Pipeline
// ============================================================================

function renderAll() {
  const dateIso = state.selectedDateIso;
  const profile = store.getProfile();
  const entries = store.getFoodEntriesByDate(dateIso);
  const workouts = store.getWorkoutLogsByDate(dateIso);
  const waterMl = store.getTotalWaterMl(dateIso);
  const waterLogs = store.getWaterLogsByDate(dateIso);
  const snapshot = store.getDailySnapshot(dateIso);
  const override = snapshot?.workoutDayOverride ?? null;

  const budget = calculateCalorieBudget(profile, entries, workouts, override, snapshot);

  renderDateSwitcher(dateIso);
  renderBudgetCard(budget, profile);
  renderAiActionsPanel(budget, profile, entries);
  renderWaterCard(waterMl, profile.dailyWaterGoalMl || 2500, waterLogs.length);
  renderWorkoutCard(budget, profile, workouts, snapshot);
  renderFoodList(entries, dateIso);
}

function renderDateSwitcher(dateIso) {
  const slot = document.getElementById('date-switcher-slot');
  if (!slot) return;
  const isToday = dateIso === getTodayIso();

  slot.innerHTML = `
    <div class="date-bar">
      <button type="button" class="date-nav-btn" id="btn-date-prev" aria-label="前一天">‹</button>
      <div class="date-center">
        <label class="date-picker-label" title="點擊選擇日期">
          <span>📅 ${escapeHtml(formatDisplayDate(dateIso))}</span>
          <input type="date" id="input-date-jump" class="date-picker-native" value="${escapeHtml(dateIso)}">
        </label>
        ${!isToday ? `<button type="button" class="btn-today-pill" id="btn-date-today">回今天</button>` : ''}
      </div>
      <button type="button" class="date-nav-btn" id="btn-date-next" aria-label="後一天">›</button>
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

function renderBudgetCard(budget, profile) {
  const slot = document.getElementById('budget-card-slot');
  if (!slot) return;

  const pct = Math.min(100, Math.round((budget.consumedCalories / Math.max(1, budget.targetCalories)) * 100));
  const isOver = budget.remainingCalories < 0;

  const pPct = Math.min(100, Math.round((budget.consumedProteinG / Math.max(1, budget.targetProteinG)) * 100));
  const fPct = Math.min(100, Math.round((budget.consumedFatG / Math.max(1, budget.targetFatG)) * 100));
  const cPct = Math.min(100, Math.round((budget.consumedCarbsG / Math.max(1, budget.targetCarbsG)) * 100));

  const modeLabel = budget.isWorkoutDay
    ? `🔥 運動日高蛋白${budget.isWorkoutDayManuallyOverridden ? ' (手動)' : ' (自動)'}`
    : `🌿 休息日模式${budget.isWorkoutDayManuallyOverridden ? ' (手動)' : ''}`;

  slot.innerHTML = `
    <div class="card card-hero">
      <div class="budget-top">
        <div>
          <div class="budget-remaining-label">${isOver ? '今日已超出預算' : '今日剩餘熱量預算'}</div>
          <div class="budget-remaining-value ${isOver ? 'over' : ''}">
            ${isOver ? `+${Math.abs(budget.remainingCalories)}` : budget.remainingCalories}<span class="budget-unit">kcal</span>
          </div>
        </div>
        <button type="button" class="day-mode-chip ${budget.isWorkoutDay ? 'workout' : ''}" id="btn-toggle-daymode" title="點擊一鍵切換運動日／休息日">
          ${modeLabel}
        </button>
      </div>

      <div style="margin-top:12px;">
        <div class="progress-track">
          <div class="progress-fill ${isOver ? 'over' : ''}" style="width:${pct}%"></div>
        </div>
      </div>

      <div class="budget-stats-row">
        <div class="mini-stat">
          <div class="mini-stat-label">目標預算</div>
          <div class="mini-stat-value">${budget.targetCalories}</div>
        </div>
        <div class="mini-stat">
          <div class="mini-stat-label">已攝取</div>
          <div class="mini-stat-value">${budget.consumedCalories}</div>
        </div>
        <div class="mini-stat">
          <div class="mini-stat-label">BMR (${escapeHtml(budget.bmrShortLabel || 'MSJ')})</div>
          <div class="mini-stat-value">${budget.bmrCalories}</div>
        </div>
      </div>

      <div class="formula-note">${escapeHtml(budget.formulaBreakdown)}</div>
      ${
        budget.isBmrFloorApplied
          ? `<div class="bmr-floor-note">${escapeHtml(budget.bmrFloorNote)}</div>`
          : ''
      }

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
              <span style="font-size:12.5px;">尚未設定 Gemini API Key，設定後即可使用 AI 拍照與辨識功能。</span>
              <button type="button" class="btn btn-warning btn-xs" id="btn-hero-setup-key" style="white-space:nowrap;">前往設定</button>
            </div>`
          : ''
      }
    </div>
  `;

  // One-click cycle: toggle between Workout Day and Rest Day (or return to Auto if matching auto)
  slot.querySelector('#btn-toggle-daymode')?.addEventListener('click', () => {
    const nextIsWorkout = !budget.isWorkoutDay;
    const nextOverride = nextIsWorkout === budget.isAutoWorkoutDay ? null : nextIsWorkout;
    store.setWorkoutDayOverride(state.selectedDateIso, nextOverride);
    showToast(nextIsWorkout ? '已切換為「運動日高蛋白模式」' : '已切換為「休息日模式」');
    renderAll();
  });

  slot.querySelector('#btn-hero-setup-key')?.addEventListener('click', () => {
    openSettingsModal({ onSaved: renderAll });
  });
}

function renderAiActionsPanel(budget, profile, entries) {
  const slot = document.getElementById('ai-actions-slot');
  if (!slot) return;

  slot.innerHTML = `
    <div class="card">
      <div class="card-header">
        <h2 class="card-title">✨ AI 飲食辨識四合一</h2>
        <span class="card-subtitle">${escapeHtml(store.getModelId())}</span>
      </div>

      <div class="ai-grid">
        <button type="button" class="ai-tile primary" id="btn-ai-meal-photo">
          <span class="ai-tile-title">📸 拍餐點辨識</span>
          <span class="ai-tile-sub">拍照／相簿・自動壓縮</span>
        </button>
        <button type="button" class="ai-tile" id="btn-ai-label-photo">
          <span class="ai-tile-title">🏷️ 拍成分表</span>
          <span class="ai-tile-sub">營養標示・糖鈉警示</span>
        </button>
        <button type="button" class="ai-tile" id="btn-ai-text-meal">
          <span class="ai-tile-title">🗣️ 文字／語音記</span>
          <span class="ai-tile-sub">一句話自然語言分析</span>
        </button>
        <button type="button" class="ai-tile" id="btn-manual-add">
          <span class="ai-tile-title">✏️ 手動新增</span>
          <span class="ai-tile-sub">支援 AI 鎖熱量反推</span>
        </button>
      </div>

      <div class="ai-sub-row">
        <button type="button" class="btn btn-tonal btn-sm" id="btn-ai-nextmeal">🍱 AI 推薦下一餐</button>
        <button type="button" class="btn btn-secondary btn-sm" id="btn-quick-food-inline">⭐ 快速食物清單</button>
      </div>
    </div>
  `;

  // Meal Photo -> iOS Camera vs Gallery dedicated chooser
  slot.querySelector('#btn-ai-meal-photo')?.addEventListener('click', () => {
    openPhotoSourceChooser('meal');
  });

  // Label Photo -> iOS Camera vs Gallery dedicated chooser
  slot.querySelector('#btn-ai-label-photo')?.addEventListener('click', () => {
    openPhotoSourceChooser('label');
  });

  slot.querySelector('#btn-ai-text-meal')?.addEventListener('click', () => {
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

  slot.querySelector('#btn-manual-add')?.addEventListener('click', () => {
    openManualFoodModal({
      entry: null,
      targetDateIso: state.selectedDateIso,
      onSaved: (savedDate) => {
        state.selectedDateIso = savedDate;
        renderAll();
      }
    });
  });

  slot.querySelector('#btn-quick-food-inline')?.addEventListener('click', () => {
    openQuickFoodsModal({ targetDateIso: state.selectedDateIso, onAdded: renderAll });
  });

  slot.querySelector('#btn-ai-nextmeal')?.addEventListener('click', async () => {
    showLoading('AI 規劃下一餐中...', '依剩餘熱量與三大營養素缺口設計台灣外食組合');
    try {
      const recResult = await recommendNextMeal({
        apiKey: store.getApiKey(),
        modelId: store.getModelId(),
        budget,
        dietaryPreferences: profile.dietaryPreferences,
        todayEntries: entries,
        onStatusUpdate: (sub) => showLoading('AI 規劃下一餐中...', sub)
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
}

function openPhotoSourceChooser(kind) {
  const isLabel = kind === 'label';
  openModal({
    title: isLabel ? '🏷️ 拍成分表／營養標示' : '📸 拍餐點／相簿辨識',
    bodyHtml: `
      <div class="field-hint">
        選圖後將自動於本機等比例縮放至長邊上限 1024px、JPEG 品質 0.82 壓縮上傳，確保 iPhone 高畫素相片秒速辨識不超時。
      </div>
      <div style="display:flex;flex-direction:column;gap:10px;">
        <button type="button" class="btn btn-primary btn-block" id="btn-src-camera">📷 直接開啟相機拍照</button>
        <button type="button" class="btn btn-tonal btn-block" id="btn-src-gallery">🖼️ 從相簿選擇照片</button>
      </div>
    `,
    onMount: ({ sheet, close }) => {
      sheet.querySelector('#btn-src-camera')?.addEventListener('click', () => {
        close();
        const input = document.getElementById(isLabel ? 'input-label-camera' : 'input-meal-camera');
        if (input) {
          input.value = '';
          input.click();
        }
      });
      sheet.querySelector('#btn-src-gallery')?.addEventListener('click', () => {
        close();
        const input = document.getElementById(isLabel ? 'input-label-gallery' : 'input-meal-gallery');
        if (input) {
          input.value = '';
          input.click();
        }
      });
    }
  });
}

function renderWaterCard(waterMl, goalMl, logCount) {
  const slot = document.getElementById('water-card-slot');
  if (!slot) return;

  const pct = Math.min(100, Math.round((waterMl / Math.max(1, goalMl)) * 100));
  const remain = Math.max(0, goalMl - waterMl);

  slot.innerHTML = `
    <div class="card">
      <div class="card-header">
        <h2 class="card-title" style="color:var(--water)">💧 喝水紀錄</h2>
        <span class="card-subtitle">${waterMl} / ${goalMl} ml (${pct}%)</span>
      </div>
      <div class="progress-track">
        <div class="progress-fill water" style="width:${pct}%"></div>
      </div>
      <div class="field-hint" style="margin-top:6px;">
        ${remain === 0 ? '🎉 今日喝水目標已達成！' : `距離今日目標還差 ${remain} ml`}
      </div>
      <div class="water-chips">
        <button type="button" class="water-chip" data-ml="150">+150ml</button>
        <button type="button" class="water-chip" data-ml="250">+250ml</button>
        <button type="button" class="water-chip" data-ml="500">+500ml</button>
        <button type="button" class="btn btn-secondary btn-xs" id="btn-water-custom">自訂</button>
        <button type="button" class="btn btn-secondary btn-xs" id="btn-water-undo" ${logCount === 0 ? 'disabled style="opacity:0.45;"' : ''}>復原</button>
      </div>
    </div>
  `;

  slot.querySelectorAll('.water-chip').forEach((btn) => {
    btn.addEventListener('click', () => {
      const ml = Number(btn.getAttribute('data-ml'));
      store.addWaterLog(state.selectedDateIso, ml);
      showToast(`💧 已記錄喝水 +${ml} ml`);
      renderAll();
    });
  });

  slot.querySelector('#btn-water-custom')?.addEventListener('click', () => {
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

  slot.querySelector('#btn-water-undo')?.addEventListener('click', () => {
    const undone = store.undoLastWaterLog(state.selectedDateIso);
    if (undone) {
      showToast(`已復原最近一筆喝水（-${undone.amountMl} ml）`);
      renderAll();
    }
  });
}

function renderWorkoutCard(budget, profile, workouts, snapshot = null) {
  const slot = document.getElementById('workout-card-slot');
  if (!slot) return;

  const pct = Math.min(100, Math.round((budget.activeCalories / Math.max(1, budget.workoutGoalKcal)) * 100));
  const metOptions = calculateMetCatchUpOptions(budget.exerciseGapKcal, profile.weightKg);

  const hasSyncedStats = Boolean(
    budget.syncedSteps > 0 || budget.syncedActiveKcal || budget.syncedTotalKcal
  );
  const syncedBadges = [];
  if (budget.syncedSteps > 0) {
    syncedBadges.push(`👣 ${budget.syncedSteps.toLocaleString()} 步`);
  }
  if (budget.syncedActiveKcal) {
    syncedBadges.push(`🔥 活動 ${budget.syncedActiveKcal} kcal`);
  } else if (budget.syncedActivitySource === 'STEPS' && budget.syncedActivityBurn > 0) {
    syncedBadges.push(`🔥 步數換算 ${budget.syncedActivityBurn} kcal`);
  }
  if (budget.syncedTotalKcal) {
    syncedBadges.push(
      `⚡ 總消耗 ${budget.syncedTotalKcal} kcal${budget.isUsingTotalKcalOverride ? '（覆蓋 TDEE）' : ''}`
    );
  }

  slot.innerHTML = `
    <div class="card">
      <div class="card-header">
        <h2 class="card-title">🔥 運動代謝與補量</h2>
        <button type="button" class="btn btn-tonal btn-xs" id="btn-add-workout">+ 記運動</button>
      </div>

      <div style="display:flex;justify-content:space-between;font-size:12.5px;margin-bottom:6px;">
        <span>已消耗 <strong>${budget.activeCalories}</strong> / 目標 ${budget.workoutGoalKcal} kcal</span>
        <span style="color:${budget.exerciseGapKcal > 0 ? 'var(--warning)' : 'var(--primary-bright)'};font-weight:700;">
          ${budget.exerciseGapKcal > 0 ? `缺口 ${budget.exerciseGapKcal} kcal` : '✅ 今日達標'}
        </span>
      </div>
      <div class="progress-track">
        <div class="progress-fill" style="width:${pct}%"></div>
      </div>

      <!-- Dual-Track iOS Step & Workout Sync -->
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

      ${
        metOptions.length > 0
          ? `
            <div class="field-hint" style="margin-top:10px;">MET 即時補量換算（依體重 ${formatOneDecimal(profile.weightKg)}kg，點擊直接帶入記錄）：</div>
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
              <div class="field-hint" style="margin-bottom:8px;">今日運動紀錄（左滑兩次刪除）</div>
              <div id="workout-rows"></div>
            </div>
          `
          : ''
      }
    </div>
  `;

  slot.querySelector('#btn-add-workout')?.addEventListener('click', () => {
    openWorkoutLogModal({ targetDateIso: state.selectedDateIso, onSaved: renderAll });
  });

  // Track A: AI Vision Screenshot Sync
  slot.querySelector('#btn-sync-screenshot')?.addEventListener('click', () => {
    const input = document.getElementById('input-fitness-screenshot');
    if (input) {
      input.value = '';
      input.click();
    }
  });

  // Track B: iOS Shortcut Clipboard Sync (MUST invoke navigator.clipboard.readText() synchronously first!)
  slot.querySelector('#btn-sync-shortcut')?.addEventListener('click', () => {
    if (navigator.clipboard && typeof navigator.clipboard.readText === 'function') {
      navigator.clipboard
        .readText()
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
            clipboardBlocked: false,
            targetDateIso: state.selectedDateIso,
            onSaved: renderAll
          });
        })
        .catch(() => {
          openShortcutPasteModal({
            initialText: '',
            clipboardBlocked: true,
            targetDateIso: state.selectedDateIso,
            onSaved: renderAll
          });
        });
    } else {
      openShortcutPasteModal({
        initialText: '',
        clipboardBlocked: true,
        targetDateIso: state.selectedDateIso,
        onSaved: renderAll
      });
    }
  });

  slot.querySelector('#btn-sync-edit')?.addEventListener('click', () => {
    openSyncConfirmModal({
      syncData: {
        sourceApp: '已同步數據',
        summary: '可微調當日的步數、活動消耗與手錶總消耗覆蓋模式。',
        steps: snapshot?.steps ?? null,
        activeKcal: snapshot?.syncedActiveKcal ?? null,
        totalKcal: snapshot?.totalKcal ?? null,
        useTotalKcalOverride: Boolean(snapshot?.useTotalKcalOverride),
        weightKg: snapshot?.syncedWeightKg ?? null,
        workouts: [],
        syncSource: 'EDIT'
      },
      targetDateIso: state.selectedDateIso,
      onSaved: renderAll
    });
  });

  slot.querySelector('#btn-sync-clear')?.addEventListener('click', () => {
    store.clearDailyActivity(state.selectedDateIso);
    showToast('已清除當日同步的步數與活動消耗');
    renderAll();
  });

  slot.querySelectorAll('.met-chip').forEach((btn) => {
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

  slot.querySelector('#btn-ai-home-workout')?.addEventListener('click', async () => {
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

  const rowsWrap = slot.querySelector('#workout-rows');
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
          ${
            isArmed
              ? `<div class="armed-banner"><span>再左滑一次確認刪除・點擊取消</span></div>`
              : ''
          }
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
          renderAll();
        }
      });

      attachTwoStepSwipeDelete(rowEl, {
        isArmed,
        onArm: () => {
          state.armedSwipeKey = swipeKey;
          renderAll();
        },
        onConfirm: confirmDelete,
        onCancel: () => {
          state.armedSwipeKey = null;
          renderAll();
        },
        onNormalClick: null
      });

      rowsWrap.appendChild(rowEl);
    });
  }
}

function renderFoodList(entries, dateIso) {
  const slot = document.getElementById('food-list-slot');
  if (!slot) return;

  const totalKcal = entries.reduce((s, e) => s + (Number(e.calories) || 0), 0);

  slot.innerHTML = `
    <div class="card">
      <div class="card-header">
        <div>
          <h2 class="card-title">🍽️ 當日飲食紀錄（${entries.length} 筆）</h2>
          <div class="card-subtitle">點擊項目編輯／改日期・左滑兩次刪除</div>
        </div>
        <span class="badge badge-ai">${totalKcal} kcal</span>
      </div>
      <div id="food-groups-wrap"></div>
    </div>
  `;

  const wrap = slot.querySelector('#food-groups-wrap');
  if (entries.length === 0) {
    wrap.innerHTML = `
      <div class="empty-state">
        這一天還沒有飲食紀錄。<br>
        可使用左側「拍餐點」、「拍成分表」、「一句話記飲食」或「手動新增」快速記錄！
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
          ${
            entry.note
              ? `<div class="field-hint" style="margin-top:4px;">${escapeHtml(entry.note)}</div>`
              : ''
          }
          ${
            isArmed
              ? `<div class="armed-banner"><span>再左滑一次確認刪除・點擊取消</span></div>`
              : ''
          }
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
          renderAll();
        }
      });

      attachTwoStepSwipeDelete(rowEl, {
        isArmed,
        onArm: () => {
          state.armedSwipeKey = swipeKey;
          renderAll();
        },
        onConfirm: confirmDelete,
        onCancel: () => {
          state.armedSwipeKey = null;
          renderAll();
        },
        onNormalClick: openEdit
      });

      groupEl.appendChild(rowEl);
    });

    wrap.appendChild(groupEl);
  });
}

// ============================================================================
// Image Input Pipeline (Meal Photo & Nutrition Label)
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
// Header Navigation, Offline Badge & Service Worker Registration
// ============================================================================

function wireHeaderButtons() {
  document.getElementById('btn-open-quickfoods')?.addEventListener('click', () => {
    openQuickFoodsModal({ targetDateIso: state.selectedDateIso, onAdded: renderAll });
  });
  document.getElementById('btn-open-calibrations')?.addEventListener('click', () => {
    openCalibrationsModal();
  });
  document.getElementById('btn-open-report')?.addEventListener('click', () => {
    openReportModal({
      onJumpToDate: (dateIso) => {
        state.selectedDateIso = dateIso;
        state.armedSwipeKey = null;
        renderAll();
      },
      onDataChanged: renderAll
    });
  });
  document.getElementById('btn-open-settings')?.addEventListener('click', () => {
    openSettingsModal({ onSaved: renderAll });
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
// Boot
// ============================================================================

function boot() {
  const versionBadge = document.getElementById('app-version-badge');
  if (versionBadge) versionBadge.textContent = APP_VERSION;
  wireHeaderButtons();
  wireFileInputs();
  wireOfflineIndicator();
  registerServiceWorker();
  renderAll();
}

boot();
