/**
 * legacy 资源按需注入器（CSS link / JS script）
 * ----------------------------------------------------------------------------
 * - 路径全部相对站点根（如 js/core/utils.js、css/bundle-core.css），与旧 index.html 一致，
 *   因此支持根目录部署与子目录部署；生产环境要求 legacy 的 js/、css/、data/ 等仍在站点根目录；
 * - 脚本按顺序串行注入（经典脚本共享全局词法作用域，顺序必须与旧 index.html 一致）；
 * - 注入结果做 Promise 级缓存，路由切换不重复加载；
 * - 路由专属 CSS 标记 data-route-only，卸载时可回收，避免样式无限累积。
 */
import { BASE_CSS, CORE_SCRIPTS, SCRIPT_GROUPS } from './manifest.js';
import { initLegacyRuntime } from './bridge.js';

export { BASE_CSS };

const scriptPromises = new Map();
const stylePromises = new Map();
let scriptChain = Promise.resolve();
let baseAssetsPromise = null;

function normalizePath(url) {
  try {
    return new URL(url, document.baseURI).pathname;
  } catch (e) {
    return String(url).split('?')[0].split('#')[0];
  }
}

function findExistingLink(href) {
  const target = normalizePath(href);
  const links = document.querySelectorAll('link[rel="stylesheet"][href]');
  for (let i = 0; i < links.length; i++) {
    if (normalizePath(links[i].getAttribute('href') || '') === target) return links[i];
  }
  return null;
}

function findExistingScript(src) {
  const target = normalizePath(src);
  const scripts = document.querySelectorAll('script[src]');
  for (let i = 0; i < scripts.length; i++) {
    if (normalizePath(scripts[i].getAttribute('src') || '') === target) return scripts[i];
  }
  return null;
}

/** 注入单个 legacy 样式表；样式失败只告警不阻断页面渲染（回退 UI 仍可用） */
export function ensureStylesheet(href, { removable = false } = {}) {
  if (stylePromises.has(href)) return stylePromises.get(href);

  const existing = findExistingLink(href);
  if (existing && existing.getAttribute('data-tatabox-legacy') === 'style') {
    const resolved = Promise.resolve(href);
    stylePromises.set(href, resolved);
    return resolved;
  }

  const p = new Promise((resolve) => {
    const link = document.createElement('link');
    link.rel = 'stylesheet';
    link.href = href;
    link.setAttribute('data-tatabox-legacy', 'style');
    link.setAttribute('data-legacy-css', href);
    if (removable) link.setAttribute('data-route-only', '1');
    let settled = false;
    const done = () => {
      if (settled) return;
      settled = true;
      resolve(href);
    };
    link.onload = done;
    link.onerror = () => {
      console.warn('[react-shell] legacy 样式加载失败（不阻断渲染）:', href);
      done();
    };
    setTimeout(done, 8000);
    document.head.appendChild(link);
  });

  stylePromises.set(href, p);
  return p;
}

/** 卸载路由专属样式（基础 CSS 永不回收） */
export function removeRouteStyles(hrefs) {
  (hrefs || []).forEach((href) => {
    if (BASE_CSS.includes(href)) return;
    const links = document.querySelectorAll('link[data-tatabox-legacy="style"]');
    for (let i = 0; i < links.length; i++) {
      const link = links[i];
      if (link.getAttribute('data-legacy-css') === href && link.getAttribute('data-route-only') === '1') {
        link.remove();
        stylePromises.delete(href);
        break;
      }
    }
  });
}

/** 注入单个 legacy 经典脚本（保留在 DOM 中：app-modules 依赖 script[src*="js/core/app.js"] 推导基路径） */
export function ensureScript(src) {
  if (scriptPromises.has(src)) return scriptPromises.get(src);

  const p = new Promise((resolve, reject) => {
    const script = document.createElement('script');
    script.src = src;
    script.async = false;
    script.setAttribute('data-tatabox-legacy', 'script');
    script.setAttribute('data-legacy-src', src);
    let settled = false;
    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      reject(new Error('legacy 脚本加载超时: ' + src));
    }, 20000);
    script.onload = () => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve(src);
    };
    script.onerror = () => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      reject(new Error('legacy 脚本加载失败: ' + src));
    };
    document.head.appendChild(script);
  });

  scriptPromises.set(src, p);
  p.catch(() => {
    scriptPromises.delete(src);
  });
  return p;
}

/** 串行加载脚本列表（全局队列，避免不同路由并发注入打乱顺序） */
export function loadScriptSequence(sources) {
  const list = (sources || []).filter(Boolean);
  if (!list.length) return Promise.resolve();
  let p = scriptChain;
  list.forEach((src) => {
    p = p.then(() => ensureScript(src));
  });
  scriptChain = p.catch(() => {});
  return p;
}

/** 启动期一次性加载：基础 CSS + 核心脚本 + legacy 运行时桥初始化（auth / 隐私提示 / 主题包装） */
export function ensureBaseLegacyAssets() {
  if (baseAssetsPromise) return baseAssetsPromise;
  baseAssetsPromise = (async () => {
    await Promise.all(BASE_CSS.map((href) => ensureStylesheet(href)));
    await loadScriptSequence(CORE_SCRIPTS);
    initLegacyRuntime();
  })().catch((err) => {
    baseAssetsPromise = null;
    throw err;
  });
  return baseAssetsPromise;
}

/** 路由级资源：专属 CSS + 脚本分组 */
export async function loadRouteAssets(cfg) {
  const routeCss = (cfg.css || []).filter((href) => !BASE_CSS.includes(href));
  if (routeCss.length) {
    await Promise.all(routeCss.map((href) => ensureStylesheet(href, { removable: true })));
  }
  const groupNames = cfg.scripts || [];
  const scripts = [];
  groupNames.forEach((groupName) => {
    (SCRIPT_GROUPS[groupName] || []).forEach((src) => {
      if (!scripts.includes(src)) scripts.push(src);
    });
  });
  if (scripts.length) await loadScriptSequence(scripts);
}
