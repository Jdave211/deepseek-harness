/** Employment pipeline copy. */
export const en = {
  title: 'Application pipeline', open: 'Open pipeline',
  chartLabel: 'Application flow by stage',
  total: '{count} applied', applied: 'Applied', replied: 'Replied', noReply: 'No reply', rejectedEarly: 'Rejected',
  initial: 'Initial interviews', tooLate: 'Replied too late',
  task: 'Task requested', noTask: 'No task required', rejectedByMe: 'Rejected by me', rejectedInterview: 'Rejections',
  final: 'Final interviews', offer: 'Offer received', rejectedBeforeOffer: 'Rejected before offer',
  accepted: 'Accepted', rejectedOffer: 'Rejected',
  rangeAll: 'All time', range5w: '5 weeks', range30d: '30 days', range7d: '7 days',
  selectionTitle: 'Selected stage', emptySelection: 'No applications in this stage for the selected period.',
  company: 'Company', role: 'Role', appliedOn: 'Applied', zoomHint: 'Double-click a stage to zoom.',
  resetZoom: 'Reset zoom', close: 'Close', miniTitle: 'Pipeline', miniHint: 'Interactive map',
} as const
/** Chinese copy with the same keys as English. */
export const zh: Record<keyof typeof en, string> = {
  title: '申请流程', open: '打开流程图',
  chartLabel: '按阶段划分的申请流向',
  total: '已申请 {count}', applied: '已申请', replied: '已回复', noReply: '未回复', rejectedEarly: '被拒',
  initial: '初面', tooLate: '回复过晚',
  task: '需完成任务', noTask: '无需任务', rejectedByMe: '我拒绝', rejectedInterview: '被拒',
  final: '终面', offer: '收到录用', rejectedBeforeOffer: '录用前被拒',
  accepted: '已接受', rejectedOffer: '拒绝录用',
  rangeAll: '全部时间', range5w: '5 周', range30d: '30 天', range7d: '7 天',
  selectionTitle: '所选阶段', emptySelection: '所选时间范围内此阶段没有申请。',
  company: '公司', role: '职位', appliedOn: '申请时间', zoomHint: '双击阶段可放大。',
  resetZoom: '重置缩放', close: '关闭', miniTitle: '流程', miniHint: '交互地图',
}
/** Locale namespace keys for the pipeline. */
export type PipelineLocaleKey = keyof typeof en
