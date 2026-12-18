/** Bundled brand artwork shared by catalogue rows and guided setup pages. */
import apollo from './assets/apollo.svg'
import perplexity from './assets/perplexity.svg'
import firecrawl from './assets/firecrawl.svg'
import googleDrive from './assets/google-drive.png'
import microsoft from './assets/microsoft.svg'
import github from './assets/github.svg'
import hunter from './assets/hunter.svg'
import calendly from './assets/calendly.svg'
import linkedin from './assets/linkedin.svg'
import agentmail from './assets/agentmail.png'
import gmail from './assets/gmail.svg'
import calendar from './assets/google-calendar.svg'
import linear from './assets/linear.svg'
import notion from './assets/notion.svg'
import tencentDocs from './assets/tencent-docs.svg'
import tencentMeeting from './assets/tencent-meeting.svg'
import type { IntegrationPreset } from './integration-presets.ts'
import type { ConnectorId } from './connectors.ts'

/** Catalogue integrations with service-specific connection instructions. */
export type IntegrationId = IntegrationPreset | ConnectorId

/** Local artwork for every supported integration. */
export const INTEGRATION_ARTWORK: Readonly<Record<IntegrationId, string>> = {
  apollo, perplexity, firecrawl, 'google-workspace': googleDrive, 'microsoft-365': microsoft, github, hunter, calendly, linkedin,
  agentmail, gmail, 'google-calendar': calendar, linear, notion, 'tencent-docs': tencentDocs, 'tencent-meeting': tencentMeeting,
}
