/** Apply automation settings copy. */
export const en = {
  automationNav: 'Apply automation',
  automationTitle: 'Apply automation',
  automationDescription: 'Choose how far Apply may run on its own. Model and provider keys stay in Models.',
  automationMode: 'Autonomy',
  automationReview: 'Review before submit', automationFullSend: 'Full send',
  automationReviewHint: 'Submit after you approve each application.',
  automationFullSendHint: 'Submit without per-application approval and run on the saved cadence, within the limits below.',
  automationAccountCreation: 'Create accounts when a site requires one',
  automationAccountCreationHint: 'Only on sites with a standing Apply grant.',
  automationCaptcha: 'Solve CAPTCHAs', automationCaptchaHint: 'Uses the saved solver key and the weekly budget below. Off by default.',
  automationCadence: 'Run every (days)', automationPerRun: 'Applications per run',
  automationWeeklyCap: 'Weekly application cap', automationCaptchaBudget: 'CAPTCHA attempts per week',
  automationPrivacy: 'Full send never signs contracts, accepts offers, makes payments, or guesses legal answers. Unknown questions pause only that application.',
  automationSaved: 'Saved.', automationSaveFailed: 'Could not save.',
} as const

/** Chinese copy with the same keys as English. */
export const zh: Record<keyof typeof en, string> = {
  automationNav: '申请自动化',
  automationTitle: '申请自动化',
  automationDescription: '选择 Apply 可以自主执行到哪一步。模型与服务商密钥仍在“模型”中配置。',
  automationMode: '自主程度',
  automationReview: '提交前审核', automationFullSend: '直接提交',
  automationReviewHint: '每个申请经你批准后再提交。',
  automationFullSendHint: '在以下限制内无需逐个批准，并按设定间隔自动运行。',
  automationAccountCreation: '网站要求时创建账号',
  automationAccountCreationHint: '仅适用于已有持续 Apply 授权的网站。',
  automationCaptcha: '处理验证码', automationCaptchaHint: '使用已保存的验证码服务密钥及下方每周预算。默认关闭。',
  automationCadence: '运行间隔（天）', automationPerRun: '每次申请数量',
  automationWeeklyCap: '每周申请上限', automationCaptchaBudget: '每周验证码尝试上限',
  automationPrivacy: '直接提交不会签署合同、接受 Offer、付款或猜测法律问题的答案。未知问题只会暂停该申请。',
  automationSaved: '已保存。', automationSaveFailed: '无法保存。',
}

/** Locale keys for the Apply automation settings page. */
export type AutomationLocaleKey = keyof typeof en
