# Agent Note: browser settings import and extension entry

Status: implemented

[English](2026-12-12-browser-settings-import.md) | 中文

## Problem

浏览器设置页原先只显示当前页面来源和远程连接入口。参考布局改为提供按浏览器列出的导入列表、扩展入口、链接打开方式开关以及高级披露区。Electron 没有跨浏览器导入 API，应用内浏览器没有书签管理器，而产品可打开的扩展入口是未打包扩展的 `session.loadExtension`，不是 Chrome 应用商店安装。只列出浏览器却无法导入，或谎称扩展已安装的页面，都会成为无处可用的控件。

## Decision

书签导入仅在桌面版提供，并把目标网址复制进 employment 自有的存储。Electron 主进程扫描 `/Applications`、`/System/Applications` 和 `~/Applications` 中已知 Chromium 系列的应用包以及 Safari，读取各配置文件的 `Bookmarks` JSON 或 Safari 的 `Bookmarks.plist`，把 HTTP(S) 条目（标题与网址）通过原子写入和一次文件锁保存在 `userData/employment/browser-bookmarks.json`。Chromium 配置文件的显示名称来自浏览器的 `Local State` `profile.info_cache`，因此页面显示 Dia Personal、Dia Startup 这类行，而不是目录名。再次导入相同网址时，这些条目会报告为已跳过。

渲染进程通过 `dshDesktop.bookmarks` 预加载桥获取来源，页面按可读取数量列出它们。文件存在但无法读取的配置文件仍会列出，并显示权限或读取失败原因且禁用导入操作；macOS 在未授予完全磁盘访问权限时会拒绝读取 Safari 文件，此时导入按钮永远不会成功。导入的书签在同一页面列出，并按已保存的链接偏好打开。

页面复用可持久化的 `ui-chat` `linkOpening` 字段作为**在 employment 中打开链接**开关；选择它会写入 Chat 链接处理器和现有通用设置行使用的同一偏好。Chat 普通链接原本就让 Shift 单击落到原生目标，这正是开关说明所描述的行为。

扩展入口在有会话可承载标签页时于右侧栏浏览器打开 `https://chromewebstore.google.com/`，否则在新标签页打开。页面明确说明应用内不支持安装扩展，因此**添加**从不声称完成了安装。高级披露区只包含真实控件：当前来源、现有远程连接分区，以及站点权限、浏览数据和 Cookie 文件的只读说明。

## Alternatives considered

**把书签写入应用内浏览器的最近访问。** 起始页只保留五条作为启动台，整个书签文件会被截断并挤掉最近页面。独立存储列表能保留每个导入网址，并让结果可验证。

**等到完整书签管理器出现后再导入。** Electron 没有导入 API，产品也没有书签界面；等待会让参考中的导入分区空置。导入到自有存储让页面拥有真实的动作，也为将来的管理器留下同一份数据。

**通过 `session.loadExtension` 安装扩展。** 商店页面无法向 Electron 安装，未打包加载还需要目录选择器和按分区的持久化。参考动作是**添加**，因此它打开商店，页面说明限制，而不是提供另一条没有持久化的路径。

**把来源行改成页面来源开关。** 来源是事实而非偏好；页面把它留在高级区。

## Consequences

导入只读取 Chromium 系列的 JSON 书签文件和 Safari 的 plist。不会导入 Firefox 的 `places.sqlite`、Arc 的存储或扩展自带书签，Safari 需要完全磁盘访问权限。导入是一次性复制，不与来源浏览器持续同步。书签存储仅存在于桌面版本地，不属于宿主设置文档，因此 Web 客户端的导入分区只有不可用提示。提供方页面上的品牌标记仍是基于固定 `simple-icons` 集合的本地展示，接近黑色或中性色的品牌色改用当前标签颜色。
