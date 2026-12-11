# Employment

English | [中文](README.zh.md)

This deployment runs the original DeepSeek Harness desktop application from this source checkout. Its existing sidebar, conversation, composer, settings, model controls, background jobs, browser features, and native shell remain DSH's implementations.

The Sessions section has three partitions: Apply, Outbound, and Interviewing. The selected partition keeps its name and the other two collapse to their glyphs (document, paper plane, microphone), so the current workspace stays obvious. Each partition uses a distinct durable DSH agent preset, and New Session inherits the selected partition. Search stays within the selected partition. Session logs remain DSH logs.

Use the repository's supported Node version, install dependencies with `pnpm install --frozen-lockfile`, and run `pnpm run dev:employment` to build and launch. After building, `pnpm run start:employment` launches the existing artifacts. The launcher prepares DSH's bundled runtimes, so the first launch needs additional disk space.

The source development launcher is verified. A Finder cold launch from this Desktop checkout encountered macOS file-access denial (`EPERM` reading the application manifest). The generated launcher now retains its primary-runtime path, but Finder access to the checkout still needs user-granted folder access or a self-contained packaged application. Release packaging is not verified here.

Employment keeps its home and browser state under `apps/desktop/.desktop-dev/`. Its launcher adds the [Employment bundle](../packages/bundle/employment/cordis.patch.yml) to the desktop profile, preserves user settings, and backs up the previous generated home patch when migrating it. A supplied `DSH_HOME` or `DSH_DESKTOP_USER_DATA_DIR` overrides the corresponding path.

The application opens directly into the workspace. The Employment composition disables the stock vendor account, top-up notifications, hosted model/search adapters, recommendations, and telemetry. Configure an independent model provider in Models before asking the agent to work. Skipping the vendor welcome screen supplies no model credentials. Original package identifiers and license attribution remain intact.

The Apply automation section in Settings stores the autonomy mode, full-send powers and run limits. It is policy only: a mode does not grant browser access, create an account, spend CAPTCHA credit or supply model credentials.

The [tool stack](tools/STACK.md) records the selected integrations, authentication requirements, and work still needed. Run `pnpm run tools:employment` for a local source/credential-presence report; it makes no external requests and does not verify authentication. The examples under `tools/examples/` are disabled proposals and are not loaded by the application.

The presets compose distinct capability sets. Apply owns the visible-browser broker and resume tools under its protected guard; Outbound keeps the research, file, and scheduling tools; Interviewing is limited to the practice conversation and its own instructions. Apply capabilities therefore never appear in an Interviewing or Outbound Session. The earlier prototype's domain services are preserved in `archive/pre-dsh-prototype`; they are not connected to this deployment yet.

Connect your own AgentMail, Gmail, Google Calendar and Notion accounts in Plugins. Google app registration is configured once by the maintainer or self-hoster before individual consent. Apply capabilities provides hidden password/key entry, bounded site permissions and source PDF imports. See [Apply capabilities](../packages/experimental/employment-apply/README.md) and [resume tools](../packages/experimental/employment-resume/README.md) for behavior and limits. Interviewing opens a camera-off pre-join room with one question at a time and the local capture control, and its preset carries no Apply tools. Turning the camera on starts a video interview; leaving it off records voice only. Recordings stay on this machine: the rehearsal card or composer records them, and Plugins → Interview recordings or the Interviewing Session panel replays, transcribes with the local SenseVoice model, or deletes them. A debrief prepares an unsent review prompt from the timestamped transcript and keeps practice answers distinct from confirmed experience. See [interview recordings](../packages/experimental/employment-interview/README.md). Local protocol and test-site verification does not establish live hiring-portal or paid CAPTCHA reliability.
