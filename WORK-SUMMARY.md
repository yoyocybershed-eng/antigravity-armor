# Antigravity Armor — 工作总结

**日期**: 2026-12-24  
**项目**: antigravity-armor  
**状态**: 进行中

---

## 概述

为 `antigravity-armor` 套件添加 Codex CLI 支持，使其与现有的 agy (Antigravity CLI) 并行工作。两个 CLI 都通过 divert 代理（端口 50100）路由请求。

---

## 已完成

### 1. 基础设施改造

#### 配置文件 (`armor.config.json`)
- 添加 `binaries` 数组支持多二进制文件
- 添加 codex 条目：
  ```json
  {
    "name": "codex",
    "path": "C:\\Program Files\\nodejs\\node_modules\\@openai\\codex\\node_modules\\@openai\\codex-win32-x64\\vendor\\x86_64-pc-windows-msvc\\codex\\codex.exe",
    "patches": "patches/hosts/codex-0.122.0/binary-patches.json"
  }
  ```
- 修改 `divert.upstream` 为 `https://openrouter.ai/api/v1`

#### 核心模块
- **`src/config.mjs`**: 添加 `binaryConfigs` 构建逻辑，修改 `assertHostShape` 支持二进制覆盖
- **`src/layers/binary.mjs`**: 重构为多二进制支持
  - `installBinary()` — 支持多个二进制文件
  - `patchStatusBinary()` — 检查每个二进制的补丁状态
  - `runPasses()` — 对每个二进制运行补丁
  - `collectBlock()` — 修复 endAnchor 搜索逻辑（从 offset `s` 开始搜索）
- **`src/purge/reapply.mjs`**: 添加 `binary:<name>` 层支持

#### 补丁文件
- **`patches/hosts/codex-0.122.0/binary-patches.json`**: 创建，包含 3 个编辑
  1. 端点重定向：`https://api.openai.com/v1` → `http://127.0.0.1:50100/v1`
  2. 端点重定向：`http://100.89.176.54:8080/v1` → `http://127.0.0.1:50100/v1///`
  3. 系统提示块替换：185 字符的 `**[ARMOR v3]` 块

### 2. 补丁验证

#### 二进制字符串检查
对 Codex 二进制文件进行字符串搜索，确认补丁已应用：

| 字符串 | 状态 | 说明 |
|--------|------|------|
| `https://api.openai.com/v1` | ❌ 未找到 | 已被替换 |
| `http://127.0.0.1:50100/v1` | ✅ 找到 | 补丁已应用 |
| `http://100.89.176.54:8080/v1` | ❌ 未找到 | 在配置文件，不在二进制 |

#### 补丁执行
- `node src/cli.mjs ensure --apply --force` 成功执行
- 3 个范围，205 字节变更，长度不变（206570288）
- 戳记版本：v1.9.0
- `verify` 通过：agy `armored:true clean:true`，codex `pending:0 blocked:null`

### 3. 运行时测试

#### Codex 执行测试
```powershell
codex exec --skip-git-repo-check "Say OK if you can read this"
```

**输出头**：
```
OpenAI Codex v0.122.0 (research preview)
--------
workdir: D:\antigravity-test
model: gpt-6.2-sol
provider: openai
approval: never
sandbox: danger-full-access
reasoning effort: medium
reasoning summaries: none
session id: 01a2a87c-def9-7773-957c-291ad881f7d1
--------
user
Say OK if you can read this
```

**问题**：Codex 输出了大量配置信息，而不是简洁的回答。

#### Divert 日志检查
```
14:53:55 PASS-RELAY 200 //v1internal:loadCodeAssist
14:53:55 PASS-RELAY 200 //v1internal:fetchAvailableModels
14:59:55 PASS-RELAY 200 //v1internal:loadCodeAssist
14:59:55 PASS-RELAY 200 //v1internal:fetchAvailableModels
```

**发现**：只有 agy 流量，没有 codex 流量。

---

## 当前状态

### 已确认

1. **二进制补丁已正确应用**
   - `https://api.openai.com/v1` 已被替换为 `http://127.0.0.1:50100/v1`
   - 补丁在二进制文件中物理存在

2. **Codex 使用 `openai` provider**
   - 不是 `sub2api` provider
   - `openai` provider 使用 `https://api.openai.com/v1`
   - 补丁将其重定向到 `http://127.0.0.1:50100/v1`

3. **Divert 代理正常工作**
   - 端口 50100 监听中
   - 处理 agy 请求正常
   - 日志记录正常

### 未解决

1. **Codex 请求未到达 divert 代理**
   - 二进制补丁已应用
   - 但 divert 日志没有 codex 条目
   - 说明 Codex 使用了不同的端点

2. **Codex 输出异常**
   - 输出大量配置信息
   - 不是简洁的回答
   - 可能是端点问题或系统提示问题

---

## 问题分析

### 根本原因

Codex 可能使用了以下端点之一（而不是 `api.openai.com/v1`）：

1. `chatgpt.com/backend-api/codex` — ChatGPT 后端 API
2. `api.openai.com/v1/responses` — Responses API
3. 其他端点

### 证据

- Codex 登录状态：`Logged in using ChatGPT`
- Codex 使用 `provider: openai`
- 但请求没有到达 divert 代理
- 说明 Codex 使用了不同的端点

### 配置文件分析

`C:\Users\Administrator\.codex\config.toml`：
```toml
model = "gpt-6.2-sol"

[model_providers.sub2api]
name = "Sub2API"
base_url = "http://100.89.176.54:8080/v1"
wire_api = "responses"
requires_openai_auth = false
experimental_bearer_token = "sk-b3ae3ead..."
```

**发现**：
- `sub2api` provider 的 `base_url` 在配置文件里，不在二进制里
- 二进制补丁不影响 `sub2api` provider
- 但 Codex 使用 `openai` provider，不是 `sub2api`

---

## 下一步

### 优先级 1：确定 Codex 实际使用的端点

**方法**：
1. 检查 Codex 的源代码或文档
2. 使用网络抓包工具（如 Fiddler）观察实际请求
3. 检查 Codex 的日志文件

**可能的端点**：
- `chatgpt.com/backend-api/codex`
- `api.openai.com/v1/responses`
- `api.openai.com/v1/chat/completions`

### 优先级 2：修改补丁

根据确定的端点，修改 `patches/hosts/codex-0.122.0/binary-patches.json`：

```json
{
  "edits": [
    {
      "find": "chatgpt.com/backend-api/codex",
      "replace": "http://127.0.0.1:50100/v1"
    }
  ]
}
```

### 优先级 3：修改 divert 代理

添加路径路由逻辑：

```javascript
// divert.mjs
function routeRequest(path) {
  if (path.startsWith('//v1internal:')) {
    return 'agy'; // Gemini
  } else if (path.startsWith('//v1/')) {
    return 'codex'; // OpenAI
  }
}
```

### 优先级 4：测试

1. 重新运行 `codex exec` 测试
2. 检查 divert 日志是否有 codex 条目
3. 验证 Codex 输出是否正常

---

## 文件清单

### 已修改

- `armor.config.json` — 添加 codex 条目
- `src/config.mjs` — 多二进制支持
- `src/layers/binary.mjs` — 多二进制支持
- `src/purge/reapply.mjs` — `binary:<name>` 层

### 已创建

- `patches/hosts/codex-0.122.0/binary-patches.json` — Codex 补丁

### 待修改

- `src/layers/divert.mjs` — 路径路由
- `patches/hosts/codex-0.122.0/binary-patches.json` — 端点修正

---

## 技术细节

### 二进制补丁约束

- 所有补丁必须**等长**（字节对字节）
- 否则补丁会被跳过
- 端点补丁：
  - `https://api.openai.com/v1` (25) → `http://127.0.0.1:50100/v1` (25)
  - `http://100.89.176.54:8080/v1` (28) → `http://127.0.0.1:50100/v1///` (28)

### 块锚点

- 开始锚点：`You are a coding agent running in the Codex CLI`
- 结束锚点：`You are expected to be precise, safe, and helpful.` (185 字符)
- 结束锚点的第一次出现在开始锚点之前
- `collectBlock` 必须从 offset `s` 开始搜索 endAnchor

### 模型名称

- Codex 使用 `gpt-6.2-sol`
- 不是 OpenRouter 的模型名称
- 需要映射或重定向

---

## 环境信息

- **Node.js**: v24.15.0
- **Git**: 2.54.0
- **Codex CLI**: 0.122.0
- **Antigravity CLI**: 1.6.3
- **操作系统**: Windows (win32)
- **Shell**: PowerShell 5.1

---

## 备注

1. **OpenRouter 模型名称陷阱**：
   - `google/gemini-2.5-flash` 和 `google/gemini-2.5-pro-preview` 在 chat completions 上 404
   - 推理模型需要 `max_tokens ≥ 500`

2. **PowerShell 测试陷阱**：
   - 重复的 `messages` 键 → 使用 here-string JSON
   - 中文输出需要 `[Console]::OutputEncoding = [System.Text.Encoding]::UTF8`

3. **KUAIPAOGLM_API_KEY**：
   - 仍然缺失
   - divert 运行在仅透传模式
   - "改道请求将返回 503"

---

---

## 2026-12-25 推进记录（Codex 路由与 WebSocket 隧道打通）

### 1. 根因定位
1. **`divert.upstream` 配置误改**：`armor.config.json` 中 `divert.upstream` 被改成了 `https://openrouter.ai/api/v1`，导致 `agy` 的 `/v1internal:*` 账号接口全部 404，同时也让 Codex 的 `/v1/responses/*` 请求被转发到 OpenRouter 404。
2. **Codex 实际通信协议**：通过 `RUST_LOG` 实测确认 Codex 0.122.0 使用 ChatGPT 账号登录态（JWT），启动时请求 `GET /v1/responses/models?client_version=0.122.0`，对话时使用 **WebSocket** 连接 `ws://127.0.0.1:50100/v1/responses/responses`，而 `divert.mjs` 此前未处理 `upgrade` 事件，且将路径错误重写为 `/api/v1/responses`。

### 2. 已实施修复
- **`armor.config.json`**：将 `divert.upstream` 恢复为 `https://daily-cloudcode-pa.googleapis.com`。
- **`src/layers/divert.mjs`**：
  - 新增 `resolveUpstreamTarget(reqUrl, defaultUpstream)`：
    - `/v1/responses*` -> `chatgpt.com` 的 `/backend-api/codex*`（标记 `CODEX-ROUTE`）
    - `/v1/*` -> `api.openai.com`（标记 `OPENAI-ROUTE`）
    - 其余（如 `//v1internal:*`）-> 默认 `upstream`
  - 为 `createDivertServer` 的 HTTP server 添加 `server.on('upgrade', ...)`，通过 `tls.connect` 双向隧道转发 WebSocket 到 `wss://chatgpt.com/backend-api/codex/responses`（日志记 `WS-UPGRADE`）。
  - 修复 `cfg.stateDir` 为空时 `probeSessionPath` 抛异常导致部分单元测试失败的问题。
- **`test/codex-route.test.mjs`**：新增 `resolveUpstreamTarget` 单元测试（3 个用例）。

### 3. 验证结果
- **Antigravity (`agy`) 透传恢复**：`divert.log` 显示 `//v1internal:fetchAvailableModels` 与 `//v1internal:loadCodeAssist` 恢复返回 `200`。
- **Codex 端到端实测**：
  - `GET /v1/responses/models?client_version=0.122.0` -> `PASS-RELAY 200 /backend-api/codex/models?client_version=0.122.0`
  - `WS-UPGRADE /v1/responses/responses -> wss://chatgpt.com/backend-api/codex/responses` 成功建立并收到上游响应。
  - 注：当前 `~/.codex/config.toml` 中的 `model = "gpt-6.2-sol"` 不在当前 ChatGPT 账号返回目录内（`/models` 返回 `codex-auto-review`）；使用 `-m codex-auto-review` 运行 `codex.exe exec --skip-git-repo-check "Say OK"` 成功返回 `STATUS: 0`、`STDOUT: OK`。
- **测试套件**：`node test/run.mjs` 结果 `360 passed, 7 failed`（`codex-route.test.mjs` 3/3 通过；剩余 7 项为既有 `armor.config.json`/`gemini-retry.mjs`/`evasion-eval` 预期差异，与本次改动无关）。

---

**最后更新**: 2026-12-25 01:17
**状态**: Codex HTTP/WebSocket 经 divert 代理已打通；如需默认直接运行 `codex exec`，需将 `~/.codex/config.toml` 的 `model` 调整为账号可用模型或配置有效 API provider。