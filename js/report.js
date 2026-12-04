// ============================================================================
// VITA log — Daily Summary Report, UTF-8 BOM CSV Export & JSON Backup/Restore
// ============================================================================

import { formatOneDecimal, getTodayIso } from './models.js';
import { store } from './storage.js';
import {
  downloadTextFile,
  escapeHtml,
  openModal,
  showErrorModal,
  showToast
} from './ui-helpers.js';

export function openReportModal({ onJumpToDate, onDataChanged }) {
  let activeRange = 7; // 7 | 30 | null (all)

  const modal = openModal({
    title: '📊 每日報表與備份還原',
    bodyHtml: `<div id="report-content"></div>`,
    footerHtml: `
      <button type="button" class="btn btn-secondary" id="btn-report-close">關閉</button>
    `,
    onMount: ({ sheet, bodyEl, close }) => {
      sheet.querySelector('#btn-report-close')?.addEventListener('click', close);

      const render = () => {
        const rows = store.getDailyReportRows(activeRange);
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

        bodyEl.innerHTML = `
          <div class="seg-tabs" role="tablist">
            <button type="button" class="seg-tab ${activeRange === 7 ? 'active' : ''}" data-range="7">最近 7 天</button>
            <button type="button" class="seg-tab ${activeRange === 30 ? 'active' : ''}" data-range="30">最近 30 天</button>
            <button type="button" class="seg-tab ${activeRange === null ? 'active' : ''}" data-range="all">全部紀錄</button>
          </div>

          <div class="report-summary-grid">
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

          <div class="form-section">
            <div class="form-section-title">
              <span>匯出與完整備份</span>
              <span class="field-hint">本機離線儲存</span>
            </div>
            <div class="form-row">
              <button type="button" class="btn btn-tonal btn-sm" id="btn-export-csv">📄 匯出 CSV (Excel)</button>
              <button type="button" class="btn btn-tonal btn-sm" id="btn-export-json">💾 匯出 JSON 備份</button>
            </div>
            <button type="button" class="btn btn-secondary btn-sm btn-block" id="btn-import-json">📥 匯入 JSON 備份還原</button>
          </div>

          <div style="display:flex;flex-direction:column;gap:8px;">
            <div class="form-section-title">
              <span>每日彙總（共 ${daysCount} 天・點擊日期跳轉檢視）</span>
            </div>
            ${
              rows.length === 0
                ? `<div class="empty-state">此區間尚無紀錄，開始記錄飲食、喝水或運動後即可檢視彙總報表。</div>`
                : rows
                    .map((r) => {
                      const diffSign = r.calorieDiff > 0 ? `+${r.calorieDiff}` : `${r.calorieDiff}`;
                      const diffClass = r.calorieDiff > 100 ? 'badge-danger' : 'badge-ai';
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
                          </div>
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
        `;

        bodyEl.querySelectorAll('.seg-tab').forEach((btn) => {
          btn.addEventListener('click', () => {
            const val = btn.getAttribute('data-range');
            activeRange = val === 'all' ? null : Number(val);
            render();
          });
        });

        bodyEl.querySelector('#btn-export-csv')?.addEventListener('click', () => {
          const rangeTag = activeRange ? `${activeRange}d` : 'all';
          const csv = store.buildCsvWithBom(rows);
          downloadTextFile(
            `vita-log-report-${rangeTag}-${getTodayIso()}.csv`,
            csv,
            'text/csv;charset=utf-8'
          );
          showToast('已匯出 Excel 相容 CSV（含 UTF-8 BOM）');
        });

        bodyEl.querySelector('#btn-export-json')?.addEventListener('click', () => {
          const json = store.exportBackupJson();
          downloadTextFile(
            `vita-log-backup-${getTodayIso()}.json`,
            json,
            'application/json;charset=utf-8'
          );
          showToast('已匯出完整 JSON 備份檔');
        });

        bodyEl.querySelector('#btn-import-json')?.addEventListener('click', () => {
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
              render();
              if (typeof onDataChanged === 'function') onDataChanged();
            } catch (err) {
              showErrorModal('JSON 備份還原失敗', err.message || String(err));
            }
          };
          fileInput.click();
        });

        bodyEl.querySelectorAll('[data-jump-date]').forEach((card) => {
          card.addEventListener('click', () => {
            const targetDate = card.getAttribute('data-jump-date');
            close();
            if (typeof onJumpToDate === 'function' && targetDate) {
              onJumpToDate(targetDate);
            }
          });
        });
      };

      render();
    }
  });

  return modal;
}
