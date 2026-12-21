// ==UserScript==
// @name         Steam 游戏库标签筛选
// @namespace    local.steam-tag-filter
// @version      1.3.0-beta.18
// @description  在 Steam 游戏列表与愿望单页面按社区标签筛选，支持多页签、多标签「同时包含 / 任一匹配」、标签搜索和本地缓存。
// @icon         https://steamcommunity.com/favicon.ico
// @author       Jerre Jiang
// @contributor  DeepSeek Harness AI Assistant
// @copyright    2026 Jerre Jiang
// @license      MIT
// @homepageURL  https://github.com/datou1996/steam-tag-filter
// @supportURL   https://github.com/datou1996/steam-tag-filter/issues
// @downloadURL  https://raw.githubusercontent.com/datou1996/steam-tag-filter/beta/steam-tag-filter.user.js
// @updateURL    https://raw.githubusercontent.com/datou1996/steam-tag-filter/beta/steam-tag-filter.user.js
// @match        https://steamcommunity.com/id/*/games*
// @match        https://steamcommunity.com/profiles/*/games*
// @match        https://steamcommunity.com/my/games*
// @match        https://store.steampowered.com/wishlist/id/*
// @match        https://store.steampowered.com/wishlist/profiles/*
// @run-at       document-idle
// @grant        GM_registerMenuCommand
// @grant        unsafeWindow
// ==/UserScript==

// 作者：Jerre Jiang（GitHub: @datou1996）
// 制作：DeepSeek Harness AI 助手

(function () {
  'use strict';

  // 使用 GM_registerMenuCommand 后脚本进入沙箱；页面全局对象显式从 unsafeWindow 读取。
  const pageWindow = typeof unsafeWindow !== 'undefined' ? unsafeWindow : window;
  const API_ROOT = 'https://api.steampowered.com';
  const BROWSE_API = API_ROOT + '/IStoreBrowseService/GetItems/v1/';
  const TAG_NAME_API = API_ROOT + '/IStoreService/GetLocalizedNameForTags/v1/';
  const CACHE_VERSION = 1;
  const BATCH_SIZE = 200;
  const CONCURRENCY = 4;
  const HOST_ID = 'steam-tag-filter-host';
  const WISHLIST_BRIDGE_KEY = '__steamTagFilterWishlistBridgeV1';
  const isWishlistMode =
    pageWindow.location.hostname === 'store.steampowered.com' &&
    pageWindow.location.pathname.startsWith('/wishlist/');

  // 热重载 / 重复注入时，先恢复旧实例改过的页面数据。
  if (typeof pageWindow.__steamTagFilterCleanup === 'function') {
    try {
      pageWindow.__steamTagFilterCleanup();
    } catch (_) {
      // 忽略旧实例清理错误。
    }
  }

  const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
  const locale = pickLocale();
  const countryCode = pickCountryCode();
  const cacheKey = `steam-tag-filter:v${CACHE_VERSION}:${locale}`;

  let queryClient = null;
  let queryKey = null;
  let ownedQuery = null;
  let achievementQueryRef = null;
  let followedQueryRef = null;
  let viewedSteamId = null;
  let originalGames = [];
  let originalVisibleGames = [];
  let ownedVisibleTotal = 0;
  let originalRecentGames = [];
  let originalPerfectMap = new Map();
  let originalFollowedMap = new Map();
  let viewLoaderData = null;
  let activeTab = 'all';
  let tabTotals = {};
  let visibleTotal = 0;
  let lastApplied = [];
  const selfAppliedArrays = new WeakSet();
  let filterApplied = false;
  let queryUnsubscribe = null;
  let abortController = new AbortController();
  let destroyed = false;
  let cacheWriteFailed = false;

  let host = null;
  let shadow = null;
  let ui = null;
  let observer = null;
  let selected = new Set();
  let mode = 'all';
  let tagStats = [];
  let tagButtons = new Map();
  let failedIds = [];
  let failedNameCount = 0;
  let isLoadingTags = false;
  let loadingPromise = null;
  let pendingTagLoad = false;
  let needsViewRefresh = false;
  let routeTimer = null;
  let lastRouteHref = '';
  let lastMatched = 0;
  let tabSettlingUntil = 0;
  let lastReconcileAttempt = 0;
  let verifyUntil = 0;
  let navigationEventsAttached = false;
  let mountScheduled = false;
  let refreshScheduled = false;

  // 愿望单模式使用独立的查询引用、原始列表和刷新节奏，避免影响游戏库模式。
  let wishlistQueryRef = null;
  let wishlistOriginalData = null;
  let wishlistOriginalItems = [];
  let wishlistRefreshScheduled = false;
  let wishlistLastCacheSave = 0;
  let apiRateLimitUntil = 0;
  let apiRateLimitLevel = 0;
  let wishlistApplyingOwnWrite = false;
  let wishlistLastOwnWriteAt = 0;
  let wishlistActiveNativeHash = '';
  const wishlistNativeBaselines = new Map();
  const wishlistSelfApplied = new WeakSet();

  let cache = loadCache();

  function pickLocale() {
    try {
      const fromSteam = pageWindow.Config && pageWindow.Config.LANGUAGE;
      if (typeof fromSteam === 'string' && /^[a-z0-9_]+$/i.test(fromSteam)) {
        return fromSteam;
      }
    } catch (_) {
      // 使用默认值。
    }
    return navigator.language.toLowerCase().startsWith('zh') ? 'schinese' : 'english';
  }

  function pickCountryCode() {
    try {
      const code = pageWindow.UserConfig && pageWindow.UserConfig.country_code;
      if (typeof code === 'string' && /^[A-Za-z]{2}$/.test(code)) {
        return code.toUpperCase();
      }
    } catch (_) {
      // 使用默认值。
    }
    return 'CN';
  }

  function emptyCache() {
    return {
      version: CACHE_VERSION,
      locale,
      savedAt: 0,
      apps: {},
      names: {},
    };
  }

  function loadCache() {
    try {
      const raw = pageWindow.localStorage.getItem(cacheKey);
      if (!raw) return emptyCache();
      const parsed = JSON.parse(raw);
      const valid =
        parsed &&
        parsed.version === CACHE_VERSION &&
        parsed.locale === locale &&
        parsed.apps &&
        typeof parsed.apps === 'object' &&
        !Array.isArray(parsed.apps) &&
        parsed.names &&
        typeof parsed.names === 'object' &&
        !Array.isArray(parsed.names);
      return valid ? parsed : emptyCache();
    } catch (_) {
      return emptyCache();
    }
  }

  function saveCache() {
    if (destroyed) return;
    try {
      cache.savedAt = Date.now();
      pageWindow.localStorage.setItem(cacheKey, JSON.stringify(cache));
      cacheWriteFailed = false;
    } catch (error) {
      if (!cacheWriteFailed) {
        cacheWriteFailed = true;
        console.warn('[Steam 标签筛选] 本地缓存写入失败，本次筛选仍可正常使用。', error);
      }
    }
  }

  function isQueryClient(value) {
    return (
      value &&
      (typeof value === 'object' || typeof value === 'function') &&
      typeof value.getQueryCache === 'function' &&
      typeof value.setQueryData === 'function' &&
      typeof value.getQueryData === 'function'
    );
  }

  // Steam 没有把游戏数组暴露在全局变量里，QueryClient 保存在 React 上下文中。
  // 这里只读取它的公开方法（getQueryCache / setQueryData），不依赖混淆后的类名。
  function findQueryClient() {
    const ssr = pageWindow.SSR;
    const root = ssr && ssr.reactRoot && (ssr.reactRoot._internalRoot || ssr.reactRoot);
    const start = root && (root.current || root);
    if (!start) return null;

    const stack = [start];
    const seenFibers = new Set();

    while (stack.length) {
      const fiber = stack.pop();
      if (!fiber || seenFibers.has(fiber)) continue;
      seenFibers.add(fiber);
      if (fiber.sibling) stack.push(fiber.sibling);
      if (fiber.child) stack.push(fiber.child);

      const direct = [
        fiber.memoizedProps && fiber.memoizedProps.value,
        fiber.memoizedState,
        fiber.memoizedState && fiber.memoizedState.memoizedState,
      ];
      for (const value of direct) {
        if (isQueryClient(value)) return value;
        if (value && Array.isArray(value.deps) && isQueryClient(value.deps[0])) {
          return value.deps[0];
        }
      }

      let hook = fiber.memoizedState;
      let guard = 0;
      while (hook && typeof hook === 'object' && guard++ < 100) {
        const values = [hook.memoizedState, hook.deps && hook.deps[0]];
        if (hook.memoizedState && typeof hook.memoizedState === 'object') {
          values.push(
            hook.memoizedState.deps && hook.memoizedState.deps[0],
            hook.memoizedState.current
          );
        }
        if (Array.isArray(hook.memoizedState)) {
          for (let i = 0; i < Math.min(hook.memoizedState.length, 8); i++) {
            values.push(hook.memoizedState[i]);
          }
        }
        for (const value of values) {
          if (isQueryClient(value)) return value;
        }
        hook = hook.next;
      }
    }
    return null;
  }

  // 从当前页面的路由数据中识别正在查看的 SteamID64。
  // loaderData[0] 可能属于登录账号自身，因此优先读取带 bOwnProfile / listData 的页面数据。
  function detectViewedSteamId() {
    const loaderData = pageWindow.SSR && pageWindow.SSR.loaderData;
    if (Array.isArray(loaderData)) {
      for (let index = loaderData.length - 1; index >= 0; index--) {
        let data = loaderData[index];
        if (typeof data === 'string') {
          try {
            data = JSON.parse(data);
          } catch (_) {
            continue;
          }
        }
        if (
          data &&
          typeof data === 'object' &&
          ('bOwnProfile' in data || data.listData) &&
          /^\d{17}$/.test(String(data.steamid || ''))
        ) {
          return String(data.steamid);
        }
      }
    }
    const fromPath = pageWindow.location.pathname.match(/^\/profiles\/(\d{17})\/games(?:\/|$)/);
    return fromPath ? fromPath[1] : null;
  }

  function findOwnedQuery(client) {
    const queries = client
      .getQueryCache()
      .getAll()
      .filter((query) => {
        const key = query.queryKey;
        return (
          Array.isArray(key) &&
          key[0] === 'OwnedGames' &&
          /^\d{17}$/.test(String(key[1])) &&
          query.state &&
          Array.isArray(query.state.data) &&
          query.state.data.length > 0
        );
      });
    // 已识别出页面所属用户时只接受该用户的数据，避免误用登录账号自己的缓存。
    if (viewedSteamId) {
      return queries.find((query) => String(query.queryKey[1]) === viewedSteamId) || null;
    }
    return queries[0] || null;
  }

  async function waitForOwnedGames(timeoutMs = 60000) {
    const started = Date.now();
    while (!destroyed && Date.now() - started < timeoutMs) {
      if (!viewedSteamId) viewedSteamId = detectViewedSteamId();
      const client = findQueryClient();
      if (client) {
        const query = findOwnedQuery(client);
        if (query) {
          queryClient = client;
          queryKey = query.queryKey.slice();
          ownedQuery = query;
          originalGames = query.state.data;
          originalVisibleGames = originalGames.filter((game) => game && game.img_icon_url);
          ownedVisibleTotal = originalVisibleGames.length;
          lastApplied = originalGames;
          // 页签切换时即使筛选结果内容相同，也需要让 React Query 通知订阅者重新渲染。
          if (typeof query.setOptions === 'function') query.setOptions({ structuralSharing: false });
          return true;
        }
      }
      await sleep(400);
    }
    return false;
  }

  function readTabFromLocation() {
    const raw = new URLSearchParams(pageWindow.location.search).get('tab');
    if (raw === 'all') return 'all';
    if (raw === 'completed' || raw === 'perfect') return 'perfect';
    if (raw === 'followed') return 'followed';
    // 最近玩过是 Steam 的默认页签。
    return 'recent';
  }

  function normalizeLoaderEntry(entry) {
    if (!entry) return null;
    if (typeof entry === 'string') {
      try {
        return JSON.parse(entry);
      } catch (_) {
        return null;
      }
    }
    return typeof entry === 'object' ? entry : null;
  }

  function findViewLoaderData() {
    const ssr = pageWindow.SSR;
    const reactRoot = ssr && ssr.reactRoot && (ssr.reactRoot._internalRoot || ssr.reactRoot);
    const startFiber = reactRoot && (reactRoot.current || reactRoot);

    // H()/useLoaderData() 读取的是 LoaderContext Provider 的 value.loaderData，
    // 它与根元素 props.loaderData 并非同一个对象；修改前者才能影响页签数据。
    if (startFiber) {
      const stack = [startFiber];
      const seenFibers = new Set();
      let visited = 0;
      while (stack.length && visited++ < 30000) {
        const fiber = stack.pop();
        if (!fiber || seenFibers.has(fiber)) continue;
        seenFibers.add(fiber);
        const value = fiber.memoizedProps && fiber.memoizedProps.value;
        const data = value && value.loaderData;
        if (data && data.listData && (!viewedSteamId || String(data.steamid) === viewedSteamId)) {
          return data;
        }
        if (fiber.child) stack.push(fiber.child);
        if (fiber.sibling) stack.push(fiber.sibling);
      }
    }

    const rootLoaderData = startFiber && startFiber.memoizedState && startFiber.memoizedState.element &&
      startFiber.memoizedState.element.props && startFiber.memoizedState.element.props.loaderData;
    let entries = Array.isArray(rootLoaderData) ? rootLoaderData : null;
    if (!entries && ssr && Array.isArray(ssr.loaderData)) entries = ssr.loaderData;
    if (Array.isArray(entries)) {
      for (let index = entries.length - 1; index >= 0; index--) {
        const data = normalizeLoaderEntry(entries[index]);
        if (data && data.listData && ('bOwnProfile' in data || data.steamid)) return data;
      }
    }
    return null;
  }

  function hydrateLoaderBaselines() {
    viewLoaderData = findViewLoaderData();
    const list = viewLoaderData && viewLoaderData.listData;
    originalRecentGames = list && Array.isArray(list.rgRecentlyPlayedGames)
      ? list.rgRecentlyPlayedGames
      : [];
    originalPerfectMap = list && list.mapPerfectUnownedGames instanceof Map
      ? list.mapPerfectUnownedGames
      : new Map();
    originalFollowedMap = list && list.mapFollowedUnownedGames instanceof Map
      ? list.mapFollowedUnownedGames
      : new Map();
  }

  function refreshViewLoaderData() {
    const current = findViewLoaderData();
    if (current) viewLoaderData = current;
    return viewLoaderData;
  }

  function restoreStaticSources() {
    const list = viewLoaderData && viewLoaderData.listData;
    if (!list) return;
    list.rgRecentlyPlayedGames = originalRecentGames;
    list.mapPerfectUnownedGames = originalPerfectMap;
    list.mapFollowedUnownedGames = originalFollowedMap;
  }

  function captureTabTotals() {
    const totals = {};
    const anchors = document.querySelectorAll('#CommunityTemplate a[href*="tab="]');
    for (const anchor of anchors) {
      let tab;
      try {
        const raw = new URL(anchor.href, pageWindow.location.href).searchParams.get('tab');
        if (raw === 'all' || raw === 'recent' || raw === 'followed') tab = raw;
        else if (raw === 'completed' || raw === 'perfect') tab = 'perfect';
      } catch (_) {
        continue;
      }
      if (!tab || totals[tab] !== undefined) continue;
      const match = (anchor.textContent || '').match(/[\(（]([^\)）]+)[\)）]/);
      if (!match) continue;
      const digits = match[1].replace(/[^\d]/g, '');
      if (digits) totals[tab] = Number(digits);
    }
    tabTotals = totals;
  }

  function readActiveNativeCount() {
    const root = document.querySelector('#CommunityTemplate');
    if (!root) return null;
    for (const anchor of root.querySelectorAll('a[href*="tab="]')) {
      let tab;
      try {
        const raw = new URL(anchor.href, pageWindow.location.href).searchParams.get('tab');
        if (raw === 'all' || raw === 'recent' || raw === 'followed') tab = raw;
        else if (raw === 'completed' || raw === 'perfect') tab = 'perfect';
      } catch (_) {
        continue;
      }
      if (tab !== activeTab) continue;
      const match = (anchor.textContent || '').match(/[\(（]([^\)）]+)[\)）]/);
      if (!match) return null;
      const digits = match[1].replace(/[^\d]/g, '');
      return digits ? Number(digits) : null;
    }
    return null;
  }

  function getAuxQuery(name) {
    if (!queryClient) return null;
    if (name === 'AchievementGroupsProgress' && achievementQueryRef) return achievementQueryRef;
    if (name === 'FollowedGamesList' && followedQueryRef) return followedQueryRef;
    // 辅助查询首次出现时只查找一次；React Query 更新状态不会替换 Query 实例。
    const found = queryClient
      .getQueryCache()
      .getAll()
      .find(
        (query) =>
          Array.isArray(query.queryKey) &&
          query.queryKey[0] === name &&
          (!viewedSteamId || String(query.queryKey[1]) === viewedSteamId)
      ) || null;
    if (found && name === 'AchievementGroupsProgress') achievementQueryRef = found;
    if (found && name === 'FollowedGamesList') followedQueryRef = found;
    return found;
  }

  function getAchievementsMap() {
    const query = getAuxQuery('AchievementGroupsProgress');
    const data = query && query.state && query.state.data;
    return data && typeof data === 'object' ? data : null;
  }

  function getFollowedIds() {
    const query = getAuxQuery('FollowedGamesList');
    const data = query && query.state && query.state.data;
    return Array.isArray(data) ? data : null;
  }

  function isCompletedOwned(game, progressMap) {
    const entry = progressMap && progressMap[game.appid];
    const groups = entry && entry.groups_completed;
    return !!(groups && groups.base + groups.dlc > 0);
  }

  // 返回当前页签在未筛选状态下的真实游戏集合。
  // recent / perfect / followed 在 Steam 页面里并不等同于 OwnedGames，需要分别还原。
  function getSourceGamesForTab(tab) {
    if (tab === 'recent') return originalRecentGames;
    if (tab === 'perfect') {
      const progress = getAchievementsMap();
      const ownedCompleted = progress
        ? originalVisibleGames.filter((game) => isCompletedOwned(game, progress))
        : [];
      return ownedCompleted.concat(Array.from(originalPerfectMap.values()));
    }
    if (tab === 'followed') {
      const followedIds = getFollowedIds();
      const unowned = Array.from(originalFollowedMap.values());
      if (!Array.isArray(followedIds)) return unowned;
      const allowed = new Set(followedIds.map(Number));
      return originalVisibleGames
        .filter((game) => allowed.has(Number(game.appid)))
        .concat(unowned.filter((game) => allowed.has(Number(game.appid))));
    }
    return originalVisibleGames;
  }

  async function waitForTabDependencies(tab, timeoutMs = 15000) {
    if (tab !== 'perfect' && tab !== 'followed') return true;
    const started = Date.now();
    while (!destroyed && Date.now() - started < timeoutMs) {
      if (tab === 'perfect' && getAchievementsMap()) return true;
      if (tab === 'followed' && Array.isArray(getFollowedIds())) return true;
      await sleep(200);
    }
    return false;
  }

  function make(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
  }

  const PANEL_CSS = `
    :host { all: initial; display: block; }
    *, *::before, *::after { box-sizing: border-box; }
    [hidden] { display: none !important; }
    .stf {
      margin: 12px 0 10px;
      overflow: hidden;
      color: #c7d5e0;
      background: linear-gradient(135deg, #1b2b3e 0%, #17283a 55%, #142334 100%);
      border: 1px solid rgba(102, 192, 244, .28);
      border-radius: 6px;
      box-shadow: 0 5px 20px rgba(0, 0, 0, .28);
      font: 13px/1.45 "Motiva Sans", "Microsoft YaHei UI", "Microsoft YaHei", Arial, sans-serif;
      text-align: left;
      letter-spacing: normal;
    }
    .stf-top {
      display: flex;
      align-items: center;
      gap: 9px;
      min-height: 44px;
      padding: 9px 15px;
      background: rgba(0, 0, 0, .16);
      border-bottom: 1px solid rgba(102, 192, 244, .14);
    }
    .stf-title {
      display: inline-flex;
      align-items: center;
      gap: 8px;
      color: #ffffff;
      font-size: 15px;
      font-weight: 700;
      letter-spacing: .2px;
      white-space: nowrap;
    }
    .stf-title svg { color: #66c0f4; flex: none; }
    .stf-count {
      margin-left: auto;
      color: #66c0f4;
      font-size: 13px;
      font-weight: 600;
      font-variant-numeric: tabular-nums;
      white-space: nowrap;
    }
    .stf-toggle {
      margin-left: 2px;
      padding: 4px 7px;
      color: #8ba9be;
      background: transparent;
      border: 0;
      border-radius: 3px;
      font: inherit;
      font-size: 12px;
      cursor: pointer;
    }
    .stf-toggle:hover { color: #ffffff; background: rgba(102, 192, 244, .12); }
    .stf-toggle:focus-visible, .stf button:focus-visible, .stf input:focus-visible {
      outline: 2px solid #66c0f4;
      outline-offset: 1px;
    }
    .stf-body { padding: 12px 15px 12px; }
    .stf-controls {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 8px;
      margin-bottom: 10px;
    }
    .stf-modes {
      display: inline-flex;
      flex: none;
      overflow: hidden;
      background: #10202e;
      border: 1px solid #2b4961;
      border-radius: 4px;
    }
    .stf-mode {
      padding: 6px 11px;
      color: #8eafc4;
      background: transparent;
      border: 0;
      font: inherit;
      font-size: 12px;
      line-height: 18px;
      cursor: pointer;
    }
    .stf-mode + .stf-mode { border-left: 1px solid #2b4961; }
    .stf-mode:hover { color: #ffffff; }
    .stf-mode[aria-pressed="true"] {
      color: #ffffff;
      font-weight: 700;
      background: linear-gradient(180deg, #259be0 0%, #167bb5 100%);
    }
    .stf-search { position: relative; flex: 1 1 160px; min-width: 125px; }
    .stf-search input {
      display: block;
      width: 100%;
      height: 32px;
      padding: 5px 27px 5px 10px;
      color: #dfeaf1;
      caret-color: #66c0f4;
      background: #0f1d2a;
      border: 1px solid #314e66;
      border-radius: 4px;
      outline: none;
      font: inherit;
      font-size: 12px;
    }
    .stf-search input::placeholder { color: #718a9d; opacity: 1; }
    .stf-search input:focus { border-color: #66c0f4; box-shadow: 0 0 0 1px rgba(102, 192, 244, .25); }
    .stf-search::after {
      content: "";
      position: absolute;
      top: 9px;
      right: 10px;
      width: 9px;
      height: 9px;
      border: 1.5px solid #758fa2;
      border-radius: 50%;
      pointer-events: none;
    }
    .stf-search::before {
      content: "";
      position: absolute;
      top: 19px;
      right: 8px;
      width: 6px;
      height: 1.5px;
      background: #758fa2;
      transform: rotate(45deg);
      pointer-events: none;
      z-index: 1;
    }
    .stf-clear {
      height: 32px;
      padding: 0 10px;
      color: #bfd3e2;
      background: #183247;
      border: 1px solid #35556f;
      border-radius: 4px;
      font: inherit;
      font-size: 12px;
      cursor: pointer;
    }
    .stf-clear:hover:not(:disabled) { color: #ffffff; border-color: #66c0f4; }
    .stf-clear:disabled { opacity: .38; cursor: default; }
    .stf-progress {
      height: 4px;
      margin: 2px 0 10px;
      overflow: hidden;
      background: #0c1924;
      border-radius: 2px;
    }
    .stf-progress > i {
      display: block;
      width: 0;
      height: 100%;
      background: linear-gradient(90deg, #1a9fff, #66c0f4);
      border-radius: inherit;
      transition: width .2s ease;
    }
    .stf-status-row {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      justify-content: space-between;
      gap: 4px 10px;
      min-height: 18px;
      margin-bottom: 8px;
      color: #8ba6b9;
      font-size: 12px;
    }
    .stf-status { min-width: 0; }
    .stf-status.warn { color: #e7c57a; }
    .stf-status.error { color: #ff9292; }
    .stf-linkbtn {
      padding: 1px 3px;
      color: #66c0f4;
      background: transparent;
      border: 0;
      font: inherit;
      font-size: 12px;
      text-decoration: underline;
      text-underline-offset: 2px;
      cursor: pointer;
    }
    .stf-linkbtn:hover { color: #ffffff; }
    .stf-tags {
      display: flex;
      flex-wrap: wrap;
      align-content: flex-start;
      gap: 6px;
      max-height: 176px;
      overflow-y: auto;
      padding: 2px 6px 3px 2px;
      scrollbar-width: thin;
      scrollbar-color: #31536c #10202d;
    }
    .stf-tags::-webkit-scrollbar { width: 8px; }
    .stf-tags::-webkit-scrollbar-track { background: #10202d; border-radius: 4px; }
    .stf-tags::-webkit-scrollbar-thumb { background: #31536c; border-radius: 4px; }
    .stf-tag {
      display: inline-flex;
      align-items: center;
      gap: 5px;
      padding: 4px 8px;
      color: #aac4d7;
      background: #172e42;
      border: 1px solid #34536b;
      border-radius: 3px;
      font: inherit;
      font-size: 12px;
      line-height: 17px;
      white-space: nowrap;
      cursor: pointer;
      transition: border-color .1s ease, background .1s ease, color .1s ease;
    }
    .stf-tag:hover { color: #ffffff; background: #1d3b53; border-color: #66c0f4; }
    .stf-tag[aria-pressed="true"] {
      color: #071c2b;
      font-weight: 700;
      background: linear-gradient(180deg, #6cc7fa 0%, #3ca8e7 100%);
      border-color: #8ed6ff;
      box-shadow: 0 0 10px rgba(26, 159, 255, .18);
    }
    .stf-tag .num {
      color: #7596ad;
      font-size: 11px;
      font-weight: 400;
      font-variant-numeric: tabular-nums;
    }
    .stf-tag[aria-pressed="true"] .num { color: #174766; font-weight: 600; }
    .stf-empty {
      padding: 16px 8px;
      color: #7892a5;
      font-size: 12px;
      text-align: center;
    }
    .stf-footer {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 10px;
      margin-top: 10px;
      color: #7692a6;
      font-size: 12px;
    }
    .stf-selection {
      flex: 1 1 auto;
      min-width: 0;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
    .stf-hint { flex: none; color: #59788e; white-space: nowrap; }
    @media (max-width: 640px) {
      .stf-top { padding: 9px 11px; }
      .stf-body { padding: 10px 11px; }
      .stf-hint { display: none; }
      .stf-count { font-size: 12px; }
    }
  `;

  const TAG_ICON =
    '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20.59 13.41 11 3.83V3H4v7l9.59 9.59a2 2 0 0 0 2.82 0l4.18-4.18a2 2 0 0 0 0-2.82Z"/><circle cx="7.5" cy="6.5" r="1.4" fill="currentColor" stroke="none"/></svg>';

  function createUI() {
    host = document.createElement('div');
    host.id = HOST_ID;
    shadow = host.attachShadow({ mode: 'open' });

    const style = document.createElement('style');
    style.textContent = PANEL_CSS;
    shadow.appendChild(style);

    const panel = make('div', 'stf');
    const panelTitle = isWishlistMode ? '按标签筛选愿望单' : '按标签筛选游戏';
    panel.innerHTML = `
      <div class="stf-top">
        <div class="stf-title">${TAG_ICON}<span>${panelTitle}</span></div>
        <div class="stf-count" id="count" aria-live="polite"></div>
        <button type="button" class="stf-toggle" id="toggle" aria-expanded="false" title="收起或展开筛选面板">展开</button>
      </div>
      <div class="stf-body" id="body" hidden>
        <div class="stf-controls">
          <div class="stf-modes" role="group" aria-label="多标签匹配方式">
            <button type="button" class="stf-mode" id="modeAll" aria-pressed="true" title="必须同时拥有全部已选标签">同时包含</button>
            <button type="button" class="stf-mode" id="modeAny" aria-pressed="false" title="拥有任意一个已选标签即可">任一匹配</button>
          </div>
          <div class="stf-search">
            <input id="tagSearch" type="search" placeholder="搜索标签…" autocomplete="off" spellcheck="false" aria-label="搜索标签">
          </div>
          <button type="button" class="stf-clear" id="clear" disabled>清空已选</button>
        </div>
        <div class="stf-progress" id="progressWrap" hidden><i id="progressBar"></i></div>
        <div class="stf-status-row">
          <span class="stf-status" id="status" role="status" aria-live="polite">正在准备…</span>
          <button type="button" class="stf-linkbtn" id="retry" hidden>重试失败项</button>
        </div>
        <div class="stf-tags" id="tags" role="group" aria-label="Steam 游戏标签"></div>
        <div class="stf-empty" id="empty" hidden>没有匹配的标签</div>
        <div class="stf-footer">
          <span class="stf-selection" id="selection">未选择标签，显示全部游戏</span>
          <span class="stf-hint">标签按拥有该标签的游戏数排序</span>
        </div>
      </div>
    `;
    shadow.appendChild(panel);

    ui = {
      count: shadow.getElementById('count'),
      toggle: shadow.getElementById('toggle'),
      body: shadow.getElementById('body'),
      modeAll: shadow.getElementById('modeAll'),
      modeAny: shadow.getElementById('modeAny'),
      search: shadow.getElementById('tagSearch'),
      clear: shadow.getElementById('clear'),
      progressWrap: shadow.getElementById('progressWrap'),
      progressBar: shadow.getElementById('progressBar'),
      status: shadow.getElementById('status'),
      retry: shadow.getElementById('retry'),
      tags: shadow.getElementById('tags'),
      empty: shadow.getElementById('empty'),
      selection: shadow.getElementById('selection'),
    };

    ui.toggle.addEventListener('click', () => {
      const collapsed = ui.body.hidden;
      setCollapsed(!collapsed);
    });
    ui.modeAll.addEventListener('click', () => setMode('all'));
    ui.modeAny.addEventListener('click', () => setMode('any'));
    ui.search.addEventListener('input', applyTagSearch);
    ui.clear.addEventListener('click', clearSelection);
    ui.retry.addEventListener('click', () => {
      loadTags().catch((error) => showLoadError(error));
    });

    ui.count.textContent = `显示 ${formatNumber(visibleTotal)} / ${formatNumber(visibleTotal)}`;
    mountUI();
    observer = new MutationObserver(() => {
      // 大多数变更来自游戏卡片的虚拟滚动；面板仍在文档中时不做任何调度。
      if (host && !host.isConnected) scheduleMount();
    });
    observer.observe(document.body, { childList: true, subtree: true });
  }

  function scheduleMount() {
    if (mountScheduled || destroyed) return;
    mountScheduled = true;
    const run = () => {
      mountScheduled = false;
      if (!destroyed && host && !host.isConnected) mountUI();
    };
    if (typeof requestAnimationFrame === 'function') requestAnimationFrame(run);
    else setTimeout(run, 50);
  }

  function findNativeSearchInput() {
    const root = document.querySelector('#CommunityTemplate');
    if (!root) return null;
    const inputs = root.querySelectorAll('input:not([type])');
    for (const input of inputs) {
      if (input.id !== HOST_ID && !input.closest(`#${HOST_ID}`)) return input;
    }
    return null;
  }

  function mountUI() {
    if (!host) return;
    if (isWishlistMode) {
      mountWishlistUI();
      return;
    }
    const root = document.querySelector('#CommunityTemplate');
    // 四个游戏页签共有的结构锚点：页签栏下方的 #tabs_baseline。
    // recent 页没有统计栏和搜索栏，不能再用原生搜索框作为锚点。
    const tabsBaseline = root && root.querySelector('#tabs_baseline');
    if (tabsBaseline && tabsBaseline.parentNode) {
      const container = tabsBaseline.parentNode;
      if (host.parentNode !== container || host.previousElementSibling !== tabsBaseline) {
        container.insertBefore(host, tabsBaseline.nextSibling);
      }
      return;
    }
    const nativeInput = findNativeSearchInput();
    const toolbar = nativeInput && nativeInput.closest('.Panel');
    if (toolbar && toolbar.parentNode) {
      toolbar.parentNode.insertBefore(host, toolbar);
      return;
    }
    // 找不到已知锚点时追加到页面内容末尾，避免跑到页头破坏整体排版。
    if (root && host.parentNode !== root) root.appendChild(host);
  }

  function findWishlistToolbar() {
    const root = document.querySelector('#StoreTemplate');
    if (!root) return null;
    for (const input of root.querySelectorAll('input')) {
      if (input.type !== 'text' && input.type !== 'search') continue;
      const toolbar = input.closest('.Panel');
      if (!toolbar) continue;
      const row = toolbar.parentElement;
      // 原生愿望单的标题、导出、搜索/排序工具栏同属主内容区的一个直接子级。
      if (row && row.parentElement && row.parentElement.tagName === 'SECTION') return toolbar;
    }
    return null;
  }

  function mountWishlistUI() {
    if (!host || destroyed) return;
    const toolbar = findWishlistToolbar();
    if (!toolbar || !toolbar.parentElement) {
      // React 重排的短暂间隙不挂到页头等待，稍后重试放回愿望单标题下方。
      if (!host.isConnected) setTimeout(() => { if (!destroyed) mountWishlistUI(); }, 250);
      return;
    }
    const container = toolbar.parentElement;
    if (host.parentNode !== container || host.nextElementSibling !== toolbar) {
      container.insertBefore(host, toolbar);
    }
    host.style.cssText = 'display:block';
  }

  function setCollapsed(collapsed) {
    if (!ui) return;
    ui.body.hidden = collapsed;
    ui.toggle.textContent = collapsed ? '展开' : '收起';
    ui.toggle.setAttribute('aria-expanded', String(!collapsed));
  }

  function formatNumber(value) {
    try {
      return Number(value).toLocaleString('zh-CN');
    } catch (_) {
      return String(value);
    }
  }

  function setStatus(text, kind) {
    if (!ui) return;
    ui.status.textContent = text;
    ui.status.className = 'stf-status' + (kind ? ' ' + kind : '');
  }

  function setProgress(done, total) {
    if (!ui) return;
    ui.progressWrap.hidden = false;
    const percent = total > 0 ? Math.max(0, Math.min(100, (done / total) * 100)) : 0;
    ui.progressBar.style.width = percent.toFixed(1) + '%';
  }

  function updateCount(matched) {
    lastMatched = matched;
    if (!ui) return;
    ui.count.textContent = `显示 ${formatNumber(matched)} / ${formatNumber(visibleTotal)}`;
  }

  function applyActiveFilter() {
    if (isWishlistMode) applyWishlistFilter();
    else applyFilter();
  }

  function clearSelection() {
    if (!selected.size) return;
    selected.clear();
    for (const [id, button] of tagButtons) {
      button.setAttribute('aria-pressed', 'false');
    }
    updateSelectionUI();
    applyActiveFilter();
  }

  function setMode(nextMode) {
    if (nextMode !== 'all' && nextMode !== 'any') return;
    mode = nextMode;
    if (!ui) return;
    ui.modeAll.setAttribute('aria-pressed', String(mode === 'all'));
    ui.modeAny.setAttribute('aria-pressed', String(mode === 'any'));
    updateSelectionUI();
    if (selected.size) applyActiveFilter();
  }

  function toggleTag(id) {
    if (selected.has(id)) selected.delete(id);
    else selected.add(id);
    const button = tagButtons.get(id);
    if (button) button.setAttribute('aria-pressed', String(selected.has(id)));
    updateSelectionUI();
    applyActiveFilter();
  }

  function tagName(id) {
    return cache.names[String(id)] || `标签 #${id}`;
  }

  function updateSelectionUI() {
    if (!ui) return;
    ui.clear.disabled = selected.size === 0;
    if (!selected.size) {
      ui.selection.textContent = isWishlistMode ? '未选择标签，显示全部愿望单' : '未选择标签，显示全部游戏';
      ui.selection.title = '';
      return;
    }
    const names = Array.from(selected)
      .map(tagName)
      .sort((a, b) => a.localeCompare(b, 'zh-CN'));
    const prefix =
      mode === 'all'
        ? `已选 ${names.length} 个（全部包含）：`
        : `已选 ${names.length} 个（任一匹配）：`;
    ui.selection.textContent = prefix + names.join('、');
    ui.selection.title = prefix + names.join('、');
  }

  function applyTagSearch() {
    if (!ui) return;
    if (!tagButtons.size) {
      ui.empty.textContent = '暂无标签数据';
      ui.empty.hidden = false;
      return;
    }
    const query = ui.search.value.trim().toLowerCase();
    let shown = 0;
    for (const button of tagButtons.values()) {
      const match = !query || button.dataset.search.includes(query);
      button.hidden = !match;
      if (match) shown++;
    }
    ui.empty.textContent = '没有匹配的标签';
    ui.empty.hidden = shown !== 0;
  }

  function rebuildTags() {
    if (!ui || !queryClient) return;
    const frequencies = new Map();
    const seenApps = new Set();
    const source = isWishlistMode ? wishlistOriginalItems : getSourceGamesForTab(activeTab);
    for (const game of source) {
      if (!game) continue;
      const appid = Number(game.appid);
      if (!Number.isFinite(appid) || seenApps.has(appid)) continue;
      seenApps.add(appid);
      const tagIds = cache.apps[String(appid)];
      if (!Array.isArray(tagIds)) continue;
      const unique = new Set(tagIds);
      for (const id of unique) {
        frequencies.set(id, (frequencies.get(id) || 0) + 1);
      }
    }

    tagStats = Array.from(frequencies, ([id, count]) => ({
      id,
      count,
      name: tagName(id),
    })).sort((a, b) => b.count - a.count || a.name.localeCompare(b.name, 'zh-CN') || a.id - b.id);

    tagButtons = new Map();
    const fragment = document.createDocumentFragment();
    for (const stat of tagStats) {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'stf-tag';
      button.dataset.tagId = String(stat.id);
      button.dataset.search = stat.name.toLowerCase();
      button.setAttribute('aria-pressed', String(selected.has(stat.id)));
      button.title = `拥有「${stat.name}」标签的游戏：${formatNumber(stat.count)} 个`;
      const label = make('span', 'name', stat.name);
      const count = make('span', 'num', formatNumber(stat.count));
      button.append(label, count);
      button.addEventListener('click', () => toggleTag(stat.id));
      fragment.appendChild(button);
      tagButtons.set(stat.id, button);
    }
    ui.tags.replaceChildren(fragment);
    if (!tagStats.length) {
      ui.empty.textContent = '暂无标签数据';
      ui.empty.hidden = false;
    } else {
      ui.empty.textContent = '没有匹配的标签';
      applyTagSearch();
    }
    updateSelectionUI();
  }

  function matchesSelected(game, selectedIds) {
    if (!game) return false;
    const tagIds = cache.apps[String(game.appid)];
    if (!Array.isArray(tagIds)) return false;
    if (mode === 'all') return selectedIds.every((id) => tagIds.includes(id));
    return selectedIds.some((id) => tagIds.includes(id));
  }

  function applyFilter() {
    if (!queryClient || !queryKey || destroyed) return;

    // 每次先恢复 Steam 页面的初始数据，再按当前页签写入筛选结果。
    // OwnedGames 同时是 perfect / followed 页签的数据来源，因此非 all 页也会同步更新它，
    // 借此触发 React 重新渲染，并让页签上的原生数量与筛选结果保持一致。
    restoreStaticSources();
    const filterActive = selected.size > 0;
    const selectedIds = Array.from(selected);
    const matches = (game) => matchesSelected(game, selectedIds);
    let nextOwned = originalGames;
    let matched = visibleTotal;

    try {
      if (activeTab === 'all') {
        if (filterActive) {
          nextOwned = originalVisibleGames.filter(matches);
          matched = nextOwned.length;
        }
      } else if (activeTab === 'recent') {
        let nextRecent = originalRecentGames;
        if (filterActive) {
          nextRecent = originalRecentGames.filter(matches);
          nextOwned = originalVisibleGames.filter(matches);
          matched = nextRecent.length;
        }
        if (viewLoaderData && viewLoaderData.listData) {
          viewLoaderData.listData.rgRecentlyPlayedGames = nextRecent;
        }
      } else if (activeTab === 'perfect') {
        if (filterActive) {
          const nextMap = new Map();
          for (const [key, game] of originalPerfectMap) {
            if (matches(game)) nextMap.set(key, game);
          }
          const progress = getAchievementsMap();
          nextOwned = originalVisibleGames.filter(matches);
          matched =
            (progress ? nextOwned.filter((game) => isCompletedOwned(game, progress)).length : 0) +
            nextMap.size;
          if (viewLoaderData && viewLoaderData.listData) {
            viewLoaderData.listData.mapPerfectUnownedGames = nextMap;
          }
        }
      } else if (activeTab === 'followed') {
        if (filterActive) {
          const followedIds = getFollowedIds();
          const nextMap = new Map();
          nextOwned = originalVisibleGames.filter(matches);
          if (Array.isArray(followedIds)) {
            const allowed = new Set(followedIds.map(Number));
            for (const [key, game] of originalFollowedMap) {
              const appid = Number(game && game.appid !== undefined ? game.appid : key);
              if (allowed.has(appid) && matches(game)) nextMap.set(key, game);
            }
            matched =
              nextOwned.filter((game) => allowed.has(Number(game.appid))).length + nextMap.size;
          } else {
            // 辅助查询尚未返回时的保守回退，查询完成后会自动重新计算。
            for (const [key, game] of originalFollowedMap) {
              if (matches(game)) nextMap.set(key, game);
            }
            matched = nextOwned.length + nextMap.size;
          }
          if (viewLoaderData && viewLoaderData.listData) {
            viewLoaderData.listData.mapFollowedUnownedGames = nextMap;
          }
        }
      }

      lastApplied = nextOwned;
      filterApplied = filterActive;
      selfAppliedArrays.add(nextOwned);
      // 观察者重渲染时可能重置查询选项；每次写入前再次关闭结构共享，
      // 确保 recent/perfect/followed 改动了页面初始数据时，即使 OwnedGames 内容等价也会触发重渲染。
      const liveQuery = ownedQuery;
      if (liveQuery && typeof liveQuery.setOptions === 'function') {
        liveQuery.setOptions({ structuralSharing: false });
      }
      queryClient.setQueryData(queryKey, nextOwned);
    } catch (error) {
      console.error('[Steam 标签筛选] 更新页面游戏列表失败', error);
      setStatus('更新游戏列表失败，请刷新页面后重试', 'error');
      return;
    }
    // 原生提交可能比这里的写入晚一拍；只在这个短窗口内做轻量核对。
    verifyUntil = Math.max(verifyUntil, Date.now() + 2500);
    updateCount(matched);
  }

  function findWishlistQuery(client) {
    if (!client) return null;
    const candidates = client
      .getQueryCache()
      .getAll()
      .filter(
        (query) =>
          Array.isArray(query.queryKey) &&
          query.queryKey[0] === 'WishlistSortedFiltered' &&
          query.state &&
          query.state.data &&
          Array.isArray(query.state.data.items)
      );
    if (!candidates.length) return null;
    // 页面会为不同的 Steam 原生平台/选项/排序保留多个同名缓存项；用当前已渲染的卡片识别活跃视图。
    const visibleIds = new Set();
    const visibleOrder = [];
    for (const anchor of document.querySelectorAll('#StoreTemplate a[href*="/app/"]')) {
      const rect = anchor.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) continue;
      const match = anchor.href.match(/\/app\/(\d+)/);
      const appid = match && Number(match[1]);
      if (appid && !visibleIds.has(appid)) {
        visibleIds.add(appid);
        visibleOrder.push(appid);
      }
    }
    if (visibleOrder.length) {
      const firstVisible = visibleOrder[0];
      let best = null;
      let bestIndex = Infinity;
      for (const query of candidates) {
        const index = query.state.data.items.slice(0, 3).findIndex((item) => item && Number(item.appid) === firstVisible);
        if (index >= 0 && index < bestIndex) {
          best = query;
          bestIndex = index;
        }
      }
      return best;
    }
    return candidates.length === 1 ? candidates[0] : null;
  }

  async function waitForWishlistQuery(timeoutMs = 30000) {
    const started = Date.now();
    while (!destroyed && Date.now() - started < timeoutMs) {
      const client = findQueryClient();
      const query = findWishlistQuery(client);
      if (client && query) return { client, query };
      await sleep(150);
    }
    return null;
  }

  // 在页面主世界查找真正的活跃 QueryClient 并写入筛选后的视图。
  // 该函数会被序列化到页面脚本中，不能引用外部变量。
  function wishlistPageBridge() {
    const key = '__steamTagFilterWishlistBridgeV1';
    if (window[key]) return;
    const isClient = (value) =>
      value &&
      (typeof value === 'object' || typeof value === 'function') &&
      typeof value.getQueryCache === 'function' &&
      typeof value.setQueryData === 'function';
    const findClient = () => {
      const ssr = window.SSR;
      const root = ssr && ssr.reactRoot && (ssr.reactRoot._internalRoot || ssr.reactRoot);
      const start = root && (root.current || root);
      if (!start) return null;
      const stack = [start];
      const seen = new Set();
      while (stack.length) {
        const fiber = stack.pop();
        if (!fiber || seen.has(fiber)) continue;
        seen.add(fiber);
        if (fiber.sibling) stack.push(fiber.sibling);
        if (fiber.child) stack.push(fiber.child);
        const direct = [
          fiber.memoizedProps && fiber.memoizedProps.value,
          fiber.memoizedState,
          fiber.memoizedState && fiber.memoizedState.memoizedState,
        ];
        for (const value of direct) {
          if (isClient(value)) return value;
          if (value && Array.isArray(value.deps) && isClient(value.deps[0])) return value.deps[0];
        }
        let hook = fiber.memoizedState;
        let guard = 0;
        while (hook && typeof hook === 'object' && guard++ < 100) {
          const values = [hook.memoizedState, hook.deps && hook.deps[0]];
          if (hook.memoizedState && typeof hook.memoizedState === 'object') {
            values.push(hook.memoizedState.deps && hook.memoizedState.deps[0], hook.memoizedState.current);
          }
          if (Array.isArray(hook.memoizedState)) {
            for (let i = 0; i < Math.min(hook.memoizedState.length, 8); i++) values.push(hook.memoizedState[i]);
          }
          for (const value of values) if (isClient(value)) return value;
          hook = hook.next;
        }
      }
      return null;
    };
    const findQuery = (client, preferredHash, requireRendered = false) => {
      const matches = client
        .getQueryCache()
        .getAll()
        .filter(
          (query) =>
            Array.isArray(query.queryKey) &&
            query.queryKey[0] === 'WishlistSortedFiltered' &&
            query.state &&
            query.state.data &&
            Array.isArray(query.state.data.items)
        );
      // 沙箱里的 React 引用与页面主世界可能不同；以页面当前真正渲染的第一张卡片为准。
      let firstRendered = 0;
      for (const anchor of document.querySelectorAll('#StoreTemplate a[href*="/app/"]')) {
        const rect = anchor.getBoundingClientRect();
        if (rect.width <= 0 || rect.height <= 0) continue;
        const rendered = anchor.href.match(/\/app\/(\d+)/);
        if (rendered) {
          firstRendered = Number(rendered[1]);
          break;
        }
      }
      if (firstRendered) {
        const renderedQuery = matches.find((query) =>
          query.state.data.items.slice(0, 3).some((item) => item && Number(item.appid) === firstRendered)
        );
        if (renderedQuery) return renderedQuery;
        if (requireRendered) return null;
      } else if (requireRendered) {
        return null;
      }
      if (preferredHash) {
        const exact = matches.find((query) => query.queryHash === preferredHash);
        if (exact) return exact;
      }
      return matches.find((query) => query.observers && query.observers.length > 0) || matches[0] || null;
    };
    window[key] = {
      version: 18,
      snapshot() {
        try {
          const client = findClient();
          const query = client && findQuery(client, '', true);
          if (!query) return JSON.stringify({ ok: false });
          return JSON.stringify({ ok: true, hash: query.queryHash, data: query.state.data });
        } catch (error) {
          return JSON.stringify({ ok: false, error: String((error && error.message) || error) });
        }
      },
      write(json, preferredHash) {
        try {
          const client = findClient();
          const query = client && findQuery(client, preferredHash);
          if (!client || !query) return JSON.stringify({ ok: false, error: '未找到活跃的愿望单查询' });
          const data = JSON.parse(json);
          if (!data || !Array.isArray(data.items)) return JSON.stringify({ ok: false, error: '筛选数据格式无效' });
          // 只写当前激活的视图；其他平台/选项/排序的原生缓存必须保持原样，才能随时切回。
          if (typeof query.setOptions === 'function') query.setOptions({ structuralSharing: false });
          client.setQueryData(query.queryKey, data);
          return JSON.stringify({ ok: true, length: data.items.length, hash: query.queryHash });
        } catch (error) {
          return JSON.stringify({ ok: false, error: String((error && error.message) || error) });
        }
      },
    };
  }

  function installWishlistPageBridge() {
    if (pageWindow[WISHLIST_BRIDGE_KEY]) return pageWindow[WISHLIST_BRIDGE_KEY];
    try {
      const script = document.createElement('script');
      script.textContent = `(${wishlistPageBridge.toString()})();`;
      // Steam 的 CSP 只允许带页面 nonce 的内联脚本；复用现有 nonce 才能进入页面主世界。
      const nonceOwner = document.querySelector('script[nonce]');
      if (nonceOwner) script.nonce = nonceOwner.nonce || nonceOwner.getAttribute('nonce') || '';
      (document.head || document.documentElement).appendChild(script);
      script.remove();
    } catch (error) {
      console.warn('[Steam 标签筛选] 安装愿望单页面桥接失败', error);
    }
    return pageWindow[WISHLIST_BRIDGE_KEY] || null;
  }

  function writeWishlistView(data) {
    const bridge = pageWindow[WISHLIST_BRIDGE_KEY];
    if (!bridge || typeof bridge.write !== 'function') return false;
    const preferredHash = wishlistQueryRef && wishlistQueryRef.queryHash;
    const result = JSON.parse(bridge.write(JSON.stringify(data), preferredHash || ''));
    if (!result.ok) throw new Error(result.error || '愿望单页面写入失败');
    return true;
  }

  function applyWishlistFilter() {
    if (!queryClient || !wishlistQueryRef || !wishlistOriginalData || destroyed) return;
    const active = selected.size > 0;
    if (!active && !filterApplied) {
      updateCount(wishlistOriginalItems.length);
      return;
    }
    try {
      let items = wishlistOriginalItems;
      if (active) {
        const selectedIds = Array.from(selected);
        items = wishlistOriginalItems.filter((item) => matchesSelected(item, selectedIds));
      }
      const nextData = active ? { ...wishlistOriginalData, items } : wishlistOriginalData;
      const liveQuery = wishlistQueryRef;
      if (active) {
        if (typeof liveQuery.setOptions === 'function') {
          liveQuery.setOptions({ structuralSharing: false });
        }
        // setQueryData 会同步发出缓存事件；记录自己写入的对象，避免误当成 Steam 的新列表。
        wishlistSelfApplied.add(nextData);
      }
      wishlistApplyingOwnWrite = true;
      try {
        if (!writeWishlistView(nextData)) queryClient.setQueryData(liveQuery.queryKey, nextData);
      } finally {
        wishlistLastOwnWriteAt = Date.now();
        wishlistApplyingOwnWrite = false;
      }
      filterApplied = active;
      updateCount(items.length);
    } catch (error) {
      console.error('[Steam 标签筛选] 更新愿望单列表失败', error);
      setStatus('更新愿望单列表失败，请刷新页面后重试', 'error');
    }
  }

  function scheduleWishlistRefresh() {
    if (wishlistRefreshScheduled || destroyed) return;
    wishlistRefreshScheduled = true;
    setTimeout(() => {
      wishlistRefreshScheduled = false;
      if (destroyed || !ui) return;
      rebuildTags();
      applyWishlistFilter();
      updateFinalStatus();
    }, 0);
  }

  function watchWishlistQuery() {
    if (!queryClient || queryUnsubscribe) return;
    queryUnsubscribe = queryClient.getQueryCache().subscribe((event) => {
      if (destroyed || !event || !event.query) return;
      // setQueryData 的通知是同步的；自己写入期间触发的缓存事件不能当成 Steam 的新列表。
      if (wishlistApplyingOwnWrite) return;
      if (Date.now() - wishlistLastOwnWriteAt < 250) return;
      const query = event.query;
      const key = query.queryKey;
      if (!Array.isArray(key) || key[0] !== 'WishlistSortedFiltered') return;
      const incoming = query.state && query.state.data;
      if (!incoming || !Array.isArray(incoming.items)) return;
      const debugState = pageWindow.__stfDebugState || (pageWindow.__stfDebugState = { events: [] });
      const debugEvent = { from: query.queryKey[3], len: incoming.items.length, activeBefore: wishlistActiveNativeHash, selected: selected.size, applied: filterApplied };
      debugState.events.push(debugEvent);
      if (debugState.events.length > 30) debugState.events.shift();
      // 原生排序/搜索是在当前可见结果上重新排列；返回的长度仍等于筛选命中数，不能把它当成全量新基准。
      if (
        filterApplied &&
        selected.size > 0 &&
        incoming.items.length === lastMatched &&
        (!wishlistActiveNativeHash || query.queryHash === wishlistActiveNativeHash)
      ) {
        // Steam 排序会切换到新的 Query 实例；记住它，后续改选或清空必须写入这个活跃实例。
        wishlistQueryRef = query;
        return;
      }
      // 忽略本脚本写入的数据；只接收 Steam 自己重新获取的完整或原生筛选后的列表。
      if (wishlistSelfApplied.has(incoming)) return;
      if (query === wishlistQueryRef && incoming === wishlistOriginalData) return;
      // 沙箱缓存的引用可能晚于页面主世界更新；以此时真正渲染的视图为准，而不是事件来自哪一份旧缓存。
      let nextData = incoming;
      let snapshotData = null;
      let snapshotHash = '';
      const liveBridge = pageWindow[WISHLIST_BRIDGE_KEY];
      if (liveBridge && typeof liveBridge.snapshot === 'function') {
        try {
          const snapshot = JSON.parse(liveBridge.snapshot());
          if (snapshot.ok && snapshot.data && Array.isArray(snapshot.data.items)) {
            snapshotData = snapshot.data;
            snapshotHash = snapshot.hash || '';
            nextData = snapshot.data;
            debugEvent.snapshot = snapshot.data.items.length;
            debugEvent.snapshotHash = snapshotHash;
            debugEvent.saved = wishlistNativeBaselines.get(snapshotHash) ? wishlistNativeBaselines.get(snapshotHash).items.length : null;
          }
        } catch (_) {
          // 快照暂不可用时退回事件携带的数据。
        }
      }
      let restoredNativeBaseline = false;
      if (snapshotHash && snapshotHash !== wishlistActiveNativeHash) {
        wishlistActiveNativeHash = snapshotHash;
        // 每个 Steam 原生筛选视图保存自己的未套用标签的基准；再次切回时缓存里可能还留着上次的标签结果。
        const savedBaseline = wishlistNativeBaselines.get(snapshotHash);
        if (savedBaseline) {
          nextData = savedBaseline;
          restoredNativeBaseline = true;
        } else {
          wishlistNativeBaselines.set(snapshotHash, nextData);
        }
      } else if (snapshotHash && !filterApplied && !restoredNativeBaseline) {
        wishlistNativeBaselines.set(snapshotHash, nextData);
      }
      if (
        filterApplied &&
        selected.size > 0 &&
        !restoredNativeBaseline &&
        ((snapshotData && snapshotData.items.length === lastMatched) || nextData.items.length === lastMatched)
      ) {
        return;
      }
      if (
        restoredNativeBaseline &&
        selected.size === 0 &&
        snapshotData &&
        snapshotData.items.length !== nextData.items.length
      ) {
        // 已清空标签后再次切回曾被改写的原生视图：立即把未筛选的原生结果还原到当前缓存。
        try {
          wishlistApplyingOwnWrite = true;
          if (!writeWishlistView(nextData)) queryClient.setQueryData(query.queryKey, nextData);
        } catch (_) {
          // 写入失败时仍更新面板基准，下一次用户操作会再次尝试。
        } finally {
          wishlistLastOwnWriteAt = Date.now();
          wishlistApplyingOwnWrite = false;
        }
        // React 正在切换原生观察者时可能错过首次写入；在新视图挂载完成后补写同一份原生基准。
        for (const delay of [150, 400]) {
          setTimeout(() => {
            if (destroyed || selected.size > 0 || wishlistActiveNativeHash !== snapshotHash) return;
            try {
              wishlistApplyingOwnWrite = true;
              if (!writeWishlistView(nextData)) queryClient.setQueryData(query.queryKey, nextData);
            } catch (_) {
              // 下次用户操作仍会再次还原。
            } finally {
              wishlistLastOwnWriteAt = Date.now();
              wishlistApplyingOwnWrite = false;
            }
          }, delay);
        }
      }
      wishlistQueryRef = query;
      wishlistOriginalData = nextData;
      wishlistOriginalItems = nextData.items;
      visibleTotal = nextData.items.length;
      if (restoredNativeBaseline && filterApplied && selected.size > 0) {
        // 快照是旧标签结果；先按还原后的原生基准算出应命中数，阻止紧随其后的迟到缓存通知误覆盖。
        lastMatched = nextData.items.filter((item) => matchesSelected(item, Array.from(selected))).length;
        debugEvent.projected = lastMatched;
      }
      debugEvent.baseline = visibleTotal;
      debugEvent.activeAfter = wishlistActiveNativeHash;
      debugState.active = wishlistActiveNativeHash;
      debugState.baselines = Array.from(wishlistNativeBaselines).map(([h, d]) => [h, d.items.length]);
      scheduleWishlistRefresh();
    });
  }

  function watchRefetch() {
    if (!queryClient || !queryKey || queryUnsubscribe) return;
    queryUnsubscribe = queryClient.getQueryCache().subscribe((event) => {
      if (destroyed || !event || !event.query) return;
      const query = event.query;
      const key = query.queryKey;
      if (query === ownedQuery) {
        const incoming = query.state && query.state.data;
        if (!Array.isArray(incoming) || incoming === lastApplied) return;
        // 忽略自身写入（或 React Query 对其做结构共享后的副本）；
        // 只有页面重新拉取的完整列表才更新基准数据。
        if (selfAppliedArrays.has(incoming) || incoming.length <= ownedVisibleTotal) return;
        // 页面重新拉取了完整列表：更新基准数据，再重新套用当前页签与筛选。
        originalGames = incoming;
        originalVisibleGames = incoming.filter((game) => game && game.img_icon_url);
        ownedVisibleTotal = originalVisibleGames.length;
        tabTotals.all = ownedVisibleTotal;
        scheduleRefreshView();
        return;
      }
      if (query === achievementQueryRef && activeTab === 'perfect') scheduleRefreshView();
      if (query === followedQueryRef && activeTab === 'followed') scheduleRefreshView();
    });
  }

  function scheduleRefreshView() {
    if (refreshScheduled || destroyed) return;
    refreshScheduled = true;
    setTimeout(() => {
      refreshScheduled = false;
      if (destroyed || !ui) return;
      refreshViewLoaderData();
      visibleTotal = tabTotals[activeTab] !== undefined
        ? tabTotals[activeTab]
        : getSourceGamesForTab(activeTab).length;
      rebuildTags();
      updateSelectionUI();
      applyFilter();
    }, 0);
  }

  function uniqueAppIds(games) {
    const ids = new Set();
    for (const game of games) {
      const appid = Number(game && game.appid);
      if (Number.isInteger(appid)) ids.add(appid);
    }
    return Array.from(ids);
  }

  function chunk(array, size) {
    const chunks = [];
    for (let index = 0; index < array.length; index += size) {
      chunks.push(array.slice(index, index + size));
    }
    return chunks;
  }

  async function fetchJsonWithRetry(url, attempts = 4) {
    let lastError;
    const maxAttempts = isWishlistMode ? Math.max(attempts, 5) : attempts;
    for (let attempt = 0; attempt < maxAttempts; attempt++) {
      if (destroyed) throw new Error('脚本已停止');
      try {
        if (isWishlistMode && apiRateLimitUntil > Date.now()) {
          await sleep(apiRateLimitUntil - Date.now());
          if (destroyed) throw new Error('脚本已停止');
        }
        const response = await fetch(url, {
          method: 'GET',
          credentials: 'omit',
          headers: { Accept: 'application/json' },
          signal: abortController.signal,
        });
        if (!response.ok) {
          const error = new Error(`HTTP ${response.status}`);
          error.status = response.status;
          if (isWishlistMode && (response.status === 429 || response.status === 503)) {
            // 大愿望单可能触发 Steam 的短时限流；共用冷却时间，避免其他并发批次继续撞限流。
            const retryAfter = Number(response.headers.get('retry-after'));
            apiRateLimitLevel = Math.min(5, apiRateLimitLevel + 1);
            const pause = Math.max(
              Number.isFinite(retryAfter) && retryAfter > 0 ? retryAfter * 1000 : 0,
              2500 * apiRateLimitLevel
            );
            apiRateLimitUntil = Math.max(apiRateLimitUntil, Date.now() + pause);
          }
          throw error;
        }
        const data = await response.json();
        if (!data || !data.response) throw new Error('响应缺少 response 字段');
        if (isWishlistMode && apiRateLimitLevel > 0) apiRateLimitLevel--;
        return data.response;
      } catch (error) {
        lastError = error;
        if (destroyed || (error && error.name === 'AbortError')) throw error;
        if (attempt < maxAttempts - 1) {
          let delay = 500 * Math.pow(2, attempt);
          if (isWishlistMode) {
            if (error && (error.status === 429 || error.status === 503)) {
              delay = Math.max(apiRateLimitUntil - Date.now(), Math.min(15000, 1500 * Math.pow(2, Math.min(attempt, 3))));
            } else {
              delay = Math.max(delay, 300);
            }
          }
          await sleep(delay);
        }
      }
    }
    throw lastError || new Error('请求失败');
  }

  async function fetchTagBatch(appIds) {
    const payload = {
      ids: appIds.map((appid) => ({ appid })),
      context: { language: locale, country_code: countryCode },
      data_request: { include_tag_count: 20 },
    };
    const url = BROWSE_API + '?input_json=' + encodeURIComponent(JSON.stringify(payload));
    const response = await fetchJsonWithRetry(url);
    if (!Array.isArray(response.store_items)) throw new Error('商店接口返回格式异常');
    return response.store_items;
  }

  async function fetchTagNames(tagIds) {
    const payload = { language: locale, tagids: tagIds };
    const url = TAG_NAME_API + '?input_json=' + encodeURIComponent(JSON.stringify(payload));
    const response = await fetchJsonWithRetry(url);
    return Array.isArray(response.tags) ? response.tags : [];
  }

  function updateFinalStatus() {
    if (!ui) return;
    let tagged = 0;
    const seenApps = new Set();
    const source = isWishlistMode ? wishlistOriginalItems : getSourceGamesForTab(activeTab);
    for (const game of source) {
      const appid = Number(game && game.appid);
      if (!Number.isFinite(appid) || seenApps.has(appid)) continue;
      seenApps.add(appid);
      if (Array.isArray(cache.apps[String(appid)])) tagged++;
    }
    const untagged = Math.max(0, visibleTotal - tagged);
    const noun = isWishlistMode ? '愿望单游戏' : '游戏';
    let text = `已加载 ${formatNumber(visibleTotal)} 个${noun}：${formatNumber(tagged)} 个有标签，${formatNumber(untagged)} 个暂无标签`;
    if (failedIds.length) {
      text += `；${formatNumber(failedIds.length)} 个获取失败`;
    } else if (failedNameCount) {
      text += `；${formatNumber(failedNameCount)} 个标签名暂未解析`;
    }
    if (cacheWriteFailed) text += '（本次不写入本地缓存）';
    setStatus(text, failedIds.length || failedNameCount ? 'warn' : '');
    ui.retry.hidden = failedIds.length === 0 && failedNameCount === 0;
    ui.retry.disabled = isLoadingTags;
  }

  async function loadTagsPass() {
    failedIds = [];
    failedNameCount = 0;
    let changed = false;
    const tabAtStart = activeTab;
    const appIds = uniqueAppIds(isWishlistMode ? wishlistOriginalItems : getSourceGamesForTab(activeTab));
    const missing = appIds.filter(
      (id) => !Object.prototype.hasOwnProperty.call(cache.apps, String(id))
    );
    if (ui) {
      ui.retry.hidden = true;
      ui.retry.disabled = true;
      setStatus('正在读取标签缓存…');
    }

    if (missing.length) {
      const batches = chunk(missing, BATCH_SIZE);
      const concurrency = isWishlistMode ? 2 : CONCURRENCY;
      let completed = appIds.length - missing.length;
      setProgress(completed, appIds.length);
      setStatus(`正在获取游戏标签：${formatNumber(completed)} / ${formatNumber(appIds.length)}`);

      for (let start = 0; start < batches.length; start += concurrency) {
        if (destroyed) return;
        const current = batches.slice(start, start + concurrency);
        const results = await Promise.all(
          current.map(async (batch) => {
            try {
              return { batch, items: await fetchTagBatch(batch) };
            } catch (error) {
              return { batch, error };
            }
          })
        );

        for (const result of results) {
          if (result.error) {
            if (result.error && result.error.name === 'AbortError') return;
            failedIds.push(...result.batch);
            console.warn('[Steam 标签筛选] 一批标签获取失败，可点击重试。', result.error);
          } else {
            const byId = new Map();
            for (const item of result.items) {
              if (!item) continue;
              const id = Number(item.appid !== undefined ? item.appid : item.id);
              if (Number.isFinite(id)) byId.set(id, item);
            }
            for (const id of result.batch) {
              const item = byId.get(id);
              const tags = item && item.success !== 0 && Array.isArray(item.tags) ? item.tags : [];
              const ids = [];
              for (const tag of tags) {
                const tagId = Number(tag && tag.tagid);
                if (Number.isFinite(tagId) && !ids.includes(tagId)) ids.push(tagId);
              }
              // null 表示已向 Steam 查询过，但该条目没有可用的公开标签。
              cache.apps[String(id)] = ids.length ? ids : null;
            }
            changed = true;
          }
          completed += result.batch.length;
        }

        if (activeTab === tabAtStart && ui) {
          setProgress(completed, appIds.length);
          setStatus(`正在获取游戏标签：${formatNumber(completed)} / ${formatNumber(appIds.length)}`);
        }
        if (isWishlistMode) {
          // 大愿望单的缓存可达数 MB，限制同步写入频率，避免每批都序列化整份 JSON。
          const now = Date.now();
          if (now - wishlistLastCacheSave >= 5000) {
            saveCache();
            wishlistLastCacheSave = now;
          }
        } else {
          saveCache();
        }
      }
    }

    if (destroyed) return;
    const allTagIds = new Set();
    for (const appId of appIds) {
      const value = cache.apps[String(appId)];
      if (Array.isArray(value)) value.forEach((id) => allTagIds.add(id));
    }
    const missingNames = Array.from(allTagIds).filter(
      (id) => !cache.names[String(id)]
    );
    if (missingNames.length) {
      if (activeTab === tabAtStart) {
        setProgress(1, 1);
        setStatus('正在解析标签名称…');
      }
      for (const ids of chunk(missingNames, BATCH_SIZE)) {
        if (destroyed) return;
        try {
          const names = await fetchTagNames(ids);
          for (const tag of names) {
            const id = Number(tag && tag.tagid);
            const name = tag && (tag.name || tag.english_name);
            if (Number.isFinite(id) && name && !cache.names[String(id)]) {
              cache.names[String(id)] = String(name);
              changed = true;
            }
          }
        } catch (error) {
          if (error && error.name === 'AbortError') return;
          console.warn('[Steam 标签筛选] 标签名称获取失败，可点击重试。', error);
        }
      }
      failedNameCount = missingNames.filter((id) => !cache.names[String(id)]).length;
      if (changed && !isWishlistMode) saveCache();
    }

    if (destroyed) return;
    if (isWishlistMode && changed) saveCache();
    if (changed) needsViewRefresh = true;
    if (activeTab !== tabAtStart) {
      pendingTagLoad = true;
      return;
    }
    if (needsViewRefresh) {
      needsViewRefresh = false;
      rebuildTags();
      applyActiveFilter();
    }
    updateFinalStatus();
    if (ui) ui.progressWrap.hidden = true;
  }

  async function loadTags() {
    if (loadingPromise) {
      pendingTagLoad = true;
      return loadingPromise;
    }
    if (!queryClient) return undefined;

    isLoadingTags = true;
    if (ui) {
      ui.retry.hidden = true;
      ui.retry.disabled = true;
    }
    loadingPromise = (async () => {
      try {
        let wishlistRetryRound = 0;
        do {
          pendingTagLoad = false;
          await loadTagsPass();
          if (isWishlistMode && failedIds.length && wishlistRetryRound < 3 && !destroyed) {
            wishlistRetryRound++;
            // 大愿望单遇到持续限流时先让 Steam 冷却，再只重试缺失的批次。
            const waitSeconds = 10 * wishlistRetryRound;
            setStatus(
              `已获取部分标签；${formatNumber(failedIds.length)} 个项目暂未取得，等待 ${waitSeconds} 秒后自动重试…`,
              'warn'
            );
            await sleep(waitSeconds * 1000);
            if (!destroyed) pendingTagLoad = true;
          }
        } while (pendingTagLoad && !destroyed);
      } catch (error) {
        if (!destroyed && (!error || error.name !== 'AbortError')) {
          console.error('[Steam 标签筛选] 加载标签失败', error);
          showLoadError(error);
        }
      } finally {
        isLoadingTags = false;
        loadingPromise = null;
        if (ui) ui.retry.disabled = false;
      }
    })();
    return loadingPromise;
  }

  function showLoadError(error) {
    if (!ui) return;
    const message = error && error.message ? error.message : String(error || '未知错误');
    setStatus(`加载标签时出错：${message}。可点击「重试失败项」。`, 'error');
    ui.progressWrap.hidden = true;
    ui.retry.hidden = false;
    ui.retry.disabled = false;
  }

  async function activateTab(nextTab) {
    if (destroyed) return;
    activeTab = nextTab;
    tabSettlingUntil = Date.now() + 1500;
    lastReconcileAttempt = 0;
    const readyBeforeWait =
      nextTab === 'all' ||
      nextTab === 'recent' ||
      (nextTab === 'perfect' ? !!getAchievementsMap() : Array.isArray(getFollowedIds()));
    if (!readyBeforeWait) {
      if (ui) {
        ui.progressWrap.hidden = true;
        setStatus('正在准备当前页签的数据…');
      }
      await waitForTabDependencies(nextTab, 12000);
      if (destroyed || activeTab !== nextTab) return;
      tabSettlingUntil = Date.now() + 800;
    }
    // 只在页签切换时重新定位 Provider；普通标签点击不再反复遍历 React 树。
    refreshViewLoaderData();
    restoreStaticSources();
    if (tabTotals[nextTab] === undefined) tabTotals[nextTab] = getSourceGamesForTab(nextTab).length;
    visibleTotal = tabTotals[nextTab];
    rebuildTags();
    updateSelectionUI();
    applyFilter();
    updateFinalStatus();
    await loadTags();
  }

  function reconcileActiveView() {
    const now = Date.now();
    if (!ui || !queryClient || now < tabSettlingUntil || now > verifyUntil) return;
    if (isLoadingTags && !selected.size) return;
    const displayed = readActiveNativeCount();
    if (displayed === null || displayed === lastMatched) return;
    if (now - lastReconcileAttempt < 800) return;
    lastReconcileAttempt = now;
    // 只有原生计数确实没跟上时才扫描并重新绑定 Provider，不再空闲定时扫描。
    refreshViewLoaderData();
    scheduleRefreshView();
  }

  function checkRouteChange() {
    if (destroyed) return;
    const href = pageWindow.location.pathname + pageWindow.location.search;
    if (href !== lastRouteHref) {
      lastRouteHref = href;
      lastReconcileAttempt = 0;
      const nextTab = readTabFromLocation();
      if (nextTab !== activeTab) {
        activateTab(nextTab).catch((error) => {
          if (!destroyed) console.error('[Steam 标签筛选] 切换页签失败', error);
        });
      } else {
        // sort=playtime/name/achievements 等只改变排序；验证短窗口内原生计数仍然一致。
        refreshViewLoaderData();
        verifyUntil = Math.max(verifyUntil, Date.now() + 3000);
        if (filterApplied || activeTab !== 'all') scheduleRefreshView();
        scheduleMount();
      }
    } else if (Date.now() < verifyUntil) {
      reconcileActiveView();
    }
  }

  function cleanup() {
    if (destroyed) return;
    destroyed = true;
    if (routeTimer) clearInterval(routeTimer);
    window.removeEventListener('popstate', checkRouteChange);
    if (navigationEventsAttached) {
      try {
        pageWindow.navigation.removeEventListener('currententrychange', checkRouteChange);
      } catch (_) {
        // 忽略。
      }
    }
    if (observer) {
      try {
        observer.disconnect();
      } catch (_) {
        // 忽略。
      }
    }
    try {
      abortController.abort();
    } catch (_) {
      // 忽略。
    }
    try {
      if (typeof queryUnsubscribe === 'function') queryUnsubscribe();
    } catch (_) {
      // 忽略。
    }
    try {
      if (isWishlistMode) {
        if (queryClient && wishlistQueryRef && wishlistOriginalData) {
          let restored = false;
          try {
            restored = writeWishlistView(wishlistOriginalData);
          } catch (error) {
            console.warn('[Steam 标签筛选] 通过页面桥接还原愿望单失败，尝试直接还原。', error);
          }
          if (!restored) queryClient.setQueryData(wishlistQueryRef.queryKey, wishlistOriginalData);
          filterApplied = false;
        }
      } else {
        restoreStaticSources();
        if (
          queryClient &&
          queryKey &&
          filterApplied
        ) {
          queryClient.setQueryData(queryKey, originalGames);
        }
      }
    } catch (_) {
      // 忽略。
    }
    if (host) host.remove();
    if (pageWindow[WISHLIST_BRIDGE_KEY]) delete pageWindow[WISHLIST_BRIDGE_KEY];
    if (pageWindow.__steamTagFilterCleanup === cleanup) delete pageWindow.__steamTagFilterCleanup;
  }

  function clearTagCacheAndReload() {
    try {
      // 先停止正在进行的标签请求、恢复原生列表并移除面板，避免旧实例把内存缓存重新写回。
      cleanup();
      abortController.abort();
    } catch (_) {
      // 即使清理页面状态失败，也继续清除已保存的标签缓存。
    }
    try {
      const storage = pageWindow.localStorage;
      const keys = [];
      for (let index = 0; index < storage.length; index++) {
        const key = storage.key(index);
        if (key && key.startsWith('steam-tag-filter:')) keys.push(key);
      }
      for (const key of keys) storage.removeItem(key);
      cache = emptyCache();
      console.info(`[Steam 标签筛选] 已清除 ${keys.length} 项本地标签缓存，正在重新加载页面。`);
    } catch (error) {
      console.error('[Steam 标签筛选] 清除本地标签缓存失败', error);
      return;
    }
    // 重新加载后会从 Steam 取得最新的游戏库或愿望单，并重新获取尚未缓存的标签。
    pageWindow.location.reload();
  }

  pageWindow.__steamTagFilterCleanup = cleanup;
  if (typeof GM_registerMenuCommand === 'function') {
    try {
      GM_registerMenuCommand('清除标签缓存并重新加载', clearTagCacheAndReload);
    } catch (error) {
      console.warn('[Steam 标签筛选] 注册清除缓存菜单失败', error);
    }
  }

  async function startWishlist() {
    // 等 React 完成愿望单水合与原生筛选视图挂载，再按实际渲染的卡片识别活跃缓存。
    await new Promise((resolve) => setTimeout(resolve, 500));
    const bridge = installWishlistPageBridge();
    const found = await waitForWishlistQuery();
    if (destroyed) return;
    if (!found) {
      console.warn('[Steam 标签筛选] 未能定位 Steam 愿望单，页面可能未公开或页面结构已变化。');
      return;
    }
    queryClient = found.client;
    wishlistQueryRef = found.query;
    let initialData = found.query.state.data;
    let initialHash = '';
    if (bridge && typeof bridge.snapshot === 'function') {
      for (let attempt = 0; attempt < 50 && !destroyed; attempt++) {
        try {
          const snapshot = JSON.parse(bridge.snapshot());
          const length = snapshot.ok && snapshot.data && snapshot.data.items && snapshot.data.items.length;
          let nativeCount = null;
          const rootText = (document.querySelector('#StoreTemplate') || document).innerText || '';
          for (const line of rootText.split('\n')) {
            const matched = line.trim().match(/^([\d.,\s\u00a0]+?)\s*(?:个项目|个項目|items?|件)$/i);
            if (matched) {
              const parsed = Number(matched[1].replace(/\D/g, ''));
              if (Number.isInteger(parsed)) {
                nativeCount = parsed;
                break;
              }
            }
          }
          // 水合早期可能只有全量缓存；必须等页面主世界快照与原生“个项目”计数一致。
          if (length && (nativeCount === null ? document.readyState === 'complete' && attempt >= 6 : length === nativeCount)) {
            initialData = snapshot.data;
            initialHash = snapshot.hash || '';
            break;
          }
        } catch (_) {
          // 等页面完成原生列表渲染后重试。
        }
        await sleep(150);
      }
    }
    if (initialHash) {
      wishlistActiveNativeHash = initialHash;
      wishlistNativeBaselines.set(initialHash, initialData);
      pageWindow.__stfDebugState = { active: initialHash, baselines: [[initialHash, initialData.items.length]], events: [] };
    }
    wishlistOriginalData = initialData;
    wishlistOriginalItems = wishlistOriginalData.items;
    visibleTotal = wishlistOriginalItems.length;
    createUI();
    rebuildTags();
    updateSelectionUI();
    applyWishlistFilter();
    updateFinalStatus();
    watchWishlistQuery();
    await loadTags();
  }

  async function startCommunity() {
    const found = await waitForOwnedGames();
    if (destroyed) return;
    if (!found) {
      console.warn('[Steam 标签筛选] 未能定位 Steam 游戏列表，页面结构可能已变化。');
      return;
    }
    activeTab = readTabFromLocation();
    hydrateLoaderBaselines();
    restoreStaticSources();
    await waitForTabDependencies(activeTab, 20000);
    if (destroyed) return;
    captureTabTotals();
    if (tabTotals[activeTab] === undefined) tabTotals[activeTab] = getSourceGamesForTab(activeTab).length;
    visibleTotal = tabTotals[activeTab];
    createUI();
    rebuildTags();
    updateSelectionUI();
    applyFilter();
    updateFinalStatus();
    watchRefetch();
    lastRouteHref = pageWindow.location.pathname + pageWindow.location.search;
    routeTimer = setInterval(checkRouteChange, 600);
    window.addEventListener('popstate', checkRouteChange);
    if (pageWindow.navigation && typeof pageWindow.navigation.addEventListener === 'function') {
      pageWindow.navigation.addEventListener('currententrychange', checkRouteChange);
      navigationEventsAttached = true;
    }
    await loadTags();
  }

  const startPromise = isWishlistMode ? startWishlist() : startCommunity();
  startPromise.catch((error) => {
    if (destroyed) return;
    console.error('[Steam 标签筛选] 初始化失败', error);
    if (ui) showLoadError(error);
  });
})();
