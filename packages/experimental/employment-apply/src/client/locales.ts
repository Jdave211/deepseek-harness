/** Apply setup copy. */
export const en = {
  googleSetup: 'Advanced Google app setup', googleHelp: 'Users connect their own Google accounts with the account button. App maintainers and self-hosters can configure the app registration here once, using a Google Desktop OAuth client JSON or its client ID and optional secret.',
  clientId: 'Google client ID', clientSecret: 'Client secret, if required', saveConnection: 'Save connection setup',
  importGoogle: 'Import Google client JSON', setupGuide: 'Google setup guide', agentmailKey: 'Use an AgentMail API key instead',
  agentmailHelp: 'Connect with the account button, or save your own AgentMail API key here.', apiKey: 'API key', useOAuth: 'Use account connection',
  title: 'Apply capabilities', desktop: 'Open Employment on desktop to manage passwords and application permissions.',
  passwords: 'Hidden passwords', passwordHelp: 'Save a password or solver key here. The agent receives a reference and fills passwords only on the saved site. Values stay out of chat and the clipboard.',
  label: 'Account label', origin: 'Site origin', password: 'Password or API key', captchaKey: 'This is a 2Captcha API key',
  save: 'Save hidden value', remove: 'Delete', grants: 'Standing permissions',
  grantHelp: 'Allow these actions on one exact site without asking again, until the time or action limit is reached. CAPTCHA attempts may use paid provider credit. Unknown outcomes must be reconciled before retrying.',
  signup: 'Create accounts', apply: 'Fill and submit applications', captcha: 'Solve CAPTCHA', hours: 'Valid for hours',
  maxActions: 'Maximum actions', maxCaptcha: 'Maximum CAPTCHA attempts', grant: 'Save permission', revoke: 'Revoke',
  resumes: 'Resume templates', resumeHelp: 'Import the source PDF once. Resume tools prioritize its existing content for each listing and generate a separate PDF with an audit and rendered preview.',
  importResume: 'Import PDF', noSecrets: 'No hidden values saved.', noGrants: 'No standing permissions.', noResumes: 'No resume templates imported.',
  saved: 'Saved.', failed: 'Could not save. Check the fields and that OS encryption is available.', loading: 'Loading',
  used: 'Used', expires: 'Expires', privacy: 'Protected Apply mode blocks arbitrary shell, file-editing and browser-evaluation tools. Use a packaged app for stronger isolation from development tools and other programs on your computer.',
} as const
/** Chinese setup copy with the same keys as English. */
export const zh: Record<keyof typeof en, string> = {
  googleSetup: '高级 Google 应用设置', googleHelp: '用户通过账号按钮连接自己的 Google 账号。应用维护者和自部署用户可在此使用 Google 桌面 OAuth 客户端 JSON 或客户端 ID 与可选密钥，完成一次性应用注册配置。',
  clientId: 'Google 客户端 ID', clientSecret: '客户端密钥（如需）', saveConnection: '保存连接设置', importGoogle: '导入 Google 客户端 JSON',
  setupGuide: 'Google 设置指南', agentmailKey: '改用 AgentMail API 密钥', agentmailHelp: '通过账号按钮连接，或在此保存自己的 AgentMail API 密钥。',
  apiKey: 'API 密钥', useOAuth: '使用账号连接',
  title: '申请能力', desktop: '请在桌面版 Employment 中管理密码与申请权限。',
  passwords: '隐藏密码', passwordHelp: '在此保存密码或验证码服务密钥。智能体仅收到引用，并且只能在保存的网站填写密码。值不会进入对话或剪贴板。',
  label: '账号标签', origin: '网站来源', password: '密码或 API 密钥', captchaKey: '这是 2Captcha API 密钥',
  save: '保存隐藏值', remove: '删除', grants: '持续授权',
  grantHelp: '在一个精确网站来源上授权以下操作，时间或次数用尽前无需逐次确认。验证码处理可能消耗服务商余额。不确定结果需核对后再重试。',
  signup: '创建账号', apply: '填写并提交申请', captcha: '处理验证码', hours: '有效小时数',
  maxActions: '操作次数上限', maxCaptcha: '验证码尝试上限', grant: '保存授权', revoke: '撤销',
  resumes: '简历模板', resumeHelp: '导入原始 PDF 后，简历工具可按职位描述优先排列已有内容，并生成附带审计及渲染预览的新 PDF。',
  importResume: '导入 PDF', noSecrets: '尚未保存隐藏值。', noGrants: '尚无持续授权。', noResumes: '尚未导入简历模板。',
  saved: '已保存。', failed: '无法保存。请检查字段及操作系统加密功能。', loading: '正在加载',
  used: '已用', expires: '到期', privacy: '受保护的 Apply 模式会阻止任意 shell、文件编辑与浏览器代码执行工具。打包应用可提供更强的隔离，降低开发工具或其他本机程序的访问风险。',
}
/** Keys available to the setup components. */
export type ApplyLocaleKey = keyof typeof en
