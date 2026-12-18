# 查询宿主 App 信息 (queryAppInfo)

> 查询当前宿主客户端的壳子标识、应用版本、运行平台、设备形态与操作系统信息，供站源识别是否运行在 UZN 壳内并按平台/版本做功能或界面适配。

## 调用机制

- **无需用户授权**：本接口仅返回非敏感的宿主运行环境信息，不触发弹窗，不暴露任何设备硬件 ID、随机 `deviceId` 或内部订阅管理字段。
- **壳子识别**：在 UZN 客户端中，`data.app` 固定返回 `"uzn"`，站源可通过判断 `res?.success && res?.data?.app === 'uzn'` 精准识别当前是否运行在 UZN 壳内。
- **包信息缓存**：客户端会在首次读取应用包信息成功后进行内存缓存，高频调用无额外平台通道开销。

## 请求格式

本 Action 无需入参（`opt` 可省略或传空对象 `{}`）。

```json
{
    "action": "queryAppInfo",
    "opt": {}
}
```

## 参数说明

无入参。

## 返回值说明

统一遵循数据查询类响应封套（`S2DQueryAppInfoResult`）：

```json
{
    "success": true,
    "message": "success",
    "data": {
        "app": "uzn",
        "appName": "UZN",
        "version": "26.12.17",
        "buildNumber": "29",
        "fullVersion": "26.12.17+29",
        "platform": "macos",
        "deviceType": "desktop",
        "os": "macOS",
        "osVersion": "Version 15.3 (Build 24D60)"
    }
}
```

### 顶层响应字段

| 字段 | 类型 | 必填 | 说明 |
| :--- | :---: | :---: | :--- |
| `success` | Boolean | 是 | 查询是否成功 |
| `message` | String | 否 | 提示或错误说明（成功时为 `"success"`） |
| `data` | Object | 否 | 宿主 App 环境信息对象（成功时返回） |

### data 字段说明

| 字段 | 类型 | 说明 |
| :--- | :---: | :--- |
| `app` | String | 宿主客户端唯一标识。UZN 固定返回 `"uzn"`，用于与其他同类型 App 壳区分 |
| `appName` | String | 应用显示名称（如 `"UZN"`） |
| `version` | String | 应用语义化版本号（如 `"26.12.17"`） |
| `buildNumber` | String | 应用构建号（如 `"29"`；无构建号时为空字符串 `""`） |
| `fullVersion` | String | 完整版本串（有构建号时形如 `"26.12.17+29"`，否则同 `version`） |
| `platform` | String | 标准化运行平台标识（小写固定值）：`android` / `ios` / `macos` / `windows` / `linux` / `web` |
| `deviceType` | String | 设备形态：`mobile`（手机）/ `tablet`（平板，如 iPad）/ `tv`（Android TV / 盒子）/ `desktop`（桌面端）/ `web` |
| `os` | String | 操作系统可读名称：`Android` / `iOS` / `macOS` / `Windows` / `Linux` / `Web` |
| `osVersion` | String | 操作系统版本描述字符串（如 `"Version 15.3 (Build 24D60)"`、`Platform.operatingSystemVersion` 原文） |

## 站源 Node.js 服务端调用示例

```javascript
// Fastify 路由示例：向前端或爬虫自身暴露宿主环境信息
fastify.get('/api/app-info', async (req, reply) => {
  const result = await messageToDart({
    action: 'queryAppInfo',
    opt: {},
  });
  return result;
});
```

## 前端调用最佳实践

```javascript
async function detectHostApp() {
  try {
    const res = await fetch('/api/app-info');
    const json = await res.json();
    if (json?.success && json?.data?.app === 'uzn') {
      const { version, platform, deviceType, os } = json.data;
      console.log(`运行在 UZN v${version} (${os} / ${platform} / ${deviceType})`);
      // 例如：仅在 UZN 壳内展示原生重启订阅按钮或 TV 端适配样式
      if (deviceType === 'tv') {
        document.body.classList.add('tv-mode');
      }
      return json.data;
    }
  } catch (_) {
    // 非 UZN 壳或旧版本不支持 queryAppInfo 时静默降级
  }
  return null;
}
```
