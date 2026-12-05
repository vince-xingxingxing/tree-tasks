# 发布 Task Forest 到 Obsidian 社区目录

本文按 **2026-12 的 Obsidian Community Directory 流程**整理。旧的“向 `obsidianmd/obsidian-releases` 提 PR、修改 `community-plugins.json`”流程已经被社区目录网页取代；现在提交入口是 [community.obsidian.md](https://community.obsidian.md)。

参考官方文档：

- [Submit your plugin](https://docs.obsidian.md/plugins/releasing/submit-plugin)
- [Submission requirements for plugins](https://docs.obsidian.md/community-directory/submission-requirements-for-plugins)
- [Developer policies](https://docs.obsidian.md/community-directory/developer-policies)
- [Manifest](https://docs.obsidian.md/Manifest)
- [Community directory setup](https://docs.obsidian.md/community-directory/set-up-and-claim)

## 当前项目已经准备好的部分

- 插件 ID：`task-forest`（目录中当前未发现同名 ID）
- 名称：`Task Forest`
- 版本：`1.2.0`（SemVer，`x.y.z`）
- 最低 Obsidian 版本：`1.7.2`
  - 原因之一：文件夹选择器使用了 `Vault.getAllFolders()`，该 API 自 Obsidian 1.6.6 起提供。
- `manifest.json`、`README.md`、`LICENSE`、`versions.json` 位于仓库根目录
- 生产构建命令：`npm run build`
- 发布包：`npm run package` → `dist/task-forest/` 和 `dist/task-forest-1.2.0.zip`
- 插件不联网、不包含广告、遥测或自动更新逻辑

## 当前状态（2026-12-05）

- 公开仓库已推送：<https://github.com/vince-xingxingxing/tree-tasks>（`main`，commit `5ec4a82`）
- GitHub Release `1.2.0` 已发布，附件为 `main.js` / `manifest.json` / `styles.css`：
  <https://github.com/vince-xingxingxing/tree-tasks/releases/tag/1.2.0>
- Release 由 GitHub Actions 构建并带 artifact attestation；附件与本地构建产物 sha256 一致
- **剩余步骤**：在 [community.obsidian.md](https://community.obsidian.md) 用 Obsidian 账号提交（见第 3 节）

## 1. 创建公开 GitHub 仓库（已完成）

仓库为 **public**：<https://github.com/vince-xingxingxing/tree-tasks>，默认分支 `main`。

首次推送（新仓库为空时）：

```bash
cd <本地项目目录>

git remote add origin https://github.com/vince-xingxingxing/tree-tasks.git
git push -u origin main
```

> 如果 `github.com` 直连超时，可临时走本地代理：
> `HTTPS_PROXY=http://127.0.0.1:7897 git push -u origin main`

后续更新只需要 `git push`，不需要重建仓库。

仓库根目录至少需要：

```text
README.md
LICENSE
manifest.json
package.json
src/
styles.css
```

> `main.js` 在 `.gitignore` 中，不需要提交到源码仓库；它作为 GitHub Release 的附件发布。

## 2. 构建并创建 GitHub Release（已完成，1.2.0）

```bash
npm ci
npm test
npm run package
```

确认根目录的 `main.js` 与 `dist/task-forest/main.js` 一致：

```bash
cmp main.js dist/task-forest/main.js
```

在 GitHub 仓库中创建 Release：

- **Tag**：`1.2.0`（必须与 `manifest.json` 的 `version` 完全一致，不要写成 `v1.0.0`）
- **Target**：`main`
- **Title / Description**：随意填写
- **附件**：分别上传以下三个文件，不要只上传 zip：
  - `dist/task-forest/main.js`
  - `dist/task-forest/manifest.json`
  - `dist/task-forest/styles.css`

`dist/task-forest-1.2.0.zip` 只适合手动安装，不是社区目录要求的 Release 资产。

## 3. 提交到社区目录

1. 打开 [community.obsidian.md](https://community.obsidian.md)，用 Obsidian 账号登录。
2. 在 Profile 中连接 GitHub 账号（只读权限，用于确认仓库归属）。
3. 进入 **Plugins → New plugin**。
4. 填入公开 GitHub 仓库 URL：
   ```text
   https://github.com/vince-xingxingxing/tree-tasks
   ```
5. 选择 Owner，阅读并同意 Developer policies，确认后续会继续维护。
6. 提交，等待自动审核结果。

目录读取的是 **默认分支 HEAD 上的 `manifest.json`**，所以提交前必须确认它已经 commit 并 push。

提交时各个字段直接沿用 `manifest.json`：`Task Forest` / `task-forest` / `1.2.0` / `1.7.2` / 一句话描述。无需另外填写长简介，列表页的摘要取自 `README.md`。

## 4. 处理审核反馈

- 自动审核会在目录后台给出问题项；按提示修改仓库。
- 修复后需要：
  1. 更新 `manifest.json` 的 `version`
  2. 更新 `package.json` 和 `versions.json`
  3. 重新 build
  4. 创建新的 GitHub Release（tag 与新版本一致）
  5. 在目录后台更新/重新提交
- 通过后，用户就能在 Obsidian 的 **第三方插件 → 浏览** 中搜索 **Task Forest** 安装。

## 5. 发布后的更新

首次发布后，不需要为每个版本重新提交目录。以后只需：

1. 修改 `manifest.json` 的 `version`
2. 更新 `versions.json` 和 `package.json`
3. build + 创建对应 tag 的 GitHub Release，上传 `main.js`、`manifest.json`、`styles.css`
4. 用户在 Obsidian 中检查更新即可

## 常见失败原因

- **Release tag 与 manifest version 不一致**
- **Release 只上传了 zip，没有 `main.js` / `manifest.json`**
- **manifest 只在本地修改，没有 push 到默认分支**
- **ID 含大写、下划线、`obsidian`，或以 `plugin` 结尾**
- **名称包含 emoji、特殊符号或 “Plugin”**
- **description 超过 250 字符、没有句号或包含 emoji**
- **声明的最低版本低于实际使用的 API**
- **README 或 LICENSE 缺失**
- **插件使用 Node/Electron API 但 `isDesktopOnly` 为 false**

## 当前 manifest 参考

```json
{
  "id": "task-forest",
  "name": "Task Forest",
  "version": "1.2.0",
  "minAppVersion": "1.7.2",
  "description": "Collect checkbox tasks from your vault into a tree with states, tags, dates, and people.",
  "author": "Vince",
  "isDesktopOnly": false
}
```
