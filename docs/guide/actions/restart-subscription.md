# 重启当前订阅 (restartSubscription)

> 在站源网页配置中请求重启当前激活的本地订阅服务（不重新下载脚本）。为避免未授权重启或死循环，客户端会先弹出原生确认对话框询问用户是否允许，用户同意后先返回成功回执再短暂延迟触发重启。

## 调用机制

- **作用域限制**：仅作用于客户端当前激活的本地订阅实例，无需也不接受传入订阅标识。
- **用户授权**：每次调用均会弹出原生确认弹窗询问用户「当前订阅申请重启服务，是否允许？」，用户拒绝则返回 `success: false`。
- **异步延迟重启**：用户允许后，客户端会先立即返回 `{ "success": true, "message": "Restart scheduled" }`，随后延迟约 `250ms` 执行本地 worker 停止与重建，确保 Node.js 服务端有足够时间将 HTTP 响应发回网页前端。
- **防重入与冷却**：弹窗展示期间拒绝并发重复请求；重启触发后进入 5 秒冷却期，冷却期内再次请求将被拦截。
- **远端源限制**：云端服务源订阅（无本地 Node.js 实例）不支持重启，调用将直接返回 `success: false`。

## 请求格式

本 Action 无需入参（`opt` 可省略或传空对象 `{}`）。

```json
{
    "action": "restartSubscription"
}
```

## 参数说明

无入参。

## 返回值说明

统一遵循指令类响应封套（`S2DActionResult`）：

| 字段 | 类型 | 必填 | 说明 |
| :--- | :---: | :---: | :--- |
| `success` | Boolean | 是 | 是否已获得用户授权并成功调度重启 |
| `message` | String | 否 | 结果或失败原因说明 |

### 成功示例（用户允许重启）

```json
{
    "success": true,
    "message": "Restart scheduled"
}
```

### 失败示例（用户拒绝 / 不满足条件）

```json
{
    "success": false,
    "message": "User denied restart"
}
```

常见 `message` 说明：
- `Restart scheduled`：用户已允许，已调度延迟重启
- `User denied restart`：用户在原生弹窗中拒绝了重启
- `No active subscription`：当前没有激活的订阅
- `Remote subscription cannot be restarted`：当前激活的是云端/远端服务源，不支持本地重启
- `Restart request already in progress`：已有重启确认弹窗正在等待用户操作
- `Restart requested too frequently, please try again later`：触发过于频繁，处于冷却期内

## 站源 Node.js 服务端调用示例

```javascript
// Fastify 路由示例：供站源网页配置页调用
fastify.post('/api/restart', async (req, reply) => {
  const result = await messageToDart({
    action: 'restartSubscription',
  });
  return result;
});
```

## 前端调用最佳实践

```javascript
async function requestRestart() {
  const res = await fetch('/api/restart', { method: 'POST' });
  const data = await res.json();
  if (!data?.success) {
    alert(data?.message || '重启未执行');
    return;
  }
  // 客户端已调度重启（端口保持 2333 不变），提示用户并稍后轮询或刷新页面
  showLoading('订阅服务正在重启，请稍候...');
  setTimeout(() => {
    window.location.reload();
  }, 2000);
}
```
