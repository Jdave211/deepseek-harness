---
description: "Apply 自动化的自主模式、直接提交权限与运行限制。"
kind: "package-reference"
---

# @deepseek-ai/dsh-employment-automation

[English](README.md) | 中文

<a id="summary"></a>
## 概述

设置 → 偏好设置 → 申请自动化保存自主权；插件 → 申请能力管理可选的隐藏值与已导入简历。“直接提交”无需批准即可提交、启用创建账号与验证码处理，并启用一个周期性计划任务；关闭后回到强制审核并删除该任务。限制行设置运行间隔、每次运行上限、每周上限、验证码尝试、求解器、费用上限及预填价格元数据；默认使用模型视觉，付费 2Captcha 只需保存密钥，禁用求解器则手动完成。浏览器操作无需按网站设置。模型密钥仍在“模型”中配置。此包不新增工具。

<a id="table-of-contents"></a>
## 目录

- [使用此包](#use-this-package)
- [了解实现](#understand-the-implementation)
- [进一步探索](#further-exploration)
- [模型体验](#model-experience)
- [已知限制与后续工作](#known-limitations-and-deferred-work)
- [开发备注](#dev-note)

<a id="use-this-package"></a>
## 使用此包

在 Employment 桌面应用中打开设置 → 偏好设置 → 申请自动化。开启“直接提交”即可无需批准提交；开启期间创建账号与处理验证码两行固定为开启，下方限制依然生效。验证码处理默认使用模型视觉：所选图像模型读取 `browser_screenshot` 截图并用 `browser_click_at` 点击验证控件。付费 2Captcha 使用已预填价格与费用默认值并保存密钥，也可选择本地/开源端点；将求解器设为禁用以手动完成。关闭“直接提交”后回到审核：`apply_submit` 会拒绝提交，直到重新开启直接提交；两项权限可自行选择。页面会通过配置文档保存每次修改。

直接提交会在“自动化任务”页保留一个周期性任务，每隔数天向新的 Apply 会话投递一次。切回“提交前审核”会删除该任务；你自己创建的计划任务不会被动到。

这些值只是策略：Apply 仍需要已连接且支持工具调用的模型，而浏览器操作与创建账号已在配置限制内获得授权。

<a id="understand-the-implementation"></a>
## 了解实现

<details>
<summary>实现细节</summary>

Host 入口声明可变的 Schemastery 配置，设置服务因此会投影它。浏览器端注册 `settings.general.group` 偏好设置分组，并通过 `configForms` 写入字段；它还注册插件页的“申请能力”区块，并挂载向流程图提供已保存申请记录的 `apply` Remote。此包只有一个顶层入口，因此这些浏览器注册在启动时即加载，而 Apply 工具本身仍在各会话 preset 内运行。每次启动和每次保存时，Host 都会校准唯一一个受管计划任务：`employment_automation` 数据域记录任务标识与策略签名，因此策略未变时不写入，限制变化时改写已保存的指令。直接提交以 `apply` preset 新建会话作为投递目标。指令以文字形式携带限制值，并且只点名 Apply 能力清单允许的工具，覆盖职位获取、账号状态、匹配、简历定制、表单草稿、提交与对账；答案库与申请记录由 Apply 工具负责。挂载 Employment 通知服务时，观察到受管任务的新投递回执会发送一条去重的 `scheduled_run_delivered` 通知，链接到 Schedule 任务及其目标 Session，重启后同样如此。

</details>

<a id="further-exploration"></a>
## 进一步探索

- [Employment](../../../employment/README.zh.md)
- [Apply 能力](../employment-apply/README.zh.md)

<a id="model-experience"></a>
## 模型体验

### 定时运行指令

#### 模型看到的内容

直接提交会在每次触发时向一个新的 Apply 会话投递一条指令。指令写明当前的每次运行与每周上限、允许创建账号，并说明验证码处理使用已配置的模型视觉、付费或本地方案及已预填或调整的定价依据且不超过已保存的尝试和费用预算（否则手动完成），只点名 Apply 能力清单允许的工具，并保留未知答案只阻塞对应草稿并加入 `apply_answers` 待补清单的规则。

#### Token 影响

每次触发都会把该指令作为一条新的用户消息写入新会话；在设置页修改限制会替换后续触发所携带的已保存指令。

#### KV 缓存影响

无；该指令是每个会话中的一条用户消息，不构成可复用的请求前缀。

## 已知限制与后续工作

<a id="known-limitations-and-deferred-work"></a>

- 此包把限制写入运行指令，并以 `applyPolicy` 服务发布；Apply 工具据此推导每周、每次运行与验证码尝试/费用预算，动作账本在派发时、任何服务商或页面操作前原子地强制执行这些预算。每周提交、验证码尝试与验证码费用预算按 UTC 周一至周日划分，每次运行上限按执行该次运行的 Session 记录。未挂载自动化策略的组合，其派发预算不设上限。职位与答案属于 Apply 各包。
- 只有 Host 运行中且已连接支持工具调用的模型时才会执行。
- 每个 Host 只有一个受管任务。切回提交前审核会删除它；你自己创建的任务不受影响。
- 直接提交模式不会提供模型凭据或验证码余额。

<a id="dev-note"></a>
### 开发备注

<details>
<summary>维护者上下文</summary>

配置字段必须保持可变。设置服务会排除普通配置，非可变字段会使页面消失。

</details>
