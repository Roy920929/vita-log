// ============================================================================
// VITA log — Shared UI Helpers (Modals, Copyable Error, Toast, 2-Step Swipe)
// ============================================================================

export function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function showToast(message, durationOrOptions = 2400) {
  const root = document.getElementById('toast-root');
  if (!root) return;

  const opts =
    typeof durationOrOptions === 'object' && durationOrOptions !== null
      ? durationOrOptions
      : { durationMs: Number(durationOrOptions) || 2400 };
  const durationMs = opts.durationMs || (opts.actionLabel ? 4200 : 2400);

  const el = document.createElement('div');
  el.className = opts.actionLabel ? 'toast toast-with-action' : 'toast';

  const textSpan = document.createElement('span');
  textSpan.className = 'toast-text';
  textSpan.textContent = message;
  el.appendChild(textSpan);

  let dismissed = false;
  const dismiss = () => {
    if (dismissed) return;
    dismissed = true;
    el.style.opacity = '0';
    el.style.transition = 'opacity 0.2s ease';
    setTimeout(() => el.remove(), 220);
  };

  if (opts.actionLabel && typeof opts.onAction === 'function') {
    const actionBtn = document.createElement('button');
    actionBtn.type = 'button';
    actionBtn.className = 'toast-action-btn';
    actionBtn.textContent = opts.actionLabel;
    actionBtn.addEventListener('click', () => {
      opts.onAction();
      dismiss();
    });
    el.appendChild(actionBtn);
  }

  root.appendChild(el);
  setTimeout(dismiss, durationMs);
}

export function showLoading(title = 'AI 分析中...', sub = '正在與 Gemini 連線並結構化估算營養素') {
  const overlay = document.getElementById('loading-overlay');
  const titleEl = document.getElementById('loading-title');
  const subEl = document.getElementById('loading-sub');
  if (titleEl) titleEl.textContent = title;
  if (subEl) subEl.textContent = sub;
  overlay?.classList.remove('hidden');
}

export function hideLoading() {
  document.getElementById('loading-overlay')?.classList.add('hidden');
}

const activeModals = [];

function syncBodyModalLock() {
  if (activeModals.length > 0) {
    document.body.classList.add('modal-open');
  } else {
    document.body.classList.remove('modal-open');
  }
}

/**
 * Opens a stacked iOS safe-area 3-part adaptive modal (fixed header, scrollable body, sticky footer).
 */
export function openModal({
  title,
  bodyHtml = '',
  footerHtml = '',
  closeOnBackdrop = true,
  onMount = null,
  onClose = null
}) {
  const root = document.getElementById('modal-root');
  if (!root) return null;

  const backdrop = document.createElement('div');
  backdrop.className = 'modal-backdrop';
  backdrop.innerHTML = `
    <div class="modal-sheet" role="dialog" aria-modal="true" aria-label="${escapeHtml(title)}">
      <div class="modal-header">
        <h2 class="modal-title">${escapeHtml(title)}</h2>
        <button type="button" class="modal-close" aria-label="關閉">&times;</button>
      </div>
      <div class="modal-body">${bodyHtml}</div>
      ${footerHtml ? `<div class="modal-footer">${footerHtml}</div>` : ''}
    </div>
  `;

  const close = () => {
    const idx = activeModals.indexOf(backdrop);
    if (idx >= 0) activeModals.splice(idx, 1);
    backdrop.remove();
    syncBodyModalLock();
    if (typeof onClose === 'function') onClose();
  };

  backdrop.querySelector('.modal-close')?.addEventListener('click', close);
  if (closeOnBackdrop) {
    backdrop.addEventListener('click', (e) => {
      if (e.target === backdrop) close();
    });
  }

  root.appendChild(backdrop);
  activeModals.push(backdrop);
  syncBodyModalLock();

  const sheet = backdrop.querySelector('.modal-sheet');
  const bodyEl = backdrop.querySelector('.modal-body');
  const footerEl = backdrop.querySelector('.modal-footer');
  const api = { backdrop, sheet, bodyEl, footerEl, close };

  if (typeof onMount === 'function') {
    onMount(api);
  }
  return api;
}

export async function copyTextToClipboard(text) {
  const str = String(text ?? '');
  if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
    try {
      await navigator.clipboard.writeText(str);
      return true;
    } catch {
      // Fallback below for iOS Safari / non-HTTPS local testing
    }
  }
  try {
    const ta = document.createElement('textarea');
    ta.value = str;
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    ta.style.left = '-9999px';
    document.body.appendChild(ta);
    ta.focus();
    ta.select();
    const ok = document.execCommand('copy');
    ta.remove();
    return ok;
  } catch {
    return false;
  }
}

/**
 * Scrollable, one-click copyable Error Modal (strictly satisfies error reporting spec).
 */
export function showErrorModal(errOrTitle, optionalDetail = '') {
  let title = '發生錯誤';
  let detail = '';
  let bannerMessage = '';

  if (errOrTitle && typeof errOrTitle === 'object') {
    title = errOrTitle.title || errOrTitle.name || '操作失敗';
    detail = errOrTitle.detailMessage || errOrTitle.stack || errOrTitle.message || String(errOrTitle);
    bannerMessage = errOrTitle.bannerMessage || '';
  } else {
    title = String(errOrTitle || '發生錯誤');
    detail = String(optionalDetail || '');
  }

  const fullCopyText = `${bannerMessage ? `${bannerMessage}\n\n` : ''}【${title}】\n${detail}`;

  openModal({
    title: `⚠️ ${title}`,
    bodyHtml: `
      ${
        bannerMessage
          ? `<div class="alert-box warn"><strong>🚧 ${escapeHtml(bannerMessage)}</strong></div>`
          : ''
      }
      <div class="alert-box danger">
        以下為完整錯誤訊息，您可以捲動檢視或一鍵複製以利排錯：
      </div>
      <pre class="error-pre">${escapeHtml(detail || '(無額外詳細資訊)')}</pre>
    `,
    footerHtml: `
      <button type="button" class="btn btn-tonal" id="btn-copy-error">📋 一鍵複製錯誤</button>
      <button type="button" class="btn btn-primary" id="btn-close-error">我知道了</button>
    `,
    onMount: ({ sheet, close }) => {
      sheet.querySelector('#btn-copy-error')?.addEventListener('click', async () => {
        const ok = await copyTextToClipboard(fullCopyText);
        showToast(ok ? '已複製完整錯誤訊息' : '複製失敗，請長按上方文字手動複製');
      });
      sheet.querySelector('#btn-close-error')?.addEventListener('click', close);
    }
  });
}

/**
 * Triggers browser file download (UTF-8 CSV / JSON backup).
 */
export function downloadTextFile(filename, content, mimeType = 'text/plain;charset=utf-8') {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  setTimeout(() => {
    a.remove();
    URL.revokeObjectURL(url);
  }, 500);
}

/**
 * Attaches Two-Step Left-Swipe Delete gesture on a row container:
 * - 1st left swipe (>= 62px): snaps back, dims row, shows "再左滑一次確認刪除・點擊取消"
 * - 2nd left swipe while armed: triggers onConfirm() immediately
 * - Tap while armed: triggers onCancel()
 * - Tap while not armed: triggers onNormalClick()
 */
export function attachTwoStepSwipeDelete(
  container,
  { isArmed, onArm, onConfirm, onCancel, onNormalClick }
) {
  const contentEl = container.querySelector('.swipe-content');
  if (!contentEl) return;

  const TRIGGER_PX = 62;
  const MAX_PULL_PX = 116;

  let startX = 0;
  let startY = 0;
  let currentDx = 0;
  let tracking = false;
  let horizontalLocked = false;
  let didSwipe = false;

  const onStart = (clientX, clientY) => {
    startX = clientX;
    startY = clientY;
    currentDx = 0;
    tracking = true;
    horizontalLocked = false;
    didSwipe = false;
  };

  const onMove = (clientX, clientY, preventDefaultFn) => {
    if (!tracking) return;
    const dx = clientX - startX;
    const dy = clientY - startY;

    if (!horizontalLocked) {
      if (Math.abs(dy) > 10 && Math.abs(dy) > Math.abs(dx)) {
        // User is scrolling vertically; abort swipe tracking
        tracking = false;
        return;
      }
      if (dx < -8 && Math.abs(dx) > Math.abs(dy)) {
        horizontalLocked = true;
        container.classList.add('dragging');
      }
    }

    if (horizontalLocked) {
      if (typeof preventDefaultFn === 'function') preventDefaultFn();
      currentDx = Math.max(-MAX_PULL_PX, Math.min(0, dx));
      contentEl.style.transform = `translateX(${currentDx}px)`;
    }
  };

  const onEnd = () => {
    if (!tracking) return;
    tracking = false;
    container.classList.remove('dragging');
    contentEl.style.transform = 'translateX(0px)';

    if (horizontalLocked && currentDx <= -TRIGGER_PX) {
      didSwipe = true;
      if (isArmed) {
        onConfirm();
      } else {
        onArm();
      }
    } else if (horizontalLocked) {
      didSwipe = true;
    }
    horizontalLocked = false;
    currentDx = 0;
  };

  // Touch events (iOS Safari)
  container.addEventListener(
    'touchstart',
    (e) => {
      if (e.touches.length !== 1) return;
      onStart(e.touches[0].clientX, e.touches[0].clientY);
    },
    { passive: true }
  );

  container.addEventListener(
    'touchmove',
    (e) => {
      if (!tracking || e.touches.length !== 1) return;
      onMove(e.touches[0].clientX, e.touches[0].clientY, () => {
        if (e.cancelable) e.preventDefault();
      });
    },
    { passive: false }
  );

  container.addEventListener('touchend', onEnd, { passive: true });
  container.addEventListener('touchcancel', onEnd, { passive: true });

  // Pointer/Mouse drag support for desktop browsers (listeners attached only while dragging)
  const onWinMouseMove = (e) => {
    if (!tracking) return;
    onMove(e.clientX, e.clientY);
  };
  const onWinMouseUp = () => {
    window.removeEventListener('mousemove', onWinMouseMove);
    window.removeEventListener('mouseup', onWinMouseUp);
    if (!tracking) return;
    onEnd();
  };

  container.addEventListener('mousedown', (e) => {
    if (e.button !== 0) return;
    if (e.target.closest('button')) return;
    onStart(e.clientX, e.clientY);
    window.addEventListener('mousemove', onWinMouseMove);
    window.addEventListener('mouseup', onWinMouseUp);
  });

  // Tap / Click handling
  contentEl.addEventListener('click', (e) => {
    if (e.target.closest('button')) return;
    if (didSwipe) {
      didSwipe = false;
      return;
    }
    if (isArmed) {
      onCancel();
    } else if (typeof onNormalClick === 'function') {
      onNormalClick();
    }
  });
}
