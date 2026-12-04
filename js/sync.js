// ============================================================================
// VITA log — iOS Step & Workout Dual-Track Sync (AI Screenshot & iOS Shortcut)
// ============================================================================

import {
  calculateBmrDetails,
  calculateCalorieBudget,
  formatOneDecimal,
  getTodayIso,
  replaceDateKeepingTime
} from './models.js';
import { store } from './storage.js';
import { escapeHtml, openModal, showToast } from './ui-helpers.js';

function extractNumericValue(val) {
  if (val === null || val === undefined || val === '') return null;
  if (typeof val === 'number') {
    return Number.isFinite(val) ? val : null;
  }
  const cleaned = String(val).replace(/,/g, '').trim();
  const match = cleaned.match(/-?\d+(?:\.\d+)?/);
  if (!match) return null;
  const num = Number(match[0]);
  return Number.isFinite(num) ? num : null;
}

function normalizePositiveInt(val) {
  const n = extractNumericValue(val);
  if (n === null || n <= 0) return null;
  return Math.round(n);
}

function normalizeWeightKg(val) {
  const n = extractNumericValue(val);
  if (n === null || n <= 20 || n >= 300) return null;
  return Math.round(n * 10) / 10;
}

/**
 * Loosely parses clipboard / pasted text from iOS Shortcuts:
 * Supports both JSON (e.g. {"steps":8500,"activeKcal":320,"totalKcal":2150,"weight":72.5})
 * and simple Chinese / English key-value lines (e.g. "步數: 8500", "活動熱量: 320", "體重: 72.5").
 */
export function parseShortcutSyncText(rawText) {
  const text = String(rawText || '').trim();
  const result = {
    steps: null,
    activeKcal: null,
    totalKcal: null,
    weightKg: null,
    workouts: [],
    hasAnyData: false,
    formatDetected: 'NONE'
  };
  if (!text) return result;

  // 1. Attempt JSON extraction (tolerates smart quotes and wrapper text)
  const normalizedQuotes = text.replace(/[“”]/g, '"').replace(/[‘’]/g, "'");
  const firstBrace = normalizedQuotes.indexOf('{');
  const lastBrace = normalizedQuotes.lastIndexOf('}');
  if (firstBrace >= 0 && lastBrace > firstBrace) {
    const candidate = normalizedQuotes
      .slice(firstBrace, lastBrace + 1)
      .replace(/,\s*}/g, '}')
      .replace(/,\s*]/g, ']');
    try {
      const obj = JSON.parse(candidate);
      if (obj && typeof obj === 'object' && !Array.isArray(obj)) {
        const map = {};
        Object.keys(obj).forEach((k) => {
          map[String(k).trim().toLowerCase()] = obj[k];
        });

        const pick = (keys) => {
          for (const k of keys) {
            if (map[k] !== undefined && map[k] !== null && map[k] !== '') {
              return map[k];
            }
          }
          return null;
        };

        result.steps = normalizePositiveInt(pick(['steps', 'step', 'stepcount', '步數', '今日步數']));
        result.activeKcal = normalizePositiveInt(
          pick(['activekcal', 'activecalories', 'activeenergy', 'active', 'move', '活動熱量', '動態能量', '活動消耗'])
        );
        result.totalKcal = normalizePositiveInt(
          pick(['totalkcal', 'totalcalories', 'totalenergy', 'total', '總消耗', '總熱量', '總消耗熱量'])
        );
        result.weightKg = normalizeWeightKg(pick(['weightkg', 'weight', 'bodymass', '體重', '目前體重']));

        if (Array.isArray(obj.workouts)) {
          result.workouts = obj.workouts
            .map((w) => ({
              selected: true,
              name: String(w?.name || '同步運動').trim(),
              workoutType: String(w?.workoutType || '同步運動').trim(),
              durationMin: Math.max(1, normalizePositiveInt(w?.durationMin ?? w?.minutes) || 20),
              caloriesKcal: normalizePositiveInt(w?.caloriesKcal ?? w?.kcal ?? w?.calories) || 0,
              includedInActiveKcal: w?.includedInActiveKcal !== false
            }))
            .filter((w) => w.name && w.caloriesKcal > 0);
        }

        result.hasAnyData = Boolean(
          result.steps || result.activeKcal || result.totalKcal || result.weightKg || result.workouts.length > 0
        );
        if (result.hasAnyData) {
          result.formatDetected = 'JSON';
          return result;
        }
      }
    } catch {
      // Fall through to loose line parser
    }
  }

  // 2. Loose Chinese / English key-value parser (supports newlines, commas, semicolons)
  const segments = text
    .split(/[\r\n;；]+/)
    .flatMap((line) => {
      // Split comma-separated pairs only when commas are NOT inside numbers like 8,500
      return line.split(/(?<=\D),\s*|、/);
    })
    .map((s) => s.trim())
    .filter(Boolean);

  for (const seg of segments) {
    // Steps
    if (result.steps === null) {
      const m = seg.match(/(?:今日步數|總步數|步數|steps?|step\s*count)\s*[:：=]?\s*([\d,]+(?:\.\d+)?)/i);
      if (m) result.steps = normalizePositiveInt(m[1]);
    }
    // Active kcal
    if (result.activeKcal === null) {
      const m = seg.match(
        /(?:活動熱量|活動消耗|動態能量|動態熱量|運動熱量|active\s*(?:kcal|cal(?:ories)?|energy)?)\s*[:：=]?\s*([\d,]+(?:\.\d+)?)/i
      );
      if (m) result.activeKcal = normalizePositiveInt(m[1]);
    }
    // Total kcal
    if (result.totalKcal === null) {
      const m = seg.match(
        /(?:總消耗熱量|總消耗|總熱量|總能量|total\s*(?:kcal|cal(?:ories)?|energy)?)\s*[:：=]?\s*([\d,]+(?:\.\d+)?)/i
      );
      if (m) result.totalKcal = normalizePositiveInt(m[1]);
    }
    // Weight
    if (result.weightKg === null) {
      const m = seg.match(/(?:目前體重|體重|weight(?:\s*kg)?|body\s*mass)\s*[:：=]?\s*([\d,]+(?:\.\d+)?)/i);
      if (m) result.weightKg = normalizeWeightKg(m[1]);
    }
  }

  result.hasAnyData = Boolean(
    result.steps || result.activeKcal || result.totalKcal || result.weightKg
  );
  if (result.hasAnyData) {
    result.formatDetected = 'TEXT_LINES';
  }
  return result;
}

function renderShortcutGuideAccordion(defaultOpen = false) {
  return `
    <details class="guide-accordion" ${defaultOpen ? 'open' : ''}>
      <summary class="guide-summary">📱 iPhone 捷徑 1 分鐘設定步驟（點此展開）</summary>
      <div class="guide-content">
        <ol class="guide-steps">
          <li>開啟 iPhone 內建「<strong>捷徑 (Shortcuts)</strong>」App，點右上角 <strong>+</strong> 新增捷徑（命名如「同步 VITA log」）。</li>
          <li>
            加入動作「<strong>尋找健康樣本</strong>」：
            <br>• 類型選「<strong>步數</strong>」、篩選條件設「開始日期」為「<strong>今天</strong>」。
            <br>• <strong style="color:var(--warning);">關鍵步驟</strong>：在下方<strong>一定要接上「計算統計資料 → 總和」</strong>（或在「尋找健康樣本」裡把「分組」設為「<strong>天</strong>」），避免輸出幾百筆逐分鐘原始明細！
          </li>
          <li>
            再加入一組「<strong>尋找健康樣本</strong>」：
            <br>• 類型選「<strong>動態能量</strong>」、篩選「開始日期」為「<strong>今天</strong>」。
            <br>• 同樣務必接上「<strong>計算統計資料 → 總和</strong>」（或分組依「<strong>天</strong>」）。
          </li>
          <li>
            （選用）若想同步體重：加入「<strong>尋找健康樣本</strong>」→ 類型選「<strong>體重</strong>」、排序依「開始日期：最新優先」、開啟限制並設為 <strong>1 筆</strong>。
          </li>
          <li>
            加入動作「<strong>文字</strong>」，貼上以下模板並將括號處換成上方的統計總和變數：
            <pre class="guide-code">步數: [步數總和]
活動熱量: [動態能量總和]
體重: [體重]</pre>
            <div class="field-hint">也支援 JSON 格式：<code>{"steps":8500,"activeKcal":320,"totalKcal":2150,"weight":72.5}</code></div>
          </li>
          <li>加入動作「<strong>拷貝至剪貼簿</strong>」，選擇上一步的「文字」。</li>
          <li>之後每天只要點一下該捷徑，再回到 VITA log 點「<strong>📋 從 iOS 捷徑同步</strong>」就能秒速匯入！</li>
        </ol>
      </div>
    </details>
  `;
}

// ============================================================================
// Sync Data Confirmation Modal (Shared by Screenshot AI & iOS Shortcut & Edit)
// ============================================================================

export function openSyncConfirmModal({ syncData, targetDateIso, onSaved }) {
  const dateIso = targetDateIso || getTodayIso();
  const profile = store.getProfile();
  const bmrDetails = calculateBmrDetails(profile);
  const existingEntries = store.getFoodEntriesByDate(dateIso);
  const existingWorkouts = store.getWorkoutLogsByDate(dateIso);
  const existingSnap = store.getDailySnapshot(dateIso);

  const workouts = Array.isArray(syncData.workouts)
    ? syncData.workouts.map((w) => ({
        selected: w.selected !== false,
        name: String(w.name || '同步運動').trim(),
        workoutType: String(w.workoutType || '同步運動').trim(),
        durationMin: Math.max(1, Math.round(Number(w.durationMin) || 20)),
        caloriesKcal: Math.max(1, Math.round(Number(w.caloriesKcal) || 100)),
        includedInActiveKcal: w.includedInActiveKcal !== false
      }))
    : [];

  const titleText =
    syncData.syncSource === 'SCREENSHOT_AI'
      ? `📷 同步數據確認（${syncData.sourceApp || '截圖辨識'}）`
      : syncData.syncSource === 'EDIT'
        ? '⚙️ 微調當日同步數據'
        : '📋 iOS 捷徑同步數據確認';

  const modelNoticeHtml = syncData.modelDisplayLabel
    ? `<span class="badge ${syncData.wasAutoSwitched ? 'badge-warn' : 'badge-ai'}">${escapeHtml(syncData.modelDisplayLabel)}</span>`
    : '';

  openModal({
    title: titleText,
    closeOnBackdrop: false,
    bodyHtml: `
      <div style="display:flex;flex-direction:column;gap:12px;">
        ${
          syncData.imageDataUrl
            ? `<img src="${syncData.imageDataUrl}" alt="運動截圖預覽" style="width:100%;max-height:170px;object-fit:contain;background:#060a08;border-radius:12px;border:1px solid var(--border);">`
            : ''
        }

        <div class="alert-box">
          <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:6px;margin-bottom:4px;">
            <strong>寫入日期：${escapeHtml(dateIso)}</strong>
            ${modelNoticeHtml}
          </div>
          <div style="font-size:12.5px;color:var(--text-secondary);">
            ${escapeHtml(syncData.summary || '請確認或微調以下步數、活動消耗與運動明細後寫入。')}
          </div>
        </div>

        <div class="form-section">
          <div class="form-section-title"><span>活動與消耗數值（可手動微調）</span></div>
          <div class="form-row">
            <div class="field">
              <label for="sync-steps">今日步數 (steps)</label>
              <input type="number" id="sync-steps" inputmode="numeric" min="0" placeholder="未偵測" value="${syncData.steps ?? ''}">
            </div>
            <div class="field">
              <label for="sync-active">活動消耗 activeKcal (kcal)</label>
              <input type="number" id="sync-active" inputmode="numeric" min="0" placeholder="未偵測" value="${syncData.activeKcal ?? ''}">
            </div>
          </div>
          <div class="form-row">
            <div class="field">
              <label for="sync-total">手錶總消耗 totalKcal（選填）</label>
              <input type="number" id="sync-total" inputmode="numeric" min="0" placeholder="未偵測" value="${syncData.totalKcal ?? ''}">
            </div>
            <div class="field">
              <label for="sync-weight">辨識體重 kg（選填）</label>
              <input type="number" id="sync-weight" inputmode="decimal" step="0.1" min="20" max="300" placeholder="未偵測" value="${syncData.weightKg ?? ''}">
            </div>
          </div>

          <div id="sync-total-override-wrap" class="hidden" style="padding-top:4px;">
            <label class="checkbox-row">
              <input type="checkbox" id="sync-use-total" ${syncData.useTotalKcalOverride ? 'checked' : ''}>
              <span>改以手錶總消耗（totalKcal）覆蓋計算今日 TDEE</span>
            </label>
            <div class="field-hint" style="margin-top:4px;padding-left:29px;">
              預設不勾選（採 <code>BMR × 係數 + activeKcal</code>，避免白天未滿 24 小時拉低預算）；若接近一天結束且手錶總消耗完整再勾選。
            </div>
          </div>

          <div id="sync-weight-update-wrap" class="hidden" style="padding-top:4px;">
            <label class="checkbox-row">
              <input type="checkbox" id="sync-update-weight">
              <span id="sync-weight-update-label">順便更新個人設定體重</span>
            </label>
          </div>
        </div>

        <div id="sync-preview-box" class="alert-box"></div>

        ${
          workouts.length > 0
            ? `
              <div class="form-section">
                <div class="form-section-title">
                  <span>偵測到的運動明細（${workouts.length} 筆）</span>
                  <span class="badge badge-ai">預設不重複加總</span>
                </div>
                <div class="field-hint">
                  截圖同步的運動預設標記「已計入 activeKcal」，僅供明細呈現與觸發運動日高蛋白切換，不會重複疊加到今日 TDEE。
                </div>
                <div id="sync-workouts-list" style="display:flex;flex-direction:column;gap:8px;">
                  ${workouts
                    .map(
                      (w, idx) => `
                        <div class="preview-item-card sync-wk-card" data-wk-idx="${idx}">
                          <div style="display:flex;align-items:center;gap:8px;">
                            <input type="checkbox" class="swk-sel" ${w.selected ? 'checked' : ''} aria-label="匯入此運動">
                            <input type="text" class="swk-name" value="${escapeHtml(w.name)}" style="flex:1;font-weight:700;">
                          </div>
                          <div class="form-row">
                            <div class="field">
                              <label>分鐘數</label>
                              <input type="number" class="swk-min" inputmode="numeric" min="1" value="${w.durationMin}">
                            </div>
                            <div class="field">
                              <label>消耗 (kcal)</label>
                              <input type="number" class="swk-kcal" inputmode="numeric" min="1" value="${w.caloriesKcal}">
                            </div>
                          </div>
                          <label class="checkbox-row" style="font-size:12.5px;color:var(--text-secondary);">
                            <input type="checkbox" class="swk-included" ${w.includedInActiveKcal ? 'checked' : ''}>
                            <span>已計入今日 activeKcal（不重複累加至 TDEE）</span>
                          </label>
                        </div>
                      `
                    )
                    .join('')}
                </div>
              </div>
            `
            : ''
        }

        ${syncData.syncSource === 'SHORTCUT' ? renderShortcutGuideAccordion(false) : ''}
      </div>
    `,
    footerHtml: `
      <button type="button" class="btn btn-secondary" id="btn-sync-cancel">取消</button>
      <button type="button" class="btn btn-primary" id="btn-sync-confirm">✅ 確認寫入當日數據</button>
    `,
    onMount: ({ sheet, close }) => {
      const readDraftValues = () => {
        const stepsRaw = sheet.querySelector('#sync-steps').value.trim();
        const activeRaw = sheet.querySelector('#sync-active').value.trim();
        const totalRaw = sheet.querySelector('#sync-total').value.trim();
        const weightRaw = sheet.querySelector('#sync-weight').value.trim();

        const steps = stepsRaw !== '' && Number(stepsRaw) > 0 ? Math.round(Number(stepsRaw)) : null;
        const activeKcal = activeRaw !== '' && Number(activeRaw) > 0 ? Math.round(Number(activeRaw)) : null;
        const totalKcal = totalRaw !== '' && Number(totalRaw) > 0 ? Math.round(Number(totalRaw)) : null;
        const weightVal = weightRaw !== '' ? Number(weightRaw) : null;
        const weightKg =
          weightVal !== null && Number.isFinite(weightVal) && weightVal > 20 && weightVal < 300
            ? Math.round(weightVal * 10) / 10
            : null;

        const useTotalCheckbox = sheet.querySelector('#sync-use-total');
        const canOverride = totalKcal !== null && totalKcal >= bmrDetails.bmrKcal;
        const useTotalKcalOverride = canOverride && Boolean(useTotalCheckbox?.checked);
        const shouldUpdateWeight =
          weightKg !== null && Boolean(sheet.querySelector('#sync-update-weight')?.checked);

        const draftWorkouts = [];
        sheet.querySelectorAll('.sync-wk-card').forEach((card) => {
          const i = Number(card.getAttribute('data-wk-idx'));
          const base = workouts[i];
          if (!base) return;
          const selected = Boolean(card.querySelector('.swk-sel')?.checked);
          const name = card.querySelector('.swk-name')?.value.trim() || base.name;
          const durationMin = Math.max(1, Math.round(Number(card.querySelector('.swk-min')?.value) || base.durationMin));
          const caloriesKcal = Math.max(1, Math.round(Number(card.querySelector('.swk-kcal')?.value) || base.caloriesKcal));
          const includedInActiveKcal = Boolean(card.querySelector('.swk-included')?.checked);
          card.classList.toggle('unchecked', !selected);
          if (selected) {
            draftWorkouts.push({
              name,
              workoutType: base.workoutType,
              durationMin,
              caloriesKcal,
              includedInActiveKcal
            });
          }
        });

        return {
          steps,
          activeKcal,
          totalKcal,
          canOverride,
          useTotalKcalOverride,
          weightKg,
          shouldUpdateWeight,
          draftWorkouts
        };
      };

      const updateLivePreview = () => {
        const d = readDraftValues();

        // Show/hide totalKcal override checkbox (ONLY when totalKcal >= BMR)
        const totalWrap = sheet.querySelector('#sync-total-override-wrap');
        if (totalWrap) {
          totalWrap.classList.toggle('hidden', !d.canOverride);
          if (!d.canOverride) {
            const cb = sheet.querySelector('#sync-use-total');
            if (cb) cb.checked = false;
          }
        }

        // Show/hide profile weight update checkbox
        const weightWrap = sheet.querySelector('#sync-weight-update-wrap');
        const weightLabel = sheet.querySelector('#sync-weight-update-label');
        if (weightWrap) {
          weightWrap.classList.toggle('hidden', d.weightKg === null);
          if (d.weightKg !== null && weightLabel) {
            weightLabel.textContent = `順便更新個人設定體重（目前 ${formatOneDecimal(profile.weightKg)} kg → ${formatOneDecimal(d.weightKg)} kg）`;
          }
        }

        // Compute live budget preview
        const previewProfile = d.shouldUpdateWeight
          ? { ...profile, weightKg: d.weightKg }
          : profile;
        const previewWorkouts = [...existingWorkouts, ...d.draftWorkouts];
        const previewBudget = calculateCalorieBudget(
          previewProfile,
          existingEntries,
          previewWorkouts,
          existingSnap?.workoutDayOverride ?? null,
          {
            steps: d.steps,
            syncedActiveKcal: d.activeKcal,
            totalKcal: d.totalKcal,
            useTotalKcalOverride: d.useTotalKcalOverride
          }
        );

        const rulesNotes = [];
        if (d.activeKcal && d.steps) {
          rulesNotes.push(
            `✅ 防重複規則：同時有活動消耗 (${d.activeKcal} kcal) 與步數 (${d.steps.toLocaleString()} 步)，TDEE 以活動消耗為主，不重複加總步數熱量。`
          );
        } else if (d.steps && !d.activeKcal) {
          rulesNotes.push(
            `👣 步數換算活動消耗：${d.steps.toLocaleString()} × 0.04 = ${Math.round(d.steps * 0.04)} kcal。`
          );
        }
        if (d.totalKcal && !d.canOverride) {
          rulesNotes.push(
            `🛡️ 辨識到 totalKcal (${d.totalKcal}) 小於 BMR (${bmrDetails.bmrKcal})，判定為白天未滿 24 小時數據，已自動忽略覆蓋以防預算偏低。`
          );
        }

        const previewBox = sheet.querySelector('#sync-preview-box');
        if (previewBox) {
          previewBox.innerHTML = `
            <div style="display:flex;flex-direction:column;gap:5px;">
              <strong>📊 套用後即時試算：今日預算 ${previewBudget.targetCalories} kcal（TDEE ${previewBudget.tdeeCalories} kcal）</strong>
              <div style="font-size:12px;color:var(--text-secondary);">${escapeHtml(previewBudget.formulaBreakdown)}</div>
              ${rulesNotes.map((n) => `<div style="font-size:12px;color:var(--text-secondary);">${escapeHtml(n)}</div>`).join('')}
            </div>
          `;
        }
      };

      [
        '#sync-steps',
        '#sync-active',
        '#sync-total',
        '#sync-weight',
        '#sync-use-total',
        '#sync-update-weight'
      ].forEach((sel) => {
        sheet.querySelector(sel)?.addEventListener('input', updateLivePreview);
        sheet.querySelector(sel)?.addEventListener('change', updateLivePreview);
      });
      sheet.querySelectorAll('.swk-sel, .swk-kcal, .swk-included').forEach((el) => {
        el.addEventListener('input', updateLivePreview);
        el.addEventListener('change', updateLivePreview);
      });

      sheet.querySelector('#btn-sync-cancel')?.addEventListener('click', close);
      sheet.querySelector('#btn-sync-confirm')?.addEventListener('click', () => {
        const d = readDraftValues();
        if (
          !d.steps &&
          !d.activeKcal &&
          !d.totalKcal &&
          !d.weightKg &&
          d.draftWorkouts.length === 0
        ) {
          showToast('請至少填寫一項步數、活動消耗或運動數據');
          return;
        }

        if (d.shouldUpdateWeight && d.weightKg !== null) {
          store.saveProfile({ ...store.getProfile(), weightKg: d.weightKg });
        }

        store.saveDailyActivity(dateIso, {
          steps: d.steps,
          syncedActiveKcal: d.activeKcal,
          totalKcal: d.totalKcal,
          useTotalKcalOverride: d.useTotalKcalOverride,
          syncedWeightKg: d.weightKg,
          syncSource: syncData.syncSource || 'SYNC'
        });

        const baseTs = replaceDateKeepingTime(Date.now(), dateIso);
        d.draftWorkouts.forEach((w, idx) => {
          store.addWorkoutLog({
            dateKey: dateIso,
            name: w.name,
            workoutType: w.workoutType,
            durationMin: w.durationMin,
            caloriesKcal: w.caloriesKcal,
            source: syncData.syncSource === 'SCREENSHOT_AI' ? 'SYNC_SCREENSHOT' : 'SYNC_SHORTCUT',
            includedInActiveKcal: w.includedInActiveKcal,
            timestamp: baseTs + idx
          });
        });

        const msgParts = [];
        if (d.steps) msgParts.push(`${d.steps.toLocaleString()} 步`);
        if (d.activeKcal) msgParts.push(`活動 ${d.activeKcal} kcal`);
        if (d.draftWorkouts.length > 0) msgParts.push(`${d.draftWorkouts.length} 筆運動`);
        if (d.shouldUpdateWeight && d.weightKg) msgParts.push(`體重更新為 ${formatOneDecimal(d.weightKg)} kg`);

        showToast(`✅ 已同步：${msgParts.join('・') || '完成更新'}`);
        close();
        if (typeof onSaved === 'function') onSaved();
      });

      updateLivePreview();
    }
  });
}

// ============================================================================
// iOS Shortcut Clipboard Fallback Paste Modal + 1-Minute Setup Guide
// ============================================================================

export function openShortcutPasteModal({
  initialText = '',
  clipboardBlocked = false,
  targetDateIso,
  onSaved
}) {
  openModal({
    title: '📋 從 iOS 捷徑同步數據',
    bodyHtml: `
      <div style="display:flex;flex-direction:column;gap:12px;">
        <div class="alert-box ${clipboardBlocked ? 'warn' : ''}">
          ${
            clipboardBlocked
              ? 'iOS Safari 未自動授權剪貼簿（或剪貼簿目前無可解析數據）。請長按下方輸入框點選「貼上」，再按「解析並套用」。'
              : '請貼上 iPhone 捷徑拷貝的 JSON 或中文關鍵字文字，系統將自動解析步數、活動消耗、總消耗與體重。'
          }
        </div>

        <div class="field">
          <label for="shortcut-paste-input">貼上捷徑輸出文字（支援 JSON 或中文鍵值行）</label>
          <textarea id="shortcut-paste-input" rows="5" placeholder='範例 1：{"steps":8500,"activeKcal":320,"totalKcal":2150,"weight":72.5}&#10;範例 2：&#10;步數: 8500&#10;活動熱量: 320&#10;體重: 72.5'>${escapeHtml(initialText)}</textarea>
        </div>

        <div id="shortcut-parse-status" class="field-hint"></div>

        ${renderShortcutGuideAccordion(true)}
      </div>
    `,
    footerHtml: `
      <button type="button" class="btn btn-secondary" id="btn-sp-cancel">取消</button>
      <button type="button" class="btn btn-primary" id="btn-sp-apply">✨ 套用並確認</button>
    `,
    onMount: ({ sheet, close }) => {
      const textarea = sheet.querySelector('#shortcut-paste-input');
      const statusEl = sheet.querySelector('#shortcut-parse-status');

      const updateParseHint = () => {
        const parsed = parseShortcutSyncText(textarea.value);
        if (!textarea.value.trim()) {
          statusEl.textContent = '';
          return;
        }
        if (!parsed.hasAnyData) {
          statusEl.innerHTML = `<span style="color:var(--warning);">尚未辨識到有效欄位（需含 步數 / 活動熱量 / 總消耗 / 體重 或對應 JSON 鍵名）。</span>`;
          return;
        }
        const parts = [];
        if (parsed.steps) parts.push(`步數 ${parsed.steps.toLocaleString()}`);
        if (parsed.activeKcal) parts.push(`活動 ${parsed.activeKcal} kcal`);
        if (parsed.totalKcal) parts.push(`總消耗 ${parsed.totalKcal} kcal`);
        if (parsed.weightKg) parts.push(`體重 ${formatOneDecimal(parsed.weightKg)} kg`);
        statusEl.innerHTML = `<span style="color:var(--primary-bright);font-weight:600;">✅ 即時解析預覽：${escapeHtml(parts.join('・'))}</span>`;
      };

      textarea?.addEventListener('input', updateParseHint);
      sheet.querySelector('#btn-sp-cancel')?.addEventListener('click', close);

      sheet.querySelector('#btn-sp-apply')?.addEventListener('click', () => {
        const parsed = parseShortcutSyncText(textarea.value);
        if (!parsed.hasAnyData) {
          showToast('無法解析貼上內容，請確認包含步數、活動熱量或 JSON 欄位');
          return;
        }
        close();
        openSyncConfirmModal({
          syncData: {
            sourceApp: 'iOS 捷徑',
            summary: `已從剪貼簿文字解析（${parsed.formatDetected === 'JSON' ? 'JSON 格式' : '中文關鍵字格式'}）`,
            steps: parsed.steps,
            activeKcal: parsed.activeKcal,
            totalKcal: parsed.totalKcal,
            weightKg: parsed.weightKg,
            workouts: parsed.workouts,
            syncSource: 'SHORTCUT'
          },
          targetDateIso,
          onSaved
        });
      });

      updateParseHint();
    }
  });
}
