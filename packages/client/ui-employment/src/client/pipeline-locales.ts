/** Employment pipeline copy. */
export const en = {
  title: 'Application pipeline', open: 'Open pipeline',
  chartLabel: 'Application flow by stage',
  total: '{count} applied', applied: 'Applied', replied: 'Replied', noReply: 'No reply', rejectedEarly: 'Rejected early',
  initial: 'Initial interviews', tooLate: 'Replied too late',
  task: 'Task requested', noTask: 'No task required', rejectedByMe: 'Rejected by me', rejectedInterview: 'Rejected after interview',
  final: 'Final interviews', offer: 'Offer received', rejectedBeforeOffer: 'Rejected before offer',
  accepted: 'Accepted', rejectedOffer: 'Rejected offer',
  columnApplied: 'Applied', columnReply: 'Reply', columnInterview: 'Interview', columnTask: 'Task',
  columnFinal: 'Final', columnOffer: 'Offer', columnOutcome: 'Outcome',
  allTime: 'All time',
  selectionTitle: 'Selected stage', emptySelection: 'No applications in this stage for the selected period.',
  appliedOn: 'Applied', zoomIn: 'Zoom in', zoomOut: 'Zoom out', timeline: 'Timeline',
  shortReplied: 'Replied', shortNoReply: 'No reply', shortRejectedEarly: 'Rejected',
  shortInitial: 'Initial', shortTooLate: 'Too late', shortTask: 'Task', shortNoTask: 'No task',
  shortRejectedByMe: 'Declined', shortRejectedInterview: 'Rejected', shortFinal: 'Final', shortOffer: 'Offer',
  shortRejectedBeforeOffer: 'No offer',
  close: 'Close', miniTitle: 'Pipeline', miniHint: 'Interactive map',
} as const
/** Chinese copy with the same keys as English. */
export const zh: Record<keyof typeof en, string> = {
  title: '申请流程', open: '打开流程图',
  chartLabel: '按阶段划分的申请流向',
  total: '已申请 {count}', applied: '已申请', replied: '已回复', noReply: '未回复', rejectedEarly: '早筛被拒',
  initial: '初面', tooLate: '回复过晚',
  task: '需完成任务', noTask: '无需任务', rejectedByMe: '我拒绝', rejectedInterview: '面试后被拒',
  final: '终面', offer: '收到录用', rejectedBeforeOffer: '录用前被拒',
  accepted: '已接受', rejectedOffer: '拒绝录用',
  columnApplied: '申请', columnReply: '回复', columnInterview: '面试', columnTask: '任务',
  columnFinal: '终面', columnOffer: '录用', columnOutcome: '结果',
  allTime: '全部时间',
  selectionTitle: '所选阶段', emptySelection: '所选时间范围内此阶段没有申请。',
  appliedOn: '申请时间', zoomIn: '放大', zoomOut: '缩小', timeline: '时间线',
  shortReplied: '已回复', shortNoReply: '未回复', shortRejectedEarly: '被拒',
  shortInitial: '初面', shortTooLate: '过晚', shortTask: '任务', shortNoTask: '无任务',
  shortRejectedByMe: '我拒', shortRejectedInterview: '被拒', shortFinal: '终面', shortOffer: '录用',
  shortRejectedBeforeOffer: '未录用',
  close: '关闭', miniTitle: '流程', miniHint: '交互地图',
}
/** Locale namespace keys for the pipeline. */
export type PipelineLocaleKey = keyof typeof en
