// ============================================================================
// VITA log — iOS Step & Workout Dual-Track Sync (AI Screenshot & iOS Shortcut)
// ============================================================================

import {
  DEFAULT_IOS_SHORTCUT_URL,
  calculateCalorieBudget,
  calculateStepsKcal,
  formatOneDecimal,
  getTodayIso,
  replaceDateKeepingTime
} from './models.js';
import { store } from './storage.js';
import { escapeHtml, openModal, showToast } from './ui-helpers.js';

export const PENDING_SHORTCUT_SYNC_KEY = 'vita_pending_shortcut_sync';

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

export function renderShortcutGuideAccordion(defaultOpen = false) {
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

          <div id="sync-total-note-wrap" class="hidden" style="padding-top:4px;">
            <div class="field-hint">
              ℹ️ 手錶總消耗（totalKcal）將保存供「報表與趨勢」歷史已結束日期對照；當日預算一律以 <code>(BMR × 靜態係數) + 今日活動消耗</code> 計算，避免白天未滿 24 小時拉低預算。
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
          weightKg,
          shouldUpdateWeight,
          draftWorkouts
        };
      };

      const updateLivePreview = () => {
        const d = readDraftValues();

        const totalNoteWrap = sheet.querySelector('#sync-total-note-wrap');
        if (totalNoteWrap) {
          totalNoteWrap.classList.toggle('hidden', d.totalKcal === null);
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
            useTotalKcalOverride: false
          }
        );

        const rulesNotes = [];
        if (d.activeKcal && d.steps) {
          rulesNotes.push(
            `✅ 防重複規則：同時有活動消耗 (${d.activeKcal} kcal) 與步數 (${d.steps.toLocaleString()} 步)，TDEE 僅採活動消耗，不重複疊加步數熱量。`
          );
        } else if (d.steps && !d.activeKcal) {
          const effWeight = Number(previewProfile.weightKg) || 70;
          const stepsKcal = calculateStepsKcal(d.steps, effWeight);
          rulesNotes.push(
            `👣 步數依體重換算活動消耗：${d.steps.toLocaleString()} × ${formatOneDecimal(effWeight)}kg × 0.0005 = ${stepsKcal} kcal。`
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
          useTotalKcalOverride: false,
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
// iOS Shortcut One-Tap Install, Launcher, Clipboard Read & Fallback Paste Modal
// ============================================================================

export function openShortcutPasteModal({
  initialText = '',
  clipboardBlocked = false,
  focusManualPaste = false,
  targetDateIso,
  onSaved
}) {
  const profile = store.getProfile();
  const savedShortcutName = (profile.iosShortcutName || 'VITA同步').trim() || 'VITA同步';
  const shortcutUrl = DEFAULT_IOS_SHORTCUT_URL;
  const isShortcutFile = shortcutUrl.toLowerCase().endsWith('.shortcut');
  const isExternalHttp = /^https?:\/\//i.test(shortcutUrl);
  const encodedShortcutHref = isShortcutFile ? encodeURI(shortcutUrl) : shortcutUrl;
  const installLinkAttrs = [
    `href="${escapeHtml(encodedShortcutHref)}"`,
    isShortcutFile ? 'download="VITA同步.shortcut"' : '',
    isExternalHttp ? 'target="_blank" rel="noopener"' : ''
  ]
    .filter(Boolean)
    .join(' ');

  openModal({
    title: '📋 從 iOS 捷徑同步數據',
    bodyHtml: `
      <div style="display:flex;flex-direction:column;gap:12px;">
        <!-- Top: One-Tap Install VITA Shortcut -->
        <div class="form-section">
          <div class="form-section-title">
            <span>初次使用：安裝官方簽章捷徑</span>
            <span class="badge badge-ai">Apple 健康 / Garmin</span>
          </div>
          <a ${installLinkAttrs} class="btn btn-tonal btn-block" id="btn-install-ios-shortcut">
            📲 一鍵安裝 VITA 捷徑
          </a>
          <div class="field-hint">
            僅需安裝一次。點擊後請在 iOS 選單選「<strong>捷徑</strong>」或「<strong>儲存到檔案</strong>」（若開啟亂碼頁，請改為<strong>長按上方按鈕 → 下載連結檔案</strong>），再於「檔案」App 點一下 <strong>VITA同步.shortcut</strong> →「<strong>加入捷徑</strong>」。
          </div>
        </div>

        <!-- Primary Action: Launch Shortcut -->
        <div class="form-section">
          <div class="form-section-title">
            <span>日常同步：一鍵喚醒執行</span>
          </div>
          <button type="button" class="btn btn-primary btn-block" id="btn-launch-ios-shortcut">
            ⚡ 啟動 iOS 捷徑抓今日數據
          </button>
          <div class="shortcut-name-inline">
            <label for="shortcut-name-input" class="field-hint" style="margin:0;white-space:nowrap;">捷徑名稱（可修改）：</label>
            <input type="text" id="shortcut-name-input" value="${escapeHtml(savedShortcutName)}" placeholder="VITA同步">
          </div>
          <div class="field-hint">
            執行完成返回 VITA log 後，畫面底部會自動彈出翡翠綠「一鍵匯入今日數據」浮動條。
          </div>
        </div>

        <!-- Clipboard / Manual Paste Fallback -->
        <div class="form-section">
          <div class="form-section-title">
            <span>剪貼簿匯入／手動貼上</span>
            <button type="button" class="btn btn-tonal btn-xs" id="btn-sp-read-clipboard">📋 讀取剪貼簿</button>
          </div>
          ${
            clipboardBlocked
              ? `<div class="alert-box warn">iOS Safari 未自動授權剪貼簿（或剪貼簿目前無可解析數據）。請長按下方輸入框點選「貼上」，再按「✨ 套用並確認」。</div>`
              : ''
          }
          <div class="field">
            <label for="shortcut-paste-input">貼上捷徑輸出文字（支援 JSON 或中文鍵值行）</label>
            <textarea id="shortcut-paste-input" rows="4" placeholder='範例 1：{"steps":8500,"activeKcal":320}&#10;範例 2：&#10;步數: 8500&#10;活動熱量: 320'>${escapeHtml(initialText)}</textarea>
          </div>
          <div id="shortcut-parse-status" class="field-hint"></div>
        </div>

        ${renderShortcutGuideAccordion(false)}
      </div>
    `,
    footerHtml: `
      <button type="button" class="btn btn-secondary" id="btn-sp-cancel">取消</button>
      <button type="button" class="btn btn-primary" id="btn-sp-apply">✨ 套用並確認</button>
    `,
    onMount: ({ sheet, close }) => {
      const nameInput = sheet.querySelector('#shortcut-name-input');
      const textarea = sheet.querySelector('#shortcut-paste-input');
      const statusEl = sheet.querySelector('#shortcut-parse-status');

      const persistShortcutName = () => {
        const clean = nameInput?.value.trim() || 'VITA同步';
        if (clean !== store.getProfile().iosShortcutName) {
          store.saveProfile({ iosShortcutName: clean });
        }
        return clean;
      };

      nameInput?.addEventListener('change', persistShortcutName);

      // For local .shortcut file: prefetch immediately when modal opens so clicking
      // can synchronously invoke navigator.share() or Blob download inside the iOS user gesture
      // without waiting on network fetch (prevents iOS Safari hanging / blocking async share).
      const installBtn = sheet.querySelector('#btn-install-ios-shortcut');
      let prefetchedBlob = null;
      let prefetchedFile = null;
      let prefetchedBlobUrl = null;

      if (installBtn && isShortcutFile) {
        fetch(encodedShortcutHref, { cache: 'no-store' })
          .then((resp) => (resp.ok ? resp.blob() : null))
          .then((blob) => {
            if (!blob) return;
            prefetchedBlob = blob;
            prefetchedFile = new File([blob], 'VITA同步.shortcut', {
              type: 'application/octet-stream'
            });
            prefetchedBlobUrl = URL.createObjectURL(blob);
          })
          .catch(() => {
            // Keep default <a download> fallback
          });

        installBtn.addEventListener('click', (e) => {
          if (!prefetchedBlob) {
            // Still fetching or failed: let native <a download> handle it immediately
            return;
          }
          e.preventDefault();

          // Synchronously call navigator.share FIRST (no await beforehand!)
          if (prefetchedFile && navigator.canShare && navigator.canShare({ files: [prefetchedFile] })) {
            navigator
              .share({
                files: [prefetchedFile],
                title: 'VITA同步.shortcut'
              })
              .catch((err) => {
                if (err && err.name === 'AbortError') return;
                // Fallback to instant Blob download
                if (prefetchedBlobUrl) {
                  const a = document.createElement('a');
                  a.href = prefetchedBlobUrl;
                  a.download = 'VITA同步.shortcut';
                  document.body.appendChild(a);
                  a.click();
                  setTimeout(() => a.remove(), 500);
                }
              });
            return;
          }

          if (prefetchedBlobUrl) {
            const a = document.createElement('a');
            a.href = prefetchedBlobUrl;
            a.download = 'VITA同步.shortcut';
            document.body.appendChild(a);
            a.click();
            setTimeout(() => a.remove(), 500);
            showToast('已下載 VITA同步.shortcut，請至「檔案」App 點擊加入捷徑');
          }
        });
      }

      // Launch iOS Shortcut via shortcuts://run-shortcut?name=...
      sheet.querySelector('#btn-launch-ios-shortcut')?.addEventListener('click', () => {
        const targetName = persistShortcutName();
        try {
          sessionStorage.setItem(PENDING_SHORTCUT_SYNC_KEY, Date.now().toString());
        } catch {
          // Ignore sessionStorage restrictions
        }
        close();
        window.location.href = `shortcuts://run-shortcut?name=${encodeURIComponent(targetName)}`;
      });

      const openParsedConfirm = (parsed, summaryLabel) => {
        close();
        openSyncConfirmModal({
          syncData: {
            sourceApp: 'iOS 捷徑',
            summary: summaryLabel,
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
      };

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

      // Synchronous clipboard read on user gesture (NO await before navigator.clipboard.readText)
      sheet.querySelector('#btn-sp-read-clipboard')?.addEventListener('click', () => {
        const readPromise =
          navigator.clipboard && typeof navigator.clipboard.readText === 'function'
            ? navigator.clipboard.readText()
            : Promise.reject(new Error('Clipboard unavailable'));

        readPromise
          .then((clipText) => {
            const text = String(clipText || '').trim();
            if (!text) {
              textarea?.focus();
              showToast('剪貼簿目前為空，請先啟動捷徑或手動貼上');
              return;
            }
            const parsed = parseShortcutSyncText(text);
            if (parsed.hasAnyData) {
              openParsedConfirm(
                parsed,
                `已自動讀取剪貼簿（${parsed.formatDetected === 'JSON' ? 'JSON 格式' : '中文關鍵字格式'}）`
              );
            } else {
              textarea.value = text;
              updateParseHint();
              textarea?.focus();
              showToast('未偵測到有效數值，請確認貼上內容');
            }
          })
          .catch(() => {
            textarea?.focus();
            showToast('剪貼簿權限未允許，請長按下方輸入框手動貼上');
          });
      });

      textarea?.addEventListener('input', updateParseHint);
      sheet.querySelector('#btn-sp-cancel')?.addEventListener('click', close);

      sheet.querySelector('#btn-sp-apply')?.addEventListener('click', () => {
        const parsed = parseShortcutSyncText(textarea.value);
        if (!parsed.hasAnyData) {
          showToast('無法解析貼上內容，請確認包含步數、活動熱量或 JSON 欄位');
          return;
        }
        openParsedConfirm(
          parsed,
          `已從剪貼簿文字解析（${parsed.formatDetected === 'JSON' ? 'JSON 格式' : '中文關鍵字格式'}）`
        );
      });

      updateParseHint();

      if ((focusManualPaste || clipboardBlocked) && textarea) {
        setTimeout(() => {
          textarea.scrollIntoView({ behavior: 'smooth', block: 'center' });
          textarea.focus();
        }, 80);
      }
    }
  });
}
