import { StorageService } from '../services/storage.js';
import { getTodayLocalStr } from '../utils/helpers.js';

const _initNow = new Date();
const _initTodayStr = getTodayLocalStr(_initNow);

export const state = {
  rootData: null,
  appData: null,
  liveTimerInterval: null,
  uiState: {
    authRole: 'boss',
    authStoreId: 'store-1',
    authWorkerId: 1,
    mode: 'boss',
    activeTab: 'dashboard',
    selectedWorkerId: 1,
    calYear: _initNow.getFullYear(),
    calMonth: _initNow.getMonth() + 1,
    calSelectedDate: _initTodayStr,
    calFilterEmpId: 'all',
    gpsSimMode: 'inside',
    realGpsDistance: null,
    realGpsError: null,
    modalContractsTemp: [],
    guideSubTab: 'sim',
    simModel: 'B',
    guideCategory: 'all',
    guideSearch: '',
    guideOpenIds: [1, 5]
  }
};

export function syncCurrentStoreRef() {
  if (!state.rootData || !state.rootData.stores) return;
  const targetId = state.uiState.authRole === 'worker' ? state.uiState.authStoreId : state.rootData.activeStoreId;
  state.appData = state.rootData.stores.find(s => s.id === targetId) || state.rootData.stores[0];
}

export function loadData() {
  state.rootData = StorageService.loadRootData();
  syncCurrentStoreRef();
}

export function updateCloudBadge(status) {
  const badge = document.getElementById('cloud-sync-badge');
  if (!badge) return;
  if (status === 'connected') {
    badge.className = 'hidden md:inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-emerald-50 text-emerald-700 border border-emerald-200 text-[10px] font-black whitespace-nowrap';
    badge.textContent = '☁️ Supabase 연동됨';
  } else if (status === 'syncing') {
    badge.className = 'hidden md:inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-indigo-50 text-brand-700 border border-indigo-200 text-[10px] font-black whitespace-nowrap';
    badge.textContent = '🔄 클라우드 저장중...';
  } else if (status === 'error') {
    badge.className = 'hidden md:inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-rose-50 text-rose-700 border border-rose-200 text-[10px] font-black whitespace-nowrap';
    badge.textContent = '⚠️ 클라우드 오류(로컬저장)';
  } else {
    badge.className = 'hidden md:inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-slate-100 text-slate-500 text-[10px] font-black whitespace-nowrap';
    badge.textContent = '💾 로컬모드';
  }
}

export async function initCloudSync(onRemoteUpdated) {
  if (!StorageService.isCloudEnabled()) {
    updateCloudBadge('local');
    return false;
  }
  updateCloudBadge('syncing');
  try {
    const cloudRoot = await StorageService.fetchRootDataFromCloud(state.rootData?.activeStoreId);
    if (cloudRoot) {
      state.rootData = cloudRoot;
      syncCurrentStoreRef();
      if (typeof onRemoteUpdated === 'function') onRemoteUpdated();
    }
    updateCloudBadge('connected');

    StorageService.subscribeRealtime(async () => {
      try {
        const latest = await StorageService.fetchRootDataFromCloud(state.rootData?.activeStoreId);
        if (latest) {
          state.rootData = latest;
          syncCurrentStoreRef();
          if (typeof onRemoteUpdated === 'function') onRemoteUpdated();
        }
      } catch (rtErr) {
        console.warn('Realtime refresh error:', rtErr);
      }
    });
    return true;
  } catch (err) {
    console.error('Supabase 초기 연동 실패:', err);
    updateCloudBadge('error');
    const detail = err?.message || err?.details || 'SQL 스키마 또는 API 키를 확인해 주세요.';
    showToast(`⚠️ Supabase 연결 실패: ${detail}`, 'warning');
    return false;
  }
}

export function saveData() {
  StorageService.saveRootData(state.rootData, updateCloudBadge);
}

export function scrollToPageTop() {
  window.scrollTo({ top: 0, behavior: 'instant' });
  document.documentElement.scrollTop = 0;
  document.body.scrollTop = 0;
}

export function showToast(msg, type = 'info') {
  const container = document.getElementById('toast-container');
  if (!container) return;
  const el = document.createElement('div');
  const colors = {
    success: 'bg-emerald-900 text-white border-emerald-500',
    warning: 'bg-amber-900 text-white border-amber-400',
    error: 'bg-rose-900 text-white border-rose-500',
    info: 'bg-slate-900 text-white border-brand-400'
  };
  el.className = `pointer-events-auto px-4 py-3 rounded-2xl border-2 shadow-xl text-xs sm:text-sm font-extrabold transition-all duration-300 ${colors[type] || colors.info}`;
  el.textContent = msg;
  container.appendChild(el);
  setTimeout(() => {
    el.style.opacity = '0';
    el.style.transform = 'translateY(-8px)';
    setTimeout(() => el.remove(), 300);
  }, 3600);
}