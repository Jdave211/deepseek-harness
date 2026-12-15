/** Apply automation settings copy. */
export const en = {
  automationNav: 'Apply automation',
  automationTitle: 'Apply automation',
  automationDescription: 'Choose how far Apply may run on its own. Model and provider keys stay in Models.',
  automationPermissions: 'Permissions',
  automationLimits: 'Limits',
  automationFullSend: 'Full send',
  automationFullSendHint: 'Submit applications without per-application approval and start a scheduled run on the saved cadence. Turning it off returns to review before submit, and deletes the scheduled run.',
  automationAccountCreation: 'Create accounts when a site requires one',
  automationAccountCreationHint: 'Only on sites with a standing Apply grant.',
  automationCaptcha: 'Solve CAPTCHAs',
  automationCaptchaHint: 'Uses the saved solver key and the weekly UTC budget below.',
  automationForcedOn: 'Always on while full send is enabled.',
  automationCadence: 'Run every (days)', automationCadenceHint: 'Days between scheduled runs.',
  automationPerRun: 'Applications per run', automationPerRunHint: 'New roles one run may apply to.',
  automationWeeklyCap: 'Weekly application cap', automationWeeklyCapHint: 'Submitted applications this UTC week (Monday to Sunday).',
  automationCaptchaBudget: 'CAPTCHA attempts per week', automationCaptchaBudgetHint: 'CAPTCHA attempts this UTC week (Monday to Sunday).',
  automationPrivacy: 'Full send never signs contracts, accepts offers, makes payments, or guesses legal answers. Unknown questions pause only that application.',
  automationSaved: 'Saved.', automationSaveFailed: 'Could not save.',
} as const

/** Chinese copy with the same keys as English. */
export const zh: Record<keyof typeof en, string> = {
  automationNav: '申请自动化',
  automationTitle: '申请自动化',
  automationDescription: '选择 Apply 可以自主执行到哪一步。模型与服务商密钥仍在“模型”中配置。',
  automationPermissions: '权限',
  automationLimits: '限制',
  automationFullSend: '直接提交',
  automationFullSendHint: '无需逐个批准即可提交，并按设定间隔启动定时运行。关闭后回到提交前审核，并删除该定时运行。',
  automationAccountCreation: '网站要求时创建账号',
  automationAccountCreationHint: '仅适用于已有持续 Apply 授权的网站。',
  automationCaptcha: '处理验证码',
  automationCaptchaHint: '使用已保存的验证码服务密钥及下方每周 UTC 预算。',
  automationForcedOn: '直接提交开启时始终启用。',
  automationCadence: '运行间隔（天）', automationCadenceHint: '两次定时运行之间相隔的天数。',
  automationPerRun: '每次申请数量', automationPerRunHint: '单次运行可申请的新职位数量。',
  automationWeeklyCap: '每周申请上限', automationWeeklyCapHint: '本 UTC 周（周一至周日）内提交的申请数量。',
  automationCaptchaBudget: '每周验证码尝试上限', automationCaptchaBudgetHint: '本 UTC 周（周一至周日）内的验证码尝试次数。',
  automationPrivacy: '直接提交不会签署合同、接受 Offer、付款或猜测法律问题的答案。未知问题只会暂停该申请。',
  automationSaved: '已保存。', automationSaveFailed: '无法保存。',
}

/** Locale keys for the Apply automation settings page. */
export type AutomationLocaleKey = keyof typeof en
