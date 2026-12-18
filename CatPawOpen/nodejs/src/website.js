/**
 * 测试服务管理后台 (/website)
 *
 * 提供可视化管理页面与配套 API：
 * - GET  /website                  管理后台页面（移动端 WebView & 桌面浏览器自适应）
 * - GET  /website/api/app-info     通过 messageToDart 调用 queryAppInfo 获取宿主 App 信息
 * - GET  /website/api/sites        获取全部站点列表及启用状态
 * - POST /website/api/sites/toggle 切换指定站点的启用/禁用状态（持久化至 JsonDB）
 * - POST /website/api/restart      通过 messageToDart 触发 restartSubscription 重启当前订阅
 */

const DB_DISABLED_SITES_PATH = '/website/disabledSites';

/**
 * 读取已禁用的站点 key 集合（原始 spider.meta.key）
 *
 * @param {import('fastify').FastifyInstance} fastify
 * @returns {Promise<Set<string>>}
 */
export async function getDisabledSiteKeys(fastify) {
    try {
        if (!fastify.db) return new Set();
        const exists = await fastify.db.exists(DB_DISABLED_SITES_PATH);
        if (!exists) return new Set();
        const list = await fastify.db.getData(DB_DISABLED_SITES_PATH);
        if (Array.isArray(list)) {
            return new Set(list.map((item) => String(item)));
        }
    } catch (err) {
        console.warn('[website] 读取禁用站点配置失败:', err.message);
    }
    return new Set();
}

/**
 * 持久化禁用站点列表
 *
 * @param {import('fastify').FastifyInstance} fastify
 * @param {Set<string>} disabledSet
 */
async function saveDisabledSiteKeys(fastify, disabledSet) {
    if (!fastify.db) return;
    await fastify.db.push(DB_DISABLED_SITES_PATH, Array.from(disabledSet));
}

/**
 * 注册 /website 管理后台页面与 API 路由
 *
 * @param {import('fastify').FastifyInstance} fastify
 * @param {{ spiders: Array<any>, spiderPrefix: string }} options
 */
export default async function registerWebsite(fastify, { spiders, spiderPrefix }) {
    // 构造站点视图列表
    const buildSiteList = async () => {
        const disabledSet = await getDisabledSiteKeys(fastify);
        return spiders.map((spider) => {
            const rawKey = spider.meta.key;
            return {
                key: rawKey,
                apiKey: 'nodejs_' + rawKey,
                name: spider.meta.name || rawKey,
                type: spider.meta.type,
                api: `${spiderPrefix}/${rawKey}/${spider.meta.type}`,
                enabled: !disabledSet.has(rawKey),
            };
        });
    };

    // 查询宿主 App 信息（通过 messageToDart 调用 queryAppInfo）
    fastify.get('/website/api/app-info', async (request, reply) => {
        if (typeof fastify.messageToDart !== 'function') {
            return reply.send({
                success: false,
                message: '当前运行环境不支持 messageToDart 通信',
            });
        }

        const result = await fastify.messageToDart(
            { action: 'queryAppInfo', opt: {} },
            request
        );

        if (!result || typeof result !== 'object') {
            return reply.send({
                success: false,
                message: '未连接到 UZN 客户端、客户端版本过低或请求超时',
            });
        }

        return reply.send({
            success: Boolean(result.success),
            message: result.message || (result.success ? 'success' : '获取宿主 App 信息失败'),
            data: result.data || null,
        });
    });

    // 获取站点列表及启用状态
    fastify.get('/website/api/sites', async (_request, reply) => {
        const sites = await buildSiteList();
        return reply.send({
            success: true,
            data: sites,
        });
    });

    // 切换指定站点启用/禁用状态
    fastify.post('/website/api/sites/toggle', async (request, reply) => {
        const body = request.body && typeof request.body === 'object' ? request.body : {};
        const key = typeof body.key === 'string' ? body.key.trim() : '';
        const enabled = Boolean(body.enabled);

        const target = spiders.find((s) => s.meta && s.meta.key === key);
        if (!target) {
            return reply.code(404).send({
                success: false,
                message: `未找到站点: ${key || '(empty)'}`,
            });
        }

        const disabledSet = await getDisabledSiteKeys(fastify);
        if (enabled) {
            disabledSet.delete(key);
        } else {
            disabledSet.add(key);
        }
        await saveDisabledSiteKeys(fastify, disabledSet);

        const sites = await buildSiteList();
        return reply.send({
            success: true,
            message: enabled ? `已启用站点「${target.meta.name || key}」` : `已禁用站点「${target.meta.name || key}」`,
            data: sites,
        });
    });

    // 触发当前订阅重启（通过 messageToDart 调用 restartSubscription，客户端将弹窗确认）
    fastify.post('/website/api/restart', async (request, reply) => {
        if (typeof fastify.messageToDart !== 'function') {
            return reply.send({
                success: false,
                message: '当前运行环境不支持 messageToDart 通信',
            });
        }

        const result = await fastify.messageToDart(
            { action: 'restartSubscription' },
            request
        );

        if (!result || typeof result !== 'object') {
            return reply.send({
                success: false,
                message: '未连接到 UZN 客户端或请求超时',
            });
        }

        return reply.send({
            success: Boolean(result.success),
            message: result.message || (result.success ? 'Restart scheduled' : '重启请求被拒绝或失败'),
        });
    });

    // 管理后台页面（同时兼容 /website 与 /website/）
    const renderPage = async (_request, reply) => {
        reply.type('text/html; charset=utf-8').send(WEBSITE_HTML);
    };
    fastify.get('/website', renderPage);
    fastify.get('/website/', renderPage);
}

const WEBSITE_HTML = `<!DOCTYPE html>
<html lang="zh-CN">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0, maximum-scale=1.0, user-scalable=no" />
  <title>CatPaw 测试服务管理后台</title>
  <style>
    :root {
      --bg: #f5f7fa;
      --card: #ffffff;
      --text: #18202c;
      --muted: #64748b;
      --border: #e2e8f0;
      --primary: #2563eb;
      --primary-hover: #1d4ed8;
      --danger: #dc2626;
      --success: #16a34a;
      --warn-bg: #fffbeb;
      --warn-text: #b45309;
      --warn-border: #fde68a;
      --switch-off: #cbd5e1;
      --shadow: 0 4px 16px rgba(15, 23, 42, 0.06);
    }
    @media (prefers-color-scheme: dark) {
      :root {
        --bg: #0f172a;
        --card: #1e293b;
        --text: #f1f5f9;
        --muted: #94a3b8;
        --border: #334155;
        --primary: #3b82f6;
        --primary-hover: #2563eb;
        --danger: #f87171;
        --success: #4ade80;
        --warn-bg: rgba(245, 158, 11, 0.14);
        --warn-text: #fcd34d;
        --warn-border: rgba(245, 158, 11, 0.3);
        --switch-off: #475569;
        --shadow: 0 6px 20px rgba(0, 0, 0, 0.3);
      }
    }
    * { box-sizing: border-box; margin: 0; padding: 0; }
    body {
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", sans-serif;
      background: var(--bg);
      color: var(--text);
      min-height: 100vh;
      padding: 20px 16px 48px;
      -webkit-tap-highlight-color: transparent;
    }
    .container {
      max-width: 720px;
      margin: 0 auto;
    }
    .header {
      background: var(--card);
      border: 1px solid var(--border);
      border-radius: 16px;
      padding: 20px;
      box-shadow: var(--shadow);
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      justify-content: space-between;
      gap: 16px;
      margin-bottom: 16px;
    }
    .header-info h1 {
      font-size: 20px;
      font-weight: 700;
      display: flex;
      align-items: center;
      gap: 8px;
    }
    .status-dot {
      width: 10px;
      height: 10px;
      border-radius: 50%;
      background: var(--success);
      display: inline-block;
      box-shadow: 0 0 0 3px rgba(22, 163, 74, 0.2);
    }
    .header-sub {
      margin-top: 6px;
      font-size: 13px;
      color: var(--muted);
    }
    .btn {
      appearance: none;
      border: none;
      border-radius: 10px;
      padding: 10px 16px;
      font-size: 14px;
      font-weight: 600;
      cursor: pointer;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      gap: 8px;
      transition: background 0.18s ease, transform 0.1s ease, opacity 0.18s ease;
    }
    .btn:active:not(:disabled) { transform: scale(0.98); }
    .btn:disabled { opacity: 0.6; cursor: not-allowed; }
    .btn-primary {
      background: var(--primary);
      color: #fff;
    }
    .btn-primary:hover:not(:disabled) { background: var(--primary-hover); }
    .notice {
      display: none;
      background: var(--warn-bg);
      color: var(--warn-text);
      border: 1px solid var(--warn-border);
      border-radius: 12px;
      padding: 12px 14px;
      font-size: 13px;
      line-height: 1.5;
      margin-bottom: 16px;
    }
    .notice.show { display: block; }
    .card {
      background: var(--card);
      border: 1px solid var(--border);
      border-radius: 16px;
      box-shadow: var(--shadow);
      overflow: hidden;
      margin-bottom: 16px;
    }
    .card:last-child { margin-bottom: 0; }
    .card-header {
      padding: 16px 20px;
      border-bottom: 1px solid var(--border);
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 12px;
    }
    .card-header-right {
      display: flex;
      align-items: center;
      gap: 8px;
    }
    .badge-uzn {
      color: var(--success);
      background: rgba(22, 163, 74, 0.12);
      border-color: rgba(22, 163, 74, 0.3);
      font-weight: 600;
    }
    .badge-warn {
      color: var(--warn-text);
      background: var(--warn-bg);
      border-color: var(--warn-border);
    }
    .btn-ghost {
      background: var(--bg);
      color: var(--text);
      border: 1px solid var(--border);
      padding: 5px 10px;
      font-size: 12px;
      border-radius: 8px;
    }
    .btn-ghost:hover:not(:disabled) {
      border-color: var(--primary);
      color: var(--primary);
    }
    .info-body {
      padding: 16px 20px;
    }
    .info-grid {
      display: grid;
      grid-template-columns: repeat(auto-fill, minmax(180px, 1fr));
      gap: 12px;
    }
    .info-item {
      background: var(--bg);
      border: 1px solid var(--border);
      border-radius: 10px;
      padding: 10px 12px;
      min-width: 0;
    }
    .info-item.span-full {
      grid-column: 1 / -1;
    }
    .info-label {
      font-size: 11px;
      color: var(--muted);
      margin-bottom: 4px;
    }
    .info-value {
      font-size: 14px;
      font-weight: 600;
      word-break: break-all;
      font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
    }
    .raw-details {
      margin-top: 12px;
      font-size: 12px;
      color: var(--muted);
    }
    .raw-details summary {
      cursor: pointer;
      user-select: none;
    }
    .raw-json {
      margin-top: 8px;
      padding: 10px 12px;
      border-radius: 10px;
      background: var(--bg);
      border: 1px solid var(--border);
      font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
      font-size: 12px;
      line-height: 1.5;
      color: var(--text);
      overflow-x: auto;
      white-space: pre-wrap;
      word-break: break-all;
    }
    .card-title {
      font-size: 15px;
      font-weight: 600;
    }
    .badge {
      font-size: 12px;
      color: var(--muted);
      background: var(--bg);
      border: 1px solid var(--border);
      padding: 3px 10px;
      border-radius: 999px;
    }
    .site-list {
      list-style: none;
    }
    .site-item {
      padding: 16px 20px;
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 14px;
      border-bottom: 1px solid var(--border);
      transition: background 0.15s ease;
    }
    .site-item:last-child { border-bottom: none; }
    .site-meta { min-width: 0; flex: 1; }
    .site-name-row {
      display: flex;
      align-items: center;
      flex-wrap: wrap;
      gap: 8px;
    }
    .site-name {
      font-size: 15px;
      font-weight: 600;
    }
    .site-item.disabled .site-name {
      color: var(--muted);
      text-decoration: line-through;
    }
    .tag {
      font-size: 11px;
      font-weight: 500;
      padding: 2px 7px;
      border-radius: 6px;
      background: rgba(37, 99, 235, 0.12);
      color: var(--primary);
    }
    .site-detail {
      margin-top: 4px;
      font-size: 12px;
      color: var(--muted);
      font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
      word-break: break-all;
    }
    .switch {
      position: relative;
      display: inline-block;
      width: 48px;
      height: 28px;
      flex-shrink: 0;
    }
    .switch input {
      opacity: 0;
      width: 0;
      height: 0;
    }
    .slider {
      position: absolute;
      cursor: pointer;
      inset: 0;
      background-color: var(--switch-off);
      border-radius: 999px;
      transition: background-color 0.2s ease;
    }
    .slider::before {
      content: "";
      position: absolute;
      height: 22px;
      width: 22px;
      left: 3px;
      bottom: 3px;
      background-color: #ffffff;
      border-radius: 50%;
      box-shadow: 0 1px 3px rgba(0, 0, 0, 0.25);
      transition: transform 0.2s ease;
    }
    .switch input:checked + .slider { background-color: var(--primary); }
    .switch input:checked + .slider::before { transform: translateX(20px); }
    .switch input:disabled + .slider { opacity: 0.5; cursor: not-allowed; }
    .empty {
      padding: 36px 20px;
      text-align: center;
      color: var(--muted);
      font-size: 14px;
    }
    .toast {
      position: fixed;
      left: 50%;
      bottom: 28px;
      transform: translateX(-50%) translateY(16px);
      background: rgba(15, 23, 42, 0.92);
      color: #fff;
      padding: 10px 18px;
      border-radius: 999px;
      font-size: 13px;
      box-shadow: 0 8px 24px rgba(0, 0, 0, 0.25);
      opacity: 0;
      pointer-events: none;
      transition: opacity 0.2s ease, transform 0.2s ease;
      max-width: calc(100vw - 32px);
      text-align: center;
      z-index: 99;
    }
    .toast.show {
      opacity: 1;
      transform: translateX(-50%) translateY(0);
    }
    .spinner {
      width: 14px;
      height: 14px;
      border: 2px solid rgba(255, 255, 255, 0.35);
      border-top-color: #fff;
      border-radius: 50%;
      animation: spin 0.7s linear infinite;
      display: none;
    }
    .btn.loading .spinner { display: inline-block; }
    @keyframes spin { to { transform: rotate(360deg); } }
  </style>
</head>
<body>
  <div class="container">
    <div class="header">
      <div class="header-info">
        <h1><span class="status-dot" id="statusDot"></span>测试服务管理后台</h1>
        <div class="header-sub" id="summaryText">正在加载站点配置...</div>
      </div>
      <button class="btn btn-primary" id="restartBtn" type="button">
        <span class="spinner"></span>
        <span id="restartBtnText">重启当前订阅</span>
      </button>
    </div>

    <div class="notice" id="dirtyNotice">
      站点启用状态已保存。点击右上角「重启当前订阅」可通知 UZN 客户端重启服务并刷新站点配置。
    </div>

    <div class="card">
      <div class="card-header">
        <span class="card-title">宿主 App 信息 (queryAppInfo)</span>
        <div class="card-header-right">
          <span class="badge" id="appBadge">检测中...</span>
          <button class="btn btn-ghost" id="refreshAppInfoBtn" type="button">刷新</button>
        </div>
      </div>
      <div class="info-body" id="appInfoBody">
        <div class="empty" style="padding: 12px 0;">正在调用 queryAppInfo...</div>
      </div>
    </div>

    <div class="card">
      <div class="card-header">
        <span class="card-title">站点管理</span>
        <span class="badge" id="countBadge">0 / 0 已启用</span>
      </div>
      <ul class="site-list" id="siteList">
        <li class="empty">正在加载...</li>
      </ul>
    </div>
  </div>

  <div class="toast" id="toast"></div>

  <script>
    const siteListEl = document.getElementById('siteList');
    const summaryTextEl = document.getElementById('summaryText');
    const countBadgeEl = document.getElementById('countBadge');
    const dirtyNoticeEl = document.getElementById('dirtyNotice');
    const appBadgeEl = document.getElementById('appBadge');
    const appInfoBodyEl = document.getElementById('appInfoBody');
    const refreshAppInfoBtn = document.getElementById('refreshAppInfoBtn');
    const restartBtn = document.getElementById('restartBtn');
    const restartBtnText = document.getElementById('restartBtnText');
    const toastEl = document.getElementById('toast');

    let toastTimer = null;
    function showToast(msg) {
      toastEl.textContent = msg;
      toastEl.classList.add('show');
      clearTimeout(toastTimer);
      toastTimer = setTimeout(() => toastEl.classList.remove('show'), 2600);
    }

    function escapeHtml(str) {
      return String(str)
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;');
    }

    function renderSites(sites) {
      const enabledCount = sites.filter((s) => s.enabled).length;
      countBadgeEl.textContent = enabledCount + ' / ' + sites.length + ' 已启用';
      summaryTextEl.textContent = '共注册 ' + sites.length + ' 个站点，当前启用 ' + enabledCount + ' 个';

      if (!sites.length) {
        siteListEl.innerHTML = '<li class="empty">暂无已注册站点</li>';
        return;
      }

      siteListEl.innerHTML = sites.map((site) => {
        const typeLabel = site.type === 7 ? 'HTML 网页源 (type 7)' : '点播源 (type ' + site.type + ')';
        return (
          '<li class="site-item' + (site.enabled ? '' : ' disabled') + '" data-key="' + escapeHtml(site.key) + '">' +
            '<div class="site-meta">' +
              '<div class="site-name-row">' +
                '<span class="site-name">' + escapeHtml(site.name) + '</span>' +
                '<span class="tag">' + escapeHtml(typeLabel) + '</span>' +
              '</div>' +
              '<div class="site-detail">' + escapeHtml(site.apiKey) + ' · ' + escapeHtml(site.api) + '</div>' +
            '</div>' +
            '<label class="switch" title="切换启用状态">' +
              '<input type="checkbox"' + (site.enabled ? ' checked' : '') + ' data-toggle-key="' + escapeHtml(site.key) + '" />' +
              '<span class="slider"></span>' +
            '</label>' +
          '</li>'
        );
      }).join('');

      siteListEl.querySelectorAll('input[data-toggle-key]').forEach((input) => {
        input.addEventListener('change', async (e) => {
          const target = e.currentTarget;
          const key = target.getAttribute('data-toggle-key');
          const nextEnabled = target.checked;
          target.disabled = true;
          try {
            const resp = await fetch('/website/api/sites/toggle', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ key, enabled: nextEnabled }),
            });
            const data = await resp.json();
            if (!resp.ok || !data.success) {
              target.checked = !nextEnabled;
              showToast(data.message || '保存失败');
              return;
            }
            dirtyNoticeEl.classList.add('show');
            showToast(data.message || '已更新站点状态');
            renderSites(data.data || []);
          } catch (err) {
            target.checked = !nextEnabled;
            showToast('请求失败: ' + err.message);
          } finally {
            target.disabled = false;
          }
        });
      });
    }

    async function loadSites() {
      try {
        const resp = await fetch('/website/api/sites');
        const data = await resp.json();
        if (!data.success) {
          siteListEl.innerHTML = '<li class="empty">加载失败: ' + escapeHtml(data.message || '') + '</li>';
          return;
        }
        renderSites(data.data || []);
      } catch (err) {
        siteListEl.innerHTML = '<li class="empty">无法连接服务: ' + escapeHtml(err.message) + '</li>';
      }
    }

    async function waitForRecovery() {
      for (let i = 0; i < 20; i++) {
        await new Promise((r) => setTimeout(r, 600));
        try {
          const resp = await fetch('/check', { cache: 'no-store' });
          if (resp.ok) {
            window.location.reload();
            return;
          }
        } catch (_) {}
      }
      restartBtn.classList.remove('loading');
      restartBtn.disabled = false;
      restartBtnText.textContent = '重启当前订阅';
      showToast('服务重启耗时较长，请稍后手动刷新页面');
    }

    restartBtn.addEventListener('click', async () => {
      restartBtn.disabled = true;
      restartBtn.classList.add('loading');
      restartBtnText.textContent = '等待客户端确认...';
      try {
        const resp = await fetch('/website/api/restart', { method: 'POST' });
        const data = await resp.json();
        if (!data.success) {
          showToast(data.message || '重启未执行');
          restartBtn.classList.remove('loading');
          restartBtn.disabled = false;
          restartBtnText.textContent = '重启当前订阅';
          return;
        }
        restartBtnText.textContent = '正在重启服务...';
        showToast('已获授权，正在重启订阅服务...');
        await waitForRecovery();
      } catch (err) {
        // 如果重启速度快于响应返回导致连接中断，直接进入恢复探测
        restartBtnText.textContent = '正在重连服务...';
        showToast('连接已断开，正在等待服务恢复...');
        await waitForRecovery();
      }
    });

    function renderAppInfo(payload) {
      appBadgeEl.classList.remove('badge-uzn', 'badge-warn');
      if (!payload || !payload.success || !payload.data) {
        appBadgeEl.textContent = '未检测到 UZN';
        appBadgeEl.classList.add('badge-warn');
        const reason = (payload && payload.message) ? payload.message : '未能获取宿主 App 信息';
        appInfoBodyEl.innerHTML =
          '<div class="empty" style="padding: 12px 0;">' + escapeHtml(reason) + '</div>' +
          (payload
            ? '<details class="raw-details"><summary>查看原始响应 JSON</summary><pre class="raw-json">' +
              escapeHtml(JSON.stringify(payload, null, 2)) +
              '</pre></details>'
            : '');
        return;
      }

      const d = payload.data;
      const isUzn = d.app === 'uzn';
      appBadgeEl.textContent = isUzn ? '运行于 UZN' : ('宿主: ' + (d.app || 'unknown'));
      appBadgeEl.classList.add(isUzn ? 'badge-uzn' : 'badge-warn');

      const items = [
        { label: '壳子标识 (app)', value: d.app || '-' },
        { label: '应用名称 (appName)', value: d.appName || '-' },
        { label: '应用版本 (fullVersion)', value: d.fullVersion || d.version || '-' },
        { label: '版本号 / 构建号', value: (d.version || '-') + (d.buildNumber ? ' (#' + d.buildNumber + ')' : '') },
        { label: '运行平台 (platform)', value: d.platform || '-' },
        { label: '设备形态 (deviceType)', value: d.deviceType || '-' },
        { label: '操作系统 (os)', value: d.os || '-' },
        { label: '系统版本 (osVersion)', value: d.osVersion || '-', spanFull: true },
      ];

      appInfoBodyEl.innerHTML =
        '<div class="info-grid">' +
        items.map((item) => (
          '<div class="info-item' + (item.spanFull ? ' span-full' : '') + '">' +
            '<div class="info-label">' + escapeHtml(item.label) + '</div>' +
            '<div class="info-value">' + escapeHtml(item.value) + '</div>' +
          '</div>'
        )).join('') +
        '</div>' +
        '<details class="raw-details">' +
          '<summary>查看 queryAppInfo 原始响应 JSON</summary>' +
          '<pre class="raw-json">' + escapeHtml(JSON.stringify(payload, null, 2)) + '</pre>' +
        '</details>';
    }

    async function loadAppInfo(manual) {
      refreshAppInfoBtn.disabled = true;
      try {
        const resp = await fetch('/website/api/app-info', { cache: 'no-store' });
        const payload = await resp.json();
        renderAppInfo(payload);
        if (manual) {
          showToast(payload.success ? '已刷新宿主 App 信息' : (payload.message || '获取失败'));
        }
      } catch (err) {
        renderAppInfo({ success: false, message: '请求失败: ' + err.message });
        if (manual) {
          showToast('请求失败: ' + err.message);
        }
      } finally {
        refreshAppInfoBtn.disabled = false;
      }
    }

    refreshAppInfoBtn.addEventListener('click', () => loadAppInfo(true));

    loadAppInfo(false);
    loadSites();
  </script>
</body>
</html>
`;
