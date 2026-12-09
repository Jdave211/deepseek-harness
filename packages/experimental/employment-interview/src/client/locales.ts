/** Interview capture copy shared by the composer control and the Plugins section. */
export const en = {
  record: 'Record interview', recording: 'Recording', stop: 'Stop and save', starting: 'Starting microphone…',
  permission: 'Microphone access was denied. Grant it in System Settings and try again.',
  unavailable: 'This device cannot record audio.', saveFailed: 'The recording could not be saved.',
  desktopOnly: 'Record interviews in the Employment desktop application.',
  library: 'Saved recordings', empty: 'No recordings saved.', play: 'Play', delete: 'Delete',
  minutes: '{minutes} min', seconds: '{seconds} s', size: '{size} MB', saved: 'Saved {title}.',
  deleteFailed: 'The recording could not be deleted.', loading: 'Loading',
} as const
/** Chinese copy with the same keys as English. */
export const zh: Record<keyof typeof en, string> = {
  record: '录制面试', recording: '录制中', stop: '停止并保存', starting: '正在启用麦克风…',
  permission: '麦克风访问被拒绝。请在系统设置中授权后重试。',
  unavailable: '此设备无法录制音频。', saveFailed: '录音保存失败。',
  desktopOnly: '请在 Employment 桌面应用中录制面试。',
  library: '已保存的录音', empty: '暂无录音。', play: '播放', delete: '删除',
  minutes: '{minutes} 分钟', seconds: '{seconds} 秒', size: '{size} MB', saved: '已保存 {title}。',
  deleteFailed: '无法删除录音。', loading: '加载中',
}
/** Locale namespace keys for this package. */
export type InterviewLocaleKey = keyof typeof en
