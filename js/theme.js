// ============================================================================
// VITA log — Theme & Layout Density Manager (4 Themes + 2 Densities)
// ============================================================================

export const THEME_STYLES = [
  {
    id: 'emerald-dark',
    name: '經典深色翡翠綠',
    desc: '沉穩深墨綠護眼質感',
    bg: '#0B1411',
    surface: '#13221D',
    accent: '#10B981',
    text: '#ECFDF5',
    isLight: false
  },
  {
    id: 'clean-light',
    name: '極簡純白日光版',
    desc: '清爽高對比白天好讀',
    bg: '#F6F8F7',
    surface: '#FFFFFF',
    accent: '#059669',
    text: '#0F1F18',
    isLight: true
  },
  {
    id: 'midnight-slate',
    name: '靜謐曜石黑',
    desc: 'OLED 純黑專業數據風',
    bg: '#090A0F',
    surface: '#151821',
    accent: '#38BDF8',
    text: '#F1F5F9',
    isLight: false
  },
  {
    id: 'warm-sand',
    name: '溫潤燕麥紙感',
    desc: '低藍光暖米白紙質風',
    bg: '#F3EFE6',
    surface: '#FCFBF7',
    accent: '#4D7C0F',
    text: '#26231D',
    isLight: true
  }
];

export const LAYOUT_DENSITIES = [
  {
    id: 'comfort',
    name: '標準卡片式',
    desc: '寬鬆內距・單手好操作'
  },
  {
    id: 'compact',
    name: '緊湊一覽式',
    desc: '精簡間距・單屏看更多'
  }
];

export function getThemeConfig(themeId) {
  return THEME_STYLES.find((t) => t.id === themeId) || THEME_STYLES[0];
}

export function normalizeLayoutDensity(densityId) {
  return densityId === 'compact' ? 'compact' : 'comfort';
}

export function getNextThemeId(currentId) {
  const idx = THEME_STYLES.findIndex((t) => t.id === currentId);
  const nextIdx = idx >= 0 ? (idx + 1) % THEME_STYLES.length : 1;
  return THEME_STYLES[nextIdx].id;
}

/**
 * Applies themeStyle & layoutDensity to documentElement and syncs iOS status bar / theme-color.
 */
export function applyThemeAndLayout(themeStyle, layoutDensity) {
  const theme = getThemeConfig(themeStyle);
  const density = normalizeLayoutDensity(layoutDensity);

  const root = document.documentElement;
  root.setAttribute('data-theme', theme.id);
  root.setAttribute('data-layout', density);

  const themeMeta = document.querySelector('meta[name="theme-color"]');
  if (themeMeta) {
    themeMeta.setAttribute('content', theme.bg);
  }

  const iosStatusMeta = document.querySelector('meta[name="apple-mobile-web-app-status-bar-style"]');
  if (iosStatusMeta) {
    iosStatusMeta.setAttribute('content', theme.isLight ? 'default' : 'black-translucent');
  }

  return { theme, density };
}
