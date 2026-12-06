// ============================================================================
// VITA log — Tab 4: Trends, 14-Day Empirical TDEE Calibration, Body Comp & Backup
// ============================================================================

import {
  PROTEIN_ACTIVITY_TIERS,
  calculateBmrDetails,
  calculateWeightGoalPlan,
  formatOneDecimal,
  getSafeActivityMultiplier,
  getTodayIso
} from './models.js';
import { store } from './storage.js';
import {
  downloadTextFile,
  escapeHtml,
  openModal,
  showErrorModal,
  showToast
} from './ui-helpers.js';

function buildCalorieTrendSvg(rows) {
  if (!Array.isArray(rows) || rows.length === 0) {
    return `<div class="empty-state" style="padding:18px;">此區間尚無可繪製的熱量趨勢資料。</div>`;
  }

  // Chronological order (oldest -> newest), show up to 14 bars cleanly
  const chartRows = [...rows].slice(0, 14).reverse();
  const maxVal = Math.max(
    1200,
    ...chartRows.map((r) => Math.max(r.consumedCalories || 0, r.targetCalories || 0))
  );
  const yMax = Math.ceil(maxVal / 200) * 200;

  const W = 420;
  const H = 156;
  const padL = 36;
  const padR = 10;
  const padT = 14;
  const padB = 26;
  const innerW = W - padL - padR;
  const innerH = H - padT - padB;
  const stepX = innerW / Math.max(1, chartRows.length);
  const barW = Math.max(10, Math.min(24, stepX * 0.56));

  const yFor = (val) => padT + innerH - (Math.max(0, val) / yMax) * innerH;

  // Horizontal reference grid lines (0%, 50%, 100%)
  const gridLines = [0, 0.5, 1].map((frac) => {
    const val = Math.round(yMax * frac);
    const y = yFor(val);
    return `
      <line x1="${padL}" y1="${y.toFixed(1)}" x2="${W - padR}" y2="${y.toFixed(1)}" stroke="rgba(255,255,255,0.08)" stroke-dasharray="3 3" />
      <text x="${padL - 5}" y="${(y + 3.5).toFixed(1)}" text-anchor="end" fill="#7f9b8f" font-size="9.5">${val}</text>
    `;
  });

  // Bars & Target polyline
  const targetPts = [];
  const bars = chartRows.map((r, idx) => {
    const cx = padL + stepX * idx + stepX / 2;
    const x = cx - barW / 2;
    const consumedY = yFor(r.consumedCalories);
    const barH = Math.max(2, padT + innerH - consumedY);
    const isOver = r.consumedCalories > r.targetCalories + 50;
    const fill = isOver ? '#fb923c' : '#34d399';
    const label = r.dateKey.slice(5); // MM-DD
    const targetY = yFor(r.targetCalories);
    targetPts.push(`${cx.toFixed(1)},${targetY.toFixed(1)}`);

    const showLabel = chartRows.length <= 10 || idx % 2 === 0 || idx === chartRows.length - 1;
    return `
      <rect x="${x.toFixed(1)}" y="${consumedY.toFixed(1)}" width="${barW.toFixed(1)}" height="${barH.toFixed(1)}" rx="4" fill="${fill}" opacity="0.88">
        <title>${escapeHtml(r.dateKey)}：攝取 ${r.consumedCalories} / 目標 ${r.targetCalories} kcal</title>
      </rect>
      ${
        showLabel
          ? `<text x="${cx.toFixed(1)}" y="${H - 8}" text-anchor="middle" fill="#7f9b8f" font-size="9.5">${escapeHtml(label)}</text>`
          : ''
      }
    `;
  });

  const targetLine =
    targetPts.length > 1
      ? `<polyline points="${targetPts.join(' ')}" fill="none" stroke="#38bdf8" stroke-width="2" stroke-dasharray="4 3" />`
      : targetPts.length === 1
        ? `<line x1="${padL}" y1="${targetPts[0].split(',')[1]}" x2="${W - padR}" y2="${targetPts[0].split(',')[1]}" stroke="#38bdf8" stroke-width="2" stroke-dasharray="4 3" />`
        : '';

  return `
    <div class="trend-chart-wrap">
      <svg class="trend-chart-svg" viewBox="0 0 ${W} ${H}" role="img" aria-label="熱量攝取與目標趨勢圖">
        ${gridLines.join('')}
        ${bars.join('')}
        ${targetLine}
      </svg>
      <div style="display:flex;justify-content:flex-end;gap:12px;font-size:11px;color:var(--text-muted);margin-top:2px;">
        <span><span style="color:var(--primary-bright);">■</span> 達標攝取</span>
        <span><span style="color:var(--warning);">■</span> 超出目標</span>
        <span><span style="color:var(--water);">---</span> 每日預算線</span>
      </div>
    </div>
  `;
}

function openQuickWeightLogModal({ onSaved }) {
  const profile = store.getProfile();
  const todayIso = getTodayIso();

  openModal({
    title: '⚖️ 記錄體重（供 14 天 TDEE 校準）',
    bodyHtml: `
      <div class="form-row">
        <div class="field">
          <label for="qw-date">量測日期</label>
          <input type="date" id="qw-date" value="${escapeHtml(todayIso)}">
        </div>
        <div class="field">
          <label for="qw-weight">體重（kg）</label>
          <input type="number" id="qw-weight" inputmode="decimal" step="0.1" min="25" max="300" value="${formatOneDecimal(profile.weightKg)}">
        </div>
      </div>
      <label class="checkbox-row">
        <input type="checkbox" id="qw-update-profile" checked>
        <span>若為今日量測，同時更新個人設定目前體重</span>
      </label>
    `,
    footerHtml: `
      <button type="button" class="btn btn-secondary" id="btn-qw-cancel">取消</button>
      <button type="button" class="btn btn-primary" id="btn-qw-save">儲存體重</button>
    `,
    onMount: ({ sheet, close }) => {
      sheet.querySelector('#btn-qw-cancel')?.addEventListener('click', close);
      sheet.querySelector('#btn-qw-save')?.addEventListener('click', () => {
        const dateIso = sheet.querySelector('#qw-date').value || todayIso;
        const w = Number(sheet.querySelector('#qw-weight').value);
        if (!Number.isFinite(w) || w <= 20 || w >= 300) {
          showToast('請輸入有效體重（20～300 kg）');
          return;
        }
        const updateProfile = Boolean(sheet.querySelector('#qw-update-profile')?.checked);
        store.recordWeightLog(dateIso, w, { updateProfile });
        showToast(`⚖️ 已記錄 ${dateIso} 體重：${formatOneDecimal(w)} kg`);
        close();
        if (typeof onSaved === 'function') onSaved();
      });
    }
  });
}

function renderReportInnerHtml({ rows, activeRange, calibration, profile, bmrDetails, weightPlan, calibrationsCount }) {
  const todayIso = getTodayIso();
  const daysCount = rows.length;
  const avgCal = daysCount
    ? Math.round(rows.reduce((s, r) => s + r.consumedCalories, 0) / daysCount)
    : 0;
  const avgP = daysCount
    ? rows.reduce((s, r) => s + r.proteinGrams, 0) / daysCount
    : 0;
  const avgWater = daysCount
    ? Math.round(rows.reduce((s, r) => s + r.waterMl, 0) / daysCount)
    : 0;

  const foodPct = Math.min(100, Math.round((calibration.validFoodDaysCount / calibration.requiredFoodDays) * 100));
  const weightPct = Math.min(100, Math.round((calibration.weightCount / calibration.requiredWeights) * 100));
  const mult = getSafeActivityMultiplier(profile);
  const tierObj = PROTEIN_ACTIVITY_TIERS.find((t) => t.id === (profile.activityHabitTier || 'STRENGTH'));

  return `
    <!-- 1. Trend & Averages Card -->
    <div class="card">
      <div class="card-header">
        <h2 class="card-title">📊 熱量與營養趨勢</h2>
        <span class="card-subtitle">共 ${daysCount} 天有紀錄</span>
      </div>

      <div class="seg-tabs" role="tablist" style="margin-bottom:12px;">
        <button type="button" class="seg-tab ${activeRange === 7 ? 'active' : ''}" data-range="7">最近 7 天</button>
        <button type="button" class="seg-tab ${activeRange === 30 ? 'active' : ''}" data-range="30">最近 30 天</button>
        <button type="button" class="seg-tab ${activeRange === null ? 'active' : ''}" data-range="all">全部紀錄</button>
      </div>

      <div class="report-summary-grid" style="margin-bottom:10px;">
        <div class="mini-stat">
          <div class="mini-stat-label">平均攝取</div>
          <div class="mini-stat-value">${avgCal} <span style="font-size:11px;color:var(--text-muted)">kcal</span></div>
        </div>
        <div class="mini-stat">
          <div class="mini-stat-label">平均蛋白質</div>
          <div class="mini-stat-value" style="color:var(--protein)">${formatOneDecimal(avgP)} <span style="font-size:11px;color:var(--text-muted)">g</span></div>
        </div>
        <div class="mini-stat">
          <div class="mini-stat-label">平均喝水</div>
          <div class="mini-stat-value" style="color:var(--water)">${avgWater} <span style="font-size:11px;color:var(--text-muted)">ml</span></div>
        </div>
      </div>

      ${buildCalorieTrendSvg(rows)}
    </div>

    <!-- 2. 14-Day Empirical TDEE Calibration Card -->
    <div class="card">
      <div class="card-header">
        <h2 class="card-title">🧭 14 天實測 TDEE 反推校準</h2>
        <button type="button" class="btn btn-tonal btn-xs" id="btn-log-weight-quick">⚖️ 記體重</button>
      </div>
      ${
        calibration.isReady
          ? `
            <div class="report-summary-grid" style="margin-bottom:10px;">
              <div class="mini-stat">
                <div class="mini-stat-label">實測反推 TDEE</div>
                <div class="mini-stat-value" style="color:var(--primary-bright);">${calibration.empiricalTdee} <span style="font-size:11px;color:var(--text-muted)">kcal</span></div>
              </div>
              <div class="mini-stat">
                <div class="mini-stat-label">公式平均 TDEE</div>
                <div class="mini-stat-value">${calibration.avgFormulaTdee} <span style="font-size:11px;color:var(--text-muted)">kcal</span></div>
              </div>
              <div class="mini-stat">
                <div class="mini-stat-label">差異對照</div>
                <div class="mini-stat-value" style="color:${Math.abs(calibration.diffFromFormula) <= 100 ? 'var(--primary-bright)' : 'var(--warning)'};">
                  ${calibration.diffFromFormula >= 0 ? `+${calibration.diffFromFormula}` : calibration.diffFromFormula}
                </div>
              </div>
            </div>
            <div class="alert-box">
              <div style="font-size:12.5px;margin-bottom:4px;">
                <strong>反推依據（近 14 天・${calibration.validFoodDaysCount} 天飲食・跨 ${calibration.spanDays} 天體重）</strong>
              </div>
              <div style="font-size:12px;color:var(--text-secondary);">
                平均攝取 ${calibration.avgDailyIntake} kcal −（體重變化 ${calibration.weightDeltaKg >= 0 ? `+${calibration.weightDeltaKg}` : calibration.weightDeltaKg} kg × 7700 ÷ ${calibration.spanDays} 天）= <strong>${calibration.empiricalTdee} kcal</strong>
              </div>
              <div style="font-size:12px;margin-top:5px;">${escapeHtml(calibration.insight)}</div>
            </div>
          `
          : `
            <div class="field-hint" style="margin-bottom:10px;">
              需近 14 天達 <strong>≥ 7 天有效飲食</strong>且 <strong>≥ 2 筆跨日體重</strong>，才能以 <code>平均攝取 − (體重變化×7700 ÷ 間隔天數)</code> 反推真實 TDEE。
            </div>
            <div class="calibration-progress-grid">
              <div class="mini-stat">
                <div class="mini-stat-label">有效飲食天數（近 14 天）</div>
                <div class="mini-stat-value" style="margin-bottom:6px;">${calibration.validFoodDaysCount} / ${calibration.requiredFoodDays} 天</div>
                <div class="progress-track"><div class="progress-fill" style="width:${foodPct}%"></div></div>
              </div>
              <div class="mini-stat">
                <div class="mini-stat-label">跨日體重紀錄（近 14 天）</div>
                <div class="mini-stat-value" style="margin-bottom:6px;">${calibration.weightCount} / ${calibration.requiredWeights} 筆</div>
                <div class="progress-track"><div class="progress-fill water" style="width:${weightPct}%"></div></div>
              </div>
            </div>
          `
      }
    </div>

    <!-- 3. Body Composition Summary Card -->
    <div class="card">
      <div class="card-header">
        <h2 class="card-title">🧬 身體組成與目標摘要</h2>
        <button type="button" class="btn btn-secondary btn-xs" id="btn-report-open-settings">⚙️ 設定</button>
      </div>
      <div class="body-comp-grid">
        <div class="mini-stat">
          <div class="mini-stat-label">目前體重</div>
          <div class="mini-stat-value">${formatOneDecimal(profile.weightKg)} <span style="font-size:11px;color:var(--text-muted)">kg</span></div>
        </div>
        <div class="mini-stat">
          <div class="mini-stat-label">體脂率</div>
          <div class="mini-stat-value">${profile.bodyFatPercent ? `${formatOneDecimal(profile.bodyFatPercent)}%` : '未填'}</div>
        </div>
        <div class="mini-stat">
          <div class="mini-stat-label">骨骼肌率</div>
          <div class="mini-stat-value">${bmrDetails.skeletalMuscleRatePct !== null ? `${formatOneDecimal(bmrDetails.skeletalMuscleRatePct)}%` : '未填'}</div>
        </div>
        <div class="mini-stat">
          <div class="mini-stat-label">BMR (${escapeHtml(bmrDetails.shortLabel)})</div>
          <div class="mini-stat-value">${bmrDetails.bmrKcal} <span style="font-size:11px;color:var(--text-muted)">kcal</span></div>
        </div>
      </div>
      <div class="field-hint" style="margin-top:9px;line-height:1.5;">
        • 靜態係數：<strong>× ${mult.toFixed(2)}</strong>（蛋白質分級：<strong>${escapeHtml(tierObj?.label || '自訂')}</strong>）
        ${bmrDetails.leanBodyMassKg !== null ? `<br>• 除脂體重（LBM）：<strong>${bmrDetails.leanBodyMassKg} kg</strong>` : ''}
        ${
          weightPlan
            ? `<br>• 目標體重 <strong>${formatOneDecimal(weightPlan.targetWeightKg)} kg</strong>：按計畫（${weightPlan.targetWeeks} 週）預計達標日 <strong>${weightPlan.plannedTargetDateIso}</strong>${weightPlan.projectedTargetDateIso ? `・按目前調整預估 <strong>${weightPlan.projectedTargetDateIso}</strong>` : ''}`
            : ''
        }
      </div>
    </div>

    <!-- 4. Tools Card (AI Calibration Memory + CSV/JSON Backup) -->
    <div class="card">
      <div class="card-header">
        <h2 class="card-title">🧰 記憶庫與資料備份</h2>
        <span class="card-subtitle">本機無損離線儲存</span>
      </div>
      <div class="tool-btn-grid">
        <button type="button" class="btn btn-tonal btn-sm" id="btn-report-calibrations">🧠 AI 學習庫 (${calibrationsCount})</button>
        <button type="button" class="btn btn-tonal btn-sm" id="btn-export-csv">📄 匯出 CSV</button>
        <button type="button" class="btn btn-secondary btn-sm" id="btn-export-json">💾 匯出 JSON 備份</button>
        <button type="button" class="btn btn-secondary btn-sm" id="btn-import-json">📥 匯入 JSON 還原</button>
      </div>
    </div>

    <!-- 5. Daily Summary Rows Card -->
    <div class="card">
      <div class="card-header">
        <h2 class="card-title">📅 每日彙總（共 ${daysCount} 天）</h2>
        <span class="card-subtitle">點擊日期跳轉檢視</span>
      </div>
      <div style="display:flex;flex-direction:column;gap:8px;">
        ${
          rows.length === 0
            ? `<div class="empty-state">此區間尚無紀錄，開始記錄飲食、喝水或運動後即可檢視彙總報表。</div>`
            : rows
                .map((r) => {
                  const diffSign = r.calorieDiff > 0 ? `+${r.calorieDiff}` : `${r.calorieDiff}`;
                  const diffClass = r.calorieDiff > 100 ? 'badge-danger' : 'badge-ai';
                  const isCompletedPastDay = r.dateKey < todayIso;
                  const totalRefNote =
                    isCompletedPastDay && r.totalKcal
                      ? `<div class="history-total-note">⌚ 歷史手錶總消耗對照：<strong>${r.totalKcal} kcal</strong>（當日公式 TDEE ${r.tdeeCalories} kcal，差額 ${r.totalKcal - r.tdeeCalories >= 0 ? `+${r.totalKcal - r.tdeeCalories}` : r.totalKcal - r.tdeeCalories} kcal）</div>`
                      : '';
                  return `
                    <div class="report-row-card" data-jump-date="${escapeHtml(r.dateKey)}">
                      <div class="entry-top">
                        <div class="entry-name">${escapeHtml(r.dateKey)}</div>
                        <div style="display:flex;align-items:center;gap:6px;">
                          <span class="badge ${diffClass}">差額 ${diffSign}</span>
                          <span class="entry-kcal">${r.consumedCalories} / ${r.targetCalories} kcal</span>
                        </div>
                      </div>
                      <div class="entry-meta">
                        <span>P ${formatOneDecimal(r.proteinGrams)}g</span>
                        <span>F ${formatOneDecimal(r.fatGrams)}g</span>
                        <span>C ${formatOneDecimal(r.carbsGrams)}g</span>
                        <span style="color:var(--water)">💧 ${r.waterMl}/${r.waterGoalMl}ml</span>
                        <span>🔥 活動 ${r.activeKcal}kcal</span>
                        ${r.steps > 0 ? `<span>👣 ${r.steps.toLocaleString()}步</span>` : ''}
                        ${r.syncedWeightKg ? `<span>⚖️ ${formatOneDecimal(r.syncedWeightKg)}kg</span>` : ''}
                      </div>
                      ${totalRefNote}
                      ${
                        r.foodSummary
                          ? `<div class="field-hint" style="margin-top:5px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${escapeHtml(r.foodSummary)}</div>`
                          : ''
                      }
                    </div>
                  `;
                })
                .join('')
        }
      </div>
    </div>
  `;
}

function wireReportEvents(rootEl, { rows, activeRange, onRangeChange, onJumpToDate, onDataChanged, onOpenCalibrations, onOpenSettings }) {
  rootEl.querySelectorAll('.seg-tab').forEach((btn) => {
    btn.addEventListener('click', () => {
      const val = btn.getAttribute('data-range');
      const next = val === 'all' ? null : Number(val);
      if (typeof onRangeChange === 'function') onRangeChange(next);
    });
  });

  rootEl.querySelector('#btn-log-weight-quick')?.addEventListener('click', () => {
    openQuickWeightLogModal({ onSaved: onDataChanged });
  });

  rootEl.querySelector('#btn-report-open-settings')?.addEventListener('click', () => {
    if (typeof onOpenSettings === 'function') onOpenSettings();
  });

  rootEl.querySelector('#btn-report-calibrations')?.addEventListener('click', () => {
    if (typeof onOpenCalibrations === 'function') onOpenCalibrations();
  });

  rootEl.querySelector('#btn-export-csv')?.addEventListener('click', () => {
    const rangeTag = activeRange ? `${activeRange}d` : 'all';
    const csv = store.buildCsvWithBom(rows);
    downloadTextFile(
      `vita-log-report-${rangeTag}-${getTodayIso()}.csv`,
      csv,
      'text/csv;charset=utf-8'
    );
    showToast('已匯出 Excel 相容 CSV（含 UTF-8 BOM）');
  });

  rootEl.querySelector('#btn-export-json')?.addEventListener('click', () => {
    const json = store.exportBackupJson();
    downloadTextFile(
      `vita-log-backup-${getTodayIso()}.json`,
      json,
      'application/json;charset=utf-8'
    );
    showToast('已匯出完整 JSON 備份檔');
  });

  rootEl.querySelector('#btn-import-json')?.addEventListener('click', () => {
    const fileInput = document.getElementById('input-json-restore');
    if (!fileInput) return;
    fileInput.value = '';
    fileInput.onchange = async () => {
      const file = fileInput.files?.[0];
      if (!file) return;
      try {
        const text = await file.text();
        if (!window.confirm('匯入備份將會以備份檔覆寫目前的飲食、喝水、運動、快速清單與校準庫紀錄（會保留您的 API Key）。確定要還原嗎？')) {
          return;
        }
        const summary = store.importBackupJson(text);
        showToast(
          `還原成功！飲食 ${summary.foodEntriesCount} 筆、喝水 ${summary.waterLogsCount} 筆、運動 ${summary.workoutLogsCount} 筆`
        );
        if (typeof onDataChanged === 'function') onDataChanged();
      } catch (err) {
        showErrorModal('JSON 備份還原失敗', err.message || String(err));
      }
    };
    fileInput.click();
  });

  rootEl.querySelectorAll('[data-jump-date]').forEach((card) => {
    card.addEventListener('click', () => {
      const targetDate = card.getAttribute('data-jump-date');
      if (typeof onJumpToDate === 'function' && targetDate) {
        onJumpToDate(targetDate);
      }
    });
  });
}

/**
 * Renders Tab 4 (報表與趨勢) directly inside the 4-tab layout.
 */
export function renderReportTab(
  container,
  { activeRange = 7, onRangeChange, onJumpToDate, onDataChanged, onOpenCalibrations, onOpenSettings }
) {
  if (!container) return;
  const rows = store.getDailyReportRows(activeRange);
  const calibration = store.getEmpiricalTdeeCalibration14d();
  const profile = store.getProfile();
  const bmrDetails = calculateBmrDetails(profile);
  const weightPlan = calculateWeightGoalPlan(profile);
  const calibrationsCount = store.getCalibrations().length;

  container.innerHTML = renderReportInnerHtml({
    rows,
    activeRange,
    calibration,
    profile,
    bmrDetails,
    weightPlan,
    calibrationsCount
  });

  wireReportEvents(container, {
    rows,
    activeRange,
    onRangeChange,
    onJumpToDate,
    onDataChanged,
    onOpenCalibrations,
    onOpenSettings
  });
}

/**
 * Legacy modal wrapper (kept exported for backwards compatibility).
 */
export function openReportModal({ onJumpToDate, onDataChanged, onOpenCalibrations, onOpenSettings }) {
  let activeRange = 7;
  return openModal({
    title: '📊 報表與趨勢',
    bodyHtml: `<div id="report-modal-slot" style="display:flex;flex-direction:column;gap:12px;"></div>`,
    footerHtml: `<button type="button" class="btn btn-secondary" id="btn-report-close">關閉</button>`,
    onMount: ({ sheet, bodyEl, close }) => {
      const slot = bodyEl.querySelector('#report-modal-slot');
      const render = () => {
        renderReportTab(slot, {
          activeRange,
          onRangeChange: (next) => {
            activeRange = next;
            render();
          },
          onJumpToDate: (d) => {
            close();
            if (typeof onJumpToDate === 'function') onJumpToDate(d);
          },
          onDataChanged: () => {
            render();
            if (typeof onDataChanged === 'function') onDataChanged();
          },
          onOpenCalibrations,
          onOpenSettings
        });
      };
      sheet.querySelector('#btn-report-close')?.addEventListener('click', close);
      render();
    }
  });
}
