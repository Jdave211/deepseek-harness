/** Career Harness notification copy keyed by notification kind. @module */
import type { NotificationKind } from '../types.ts'

/** English Career Harness notification copy. */
export const en = {
  open: 'Open',
  acknowledge: 'Acknowledge',
  'scheduled_run_delivered.title': 'Scheduled Apply run started',
  'scheduled_run_delivered.body': 'A scheduled Apply run was delivered to a new session.',
  'apply_submission_unknown.title': 'Application submission needs reconciliation',
  'apply_submission_unknown.body': 'A submission outcome is unknown. Reconcile it from portal receipt evidence before retrying.',
  'outbound_send_unknown.title': 'Outbound message needs reconciliation',
  'outbound_send_unknown.body': 'A send outcome is unknown. Check provider evidence before retrying.',
  'draft_blocked.title': 'Application draft blocked',
  'draft_blocked.body': 'A saved draft is missing an answer required before submission.',
  'captcha_budget_exhausted.title': 'CAPTCHA budget exhausted',
  'captcha_budget_exhausted.body': 'No CAPTCHA attempt was started because this week’s budget is used up.',
  'interview_recording_completed.title': 'Interview recording saved',
  'interview_recording_completed.body': 'A local interview recording is ready for playback.',
  'interview_transcription_completed.title': 'Interview transcription ready',
  'interview_transcription_completed.body': 'The transcript is saved beside the interview recording.',
} as const

/** Chinese notification copy with the same keys as English. */
export const zh: Record<keyof typeof en, string> = {
  open: '打开',
  acknowledge: '确认',
  'scheduled_run_delivered.title': '定时申请运行已启动',
  'scheduled_run_delivered.body': '一次定时申请运行已投递到新会话。',
  'apply_submission_unknown.title': '申请提交需要核对',
  'apply_submission_unknown.body': '提交结果未知。请先根据招聘网站回执证据核对，再决定是否重试。',
  'outbound_send_unknown.title': '外联消息需要核对',
  'outbound_send_unknown.body': '发送结果未知。请先检查服务商证据再重试。',
  'draft_blocked.title': '申请草稿已阻塞',
  'draft_blocked.body': '已保存的草稿缺少提交前必须回答的问题。',
  'captcha_budget_exhausted.title': '验证码预算已用尽',
  'captcha_budget_exhausted.body': '本周验证码预算已用尽，因此没有开始新的验证码尝试。',
  'interview_recording_completed.title': '面试录音已保存',
  'interview_recording_completed.body': '本地面试录音已可回放。',
  'interview_transcription_completed.title': '面试转录已就绪',
  'interview_transcription_completed.body': '转录文本已保存到面试录音旁边。',
}

/** Japanese copy with the same keys as English. */
export const ja: Record<keyof typeof en, string> = {
  open: '開く',
  acknowledge: '確認',
  'scheduled_run_delivered.title': '定期 Apply 実行が開始されました',
  'scheduled_run_delivered.body': '定期 Apply 実行が新しいセッションに配信されました。',
  'apply_submission_unknown.title': '応募の提出を照合する必要があります',
  'apply_submission_unknown.body': '提出結果が不明です。再試行する前にポータルの受領証拠から照合してください。',
  'outbound_send_unknown.title': '送信メッセージを照合する必要があります',
  'outbound_send_unknown.body': '送信結果が不明です。再試行する前にプロバイダーの証拠を確認してください。',
  'draft_blocked.title': '応募下書きが保留されました',
  'draft_blocked.body': '保存された下書きに提出前に必須の回答がありません。',
  'captcha_budget_exhausted.title': 'CAPTCHA 予算を使い切りました',
  'captcha_budget_exhausted.body': '今週の予算を使い切ったため、CAPTCHA 試行は開始されませんでした。',
  'interview_recording_completed.title': '面接の録音を保存しました',
  'interview_recording_completed.body': 'ローカルの面接録音を再生できます。',
  'interview_transcription_completed.title': '面接の文字起こしの準備ができました',
  'interview_transcription_completed.body': '文字起こしは面接録音の隣に保存されました。',
}
/** Spanish copy with the same keys as English. */
export const es: Record<keyof typeof en, string> = {
  open: 'Abrir',
  acknowledge: 'Confirmar',
  'scheduled_run_delivered.title': 'Se inició una ejecución programada de Apply',
  'scheduled_run_delivered.body': 'Se entregó una ejecución programada de Apply a una nueva sesión.',
  'apply_submission_unknown.title': 'La postulación requiere reconciliación',
  'apply_submission_unknown.body': 'El resultado de la postulación es desconocido. Reconcilíalo con la evidencia de recibo del portal antes de reintentar.',
  'outbound_send_unknown.title': 'El mensaje saliente requiere reconciliación',
  'outbound_send_unknown.body': 'El resultado del envío es desconocido. Comprueba la evidencia del proveedor antes de reintentar.',
  'draft_blocked.title': 'Borrador de postulación bloqueado',
  'draft_blocked.body': 'A un borrador guardado le falta una respuesta obligatoria antes de enviarlo.',
  'captcha_budget_exhausted.title': 'Presupuesto de CAPTCHA agotado',
  'captcha_budget_exhausted.body': 'No se inició ningún intento de CAPTCHA porque se agotó el presupuesto de esta semana.',
  'interview_recording_completed.title': 'Grabación de entrevista guardada',
  'interview_recording_completed.body': 'La grabación local de la entrevista está lista para reproducción.',
  'interview_transcription_completed.title': 'Transcripción de entrevista lista',
  'interview_transcription_completed.body': 'La transcripción se guardó junto a la grabación de la entrevista.',
}
/** French copy with the same keys as English. */
export const fr: Record<keyof typeof en, string> = {
  open: 'Ouvrir',
  acknowledge: 'Confirmer',
  'scheduled_run_delivered.title': 'Exécution planifiée d’Apply démarrée',
  'scheduled_run_delivered.body': 'Une exécution planifiée d’Apply a été diffusée dans une nouvelle session.',
  'apply_submission_unknown.title': 'La candidature envoyée doit être rapprochée',
  'apply_submission_unknown.body': 'Le résultat de l’envoi est inconnu. Rapprochez-le des preuves de réception du portail avant de réessayer.',
  'outbound_send_unknown.title': 'Le message sortant doit être rapproché',
  'outbound_send_unknown.body': 'Le résultat de l’envoi est inconnu. Vérifiez les preuves du fournisseur avant de réessayer.',
  'draft_blocked.title': 'Brouillon de candidature bloqué',
  'draft_blocked.body': 'Un brouillon enregistré attend une réponse obligatoire avant l’envoi.',
  'captcha_budget_exhausted.title': 'Budget CAPTCHA épuisé',
  'captcha_budget_exhausted.body': 'Aucune tentative CAPTCHA n’a été lancée car le budget de cette semaine est épuisé.',
  'interview_recording_completed.title': 'Enregistrement d’entretien enregistré',
  'interview_recording_completed.body': 'Un enregistrement local d’entretien est prêt à être relu.',
  'interview_transcription_completed.title': 'Transcription d’entretien prête',
  'interview_transcription_completed.body': 'La transcription est enregistrée à côté de l’enregistrement de l’entretien.',
}
/** German copy with the same keys as English. */
export const de: Record<keyof typeof en, string> = {
  open: 'Öffnen',
  acknowledge: 'Bestätigen',
  'scheduled_run_delivered.title': 'Geplanter Apply-Lauf gestartet',
  'scheduled_run_delivered.body': 'Ein geplanter Apply-Lauf wurde an eine neue Sitzung zugestellt.',
  'apply_submission_unknown.title': 'Bewerbungseinreichung muss abgeglichen werden',
  'apply_submission_unknown.body': 'Das Ergebnis der Einreichung ist unbekannt. Gleichen Sie es vor einem erneuten Versuch mit dem Portalbeleg ab.',
  'outbound_send_unknown.title': 'Ausgehende Nachricht muss abgeglichen werden',
  'outbound_send_unknown.body': 'Das Sendeergebnis ist unbekannt. Prüfen Sie vor einem erneuten Versuch die Anbieternachweise.',
  'draft_blocked.title': 'Bewerbungsentwurf blockiert',
  'draft_blocked.body': 'Einem gespeicherten Entwurf fehlt eine vor dem Einreichen erforderliche Antwort.',
  'captcha_budget_exhausted.title': 'CAPTCHA-Budget ausgeschöpft',
  'captcha_budget_exhausted.body': 'Es wurde kein CAPTCHA-Versuch gestartet, da das Budget dieser Woche aufgebraucht ist.',
  'interview_recording_completed.title': 'Interviewaufnahme gespeichert',
  'interview_recording_completed.body': 'Eine lokale Interviewaufnahme steht zur Wiedergabe bereit.',
  'interview_transcription_completed.title': 'Interviewtranskript bereit',
  'interview_transcription_completed.body': 'Das Transkript wurde neben der Interviewaufnahme gespeichert.',
}
/** Russian copy with the same keys as English. */
export const ru: Record<keyof typeof en, string> = {
  open: 'Открыть',
  acknowledge: 'Подтвердить',
  'scheduled_run_delivered.title': 'Запущен плановый запуск Apply',
  'scheduled_run_delivered.body': 'Плановый запуск Apply доставлен в новую сессию.',
  'apply_submission_unknown.title': 'Отправка заявки требует сверки',
  'apply_submission_unknown.body': 'Результат отправки неизвестен. Сверьте его с подтверждением портала перед повтором.',
  'outbound_send_unknown.title': 'Исходящее сообщение требует сверки',
  'outbound_send_unknown.body': 'Результат отправки неизвестен. Проверьте подтверждение провайдера перед повтором.',
  'draft_blocked.title': 'Черновик заявки заблокирован',
  'draft_blocked.body': 'В сохранённом черновике не хватает обязательного ответа перед отправкой.',
  'captcha_budget_exhausted.title': 'Бюджет CAPTCHA исчерпан',
  'captcha_budget_exhausted.body': 'Попытка CAPTCHA не начата, поскольку недельный бюджет исчерпан.',
  'interview_recording_completed.title': 'Запись собеседования сохранена',
  'interview_recording_completed.body': 'Локальная запись собеседования готова к воспроизведению.',
  'interview_transcription_completed.title': 'Транскрипция собеседования готова',
  'interview_transcription_completed.body': 'Транскрипция сохранена рядом с записью собеседования.',
}
/** Portuguese copy with the same keys as English. */
export const pt: Record<keyof typeof en, string> = {
  open: 'Abrir',
  acknowledge: 'Confirmar',
  'scheduled_run_delivered.title': 'Execução agendada do Apply iniciada',
  'scheduled_run_delivered.body': 'Uma execução agendada do Apply foi entregue a uma nova sessão.',
  'apply_submission_unknown.title': 'Candidatura enviada precisa de reconciliação',
  'apply_submission_unknown.body': 'O resultado do envio é desconhecido. Reconcilie com a evidência de recibo do portal antes de tentar novamente.',
  'outbound_send_unknown.title': 'Mensagem enviada precisa de reconciliação',
  'outbound_send_unknown.body': 'O resultado do envio é desconhecido. Verifique a evidência do provedor antes de tentar novamente.',
  'draft_blocked.title': 'Rascunho de candidatura bloqueado',
  'draft_blocked.body': 'Um rascunho salvo está sem uma resposta obrigatória antes do envio.',
  'captcha_budget_exhausted.title': 'Orçamento de CAPTCHA esgotado',
  'captcha_budget_exhausted.body': 'Nenhuma tentativa de CAPTCHA foi iniciada porque o orçamento desta semana acabou.',
  'interview_recording_completed.title': 'Gravação de entrevista salva',
  'interview_recording_completed.body': 'Uma gravação local de entrevista está pronta para reprodução.',
  'interview_transcription_completed.title': 'Transcrição de entrevista pronta',
  'interview_transcription_completed.body': 'A transcrição foi salva ao lado da gravação da entrevista.',
}
/** Locale keys used by the notification client. */
export type NotificationLocaleKey = keyof typeof en

/** Title and body locale keys for each notification kind. */
export const notificationCopy: Readonly<Record<NotificationKind, {
  readonly title: NotificationLocaleKey
  readonly body: NotificationLocaleKey
}>> = {
  scheduled_run_delivered: { title: 'scheduled_run_delivered.title', body: 'scheduled_run_delivered.body' },
  apply_submission_unknown: { title: 'apply_submission_unknown.title', body: 'apply_submission_unknown.body' },
  outbound_send_unknown: { title: 'outbound_send_unknown.title', body: 'outbound_send_unknown.body' },
  draft_blocked: { title: 'draft_blocked.title', body: 'draft_blocked.body' },
  captcha_budget_exhausted: { title: 'captcha_budget_exhausted.title', body: 'captcha_budget_exhausted.body' },
  interview_recording_completed: {
    title: 'interview_recording_completed.title',
    body: 'interview_recording_completed.body',
  },
  interview_transcription_completed: {
    title: 'interview_transcription_completed.title',
    body: 'interview_transcription_completed.body',
  },
}
