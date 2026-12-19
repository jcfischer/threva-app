# Threva app

Threva is one product for a local user: a workspace that keeps the thread of a project between AI sessions. This repository holds the product layer. Cortex is the engine underneath it.

## How the pieces fit

- **Cortex** runs locally as a daemon. Its Mission Control server on `127.0.0.1:8767` holds every capability Threva uses: ranked items, the command bar, mail sorting and rules, Studio threads, routines, rulings, Balance and My Day.
- **This repository** holds the Threva UI, the brand, the installer and the product docs. It contains no backend logic.
- Threva talks to Cortex only over Cortex's local HTTP and WebSocket API. It never imports Cortex modules. Cortex is AGPL-3.0 and not published as a package, and its internals carry no contract.
- A Cortex stack serves the built Threva UI from a configured directory, so the UI and the API share one origin and Cortex's Host and Origin checks apply unchanged.
- The product ships as one bundle: an installer that pins a Cortex release, the adapters it needs and this UI, writes a minimal stack config and registers a local service.
- The bundle pins `cortex-desk-adapters` `v0.6.0`. The [mail adapter release note](docs/desk-mail-adapters.md) records the archive checksum and the account configuration written by setup.

## Layout

- The clickable prototype in the private `jcfischer/threva` repository (`try/proto` and `try/page` at commit `3816c84`) is the UX reference for the port. It runs on made-up scenario data. Do not build on its code structure without a decision that says so.
- `src/` holds the app. `test/` holds its tests.

## Check

```bash
bun install
bun run check
```

`bun run check` type-checks the project and runs the tests. Ranger runs the same command on every pull request.

## Work

The route lives on the work graph: the map root issue in this repository, labelled `orienteer:map`. Cortex-side work for Threva lives on a map in `the-metafactory/cortex`. Reference nodes in commits and pull requests with `Refs #N`, never a closing keyword.

## Connect mail and calendar after installation

Run `threva setup` from a terminal after installing the bundle. Enter an account name, mail address, IMAP and SMTP settings, and the mail server login and password. IMAP uses implicit TLS (port 993 by default). SMTP supports STARTTLS (port 587) or implicit TLS (port 465). You can also enter an address for phishing reports.

Setup checks that the inbox can be read and asks for the password again if the check fails. The bundled adapter reads passwords through macOS Security, which hex-encodes nonprintable bytes, and trims the output. Setup accepts printable ASCII passwords with internal spaces and rejects leading or trailing whitespace rather than changing the password. A successful connection stores the password in the macOS Keychain and writes its reference to `~/.config/threva/mail-accounts.json`. To change settings, run `threva setup --reconfigure` and enter the existing account name, or leave the name empty to keep the current accounts.

Setup also requests access to macOS Calendars and Reminders. If the Reminders access check fails, setup leaves the writer out and Cortex keeps reminders on the Desk. Mail arrivals and calendar events appear in Day once their sources are connected. If you skip mail or deny a macOS permission, you can run setup again with `--reconfigure`.

Setup points the stack at NATS on `nats://127.0.0.1:4222` and starts Homebrew's `nats-server` for it. To run Threva beside another Cortex stack that already uses that NATS and port 8767, give it its own: `threva setup --nats nats://127.0.0.1:4333 --port 8795`. With `--nats`, setup writes that URL to the stack and does not start a NATS server; one must already listen there. A later `threva setup --reconfigure` keeps the URL the stack has unless `--nats` is given again.

## Run it locally

`bun run dev:stack` starts a separate development Cortex stack that serves the built UI with sample calendar and mail data. It needs a Cortex checkout that supports `mc.ui.dir` and a `cortex-desk-adapters` checkout:

```bash
export CORTEX_DIR=/path/to/cortex CORTEX_ADAPTERS_DIR=/path/to/cortex-desk-adapters
bun run dev:stack          # builds dist/ui, starts Cortex on http://127.0.0.1:8790/
bun run dev:stack stop
```

The stack refuses to start when `CORTEX_DIR`'s `HEAD` does not contain the Cortex release tag in `MIN_CORTEX_TAG` (`scripts/dev-stack-lib.ts`), and it fails closed when that tag is not fetched there. A Threva change that relies on newer Cortex behaviour raises `MIN_CORTEX_TAG` in the same pull request. `bun run probe:ui` starts the stack, so it fails the same way.

The development stack pins [Cortex v6.78.0](https://github.com/the-metafactory/cortex/releases/tag/v6.78.0). Desk API 2.29.0 returns a bounded response while Desk sources start. Desk API 2.29.0 previews undated tasks across seven local dates. Desk API 2.27.0 reviews confirmed intentions and supports explicit carry-over. Desk API 2.26.0 compares the morning briefing with the current day. Desk API 2.25.0 checks local reminder tasks against saved receipts. Desk API 2.24.0 previews temporary attention periods and explains what can wait. Desk API 2.23.0 checks deadline evidence with the source before a local question can use it. Desk API 2.22.0 serves the Strategy trend. Desk API 2.21.0 reads full messages in Day and mail rounds on demand, with quoted text and verified earlier correspondence available separately. Desk API 2.18.0 serves a `lane` on every card, and Day shows only the personal lane; development cards have their own **Development** view (`/?view=development`), opened from the view switch or from the one-line count in the Day footer. Desk API 2.17.0 lets a local question carry one Desk card reference with its deadline evidence (node #370). Desk API 2.16.0 added the optional priority order for open tasks and still serves read-only placement at `GET /api/desk/placement` alongside the unchanged `GET /api/desk/live-work` v1 snapshot. The Desk endpoint model slots `threva setup` fills shipped in `v6.38.0` (node #229). Threva speaks Desk API major 2 only, reads the revision of a Studio topic's draft with `GET /api/desk/studio/<thread>/draft` and sends it with `park` and `close` (when that read fails it sends none, and Cortex refuses the act with 409 unless the draft is legacy), and phrases the fields 2.0 no longer serves from the codes Cortex sends (node #215). Desk HTTP search over captures, notes, cards and threads shipped in the earlier `v6.35.0`; see [the search API handoff](docs/desk-search.md) for that contract and how to open a hit (node #149, prerequisite for node #145).

Cortex v6.35.0 also serves each Studio thread's derived facts on `GET /api/desk/studio`: `derived.waitsOnYou` and `derived.notes.open` / `derived.notes.kept`. Threva reads what waits on you and which of a topic's notes show from those fields (node #173). Open notes sit in the margin, kept notes on the page, and the notes Cortex leaves out of those fields — open stand and idea proposals, relation notes and dismissed notes — appear on neither the thread page nor the desk's notes rail. The desk's history strip below it is the topic's record, so it still lists every note Cortex files, except relation notes. A Cortex that does not serve the fields leaves no topic waiting and every notes area empty.

Cortex v6.34.0 also supplies the after-meeting card for node #175. Read the `meeting-after` item from `GET /api/desk` and send its key with the `meeting.dismiss` action to `POST /api/desk/action`. Cortex stores the dismissal and omits the card from later Desk reads. [Cortex v6.34.0](https://github.com/the-metafactory/cortex/releases/tag/v6.34.0) · [After-meeting API](https://github.com/the-metafactory/cortex/pull/3803)

The stack keeps its config, data and logs in `THREVA_DEV_DIR` (default `~/work/threva-dev`) and points `HOME` and Cortex's directories there, so it doesn't read or change another Cortex stack on the machine. It has no NATS bus and no Discord, and it runs Ranger only when a parser-routing file names it (see below). `THREVA_DEV_PORT` changes the port. The sample calendar is written relative to the start time, with one meeting about to start and one that just ended. The first start also makes `studio/` a git repository with two sample threads, one of which waits on you; later starts leave that repository and its history alone, so delete `studio/` to get the samples back. After changing the UI, `bun run build` is enough, because the stack serves `dist/ui/` as it is.

To prove a UI change in a real browser, start a second stack with its own `THREVA_DEV_DIR` and `THREVA_DEV_PORT`, then run `bun run verify:ui` (scripted journeys with screenshots) and `bun run explore:ui` (Bombadil property exploration). `.claude/skills/verify-threva` has the steps.

The sample budget topic includes a relation note to the offsite topic. Cortex leaves relation notes out of a thread's served notes, so no surface shows it; the desk's relation-follow machinery belonged to the note shape Cortex no longer serves and needs a new node against `GET /api/desk/studio/relations`. The `notes` journey reads the served open and kept notes and checks the margin, the page and the desk's notes rail against them. For a dev stack seeded before the served notes landed, use a fresh `THREVA_DEV_DIR` for verification.

### Try a provisional outcome in Strategy

Open **Strategy** from Day or go to `/?view=strategy`. Choose an outcome or use **Add outcome** to link a new trial to an existing goal. Describe what to try and how to recognise success.

**Try it now** lists items marked for today in Cortex order. When none are marked, the first Day item appears instead. **Open in Day** brings that item to the front without performing an action. Use **Back to trial** to return. Unsaved reviews stay in this tab’s memory until you reload the page or close it.

Select **Helped**, **Mixed** or **Missed**, enter an observation and choose **Save review**. Leave unknown time estimates blank. Enter zero for a measured zero. The recent reviews for the selected outcome come from the latest 100 reviews across outcomes. Reviews stay private and leave maturity, goals, planning and Wall sharing unchanged.

Strategy shows the current-day **Situational awareness** trend from Cortex. Day records an opening when its loaded view becomes visible. Returning to a parked Day tab on a new Cortex day records a fresh opening. In Strategy, record Helped, Missed or Unknown and optional upkeep minutes for each opening. Add same-day dogfooding issue references as counterevidence. Cortex proposes maturity changes, which take effect when confirmed in Strategy. Recording uses the personal stack's existing `mc.desk.soma.projectEdits` grant; a stack without that grant can display its trend.

### Browse and edit strategic projects

In **Day → Portfolio**, choose **Project tree**. Each project appears beneath its primary parent. The inspector also links to other projects it contributes to, projects contributing to it, effective goals and excluded goals. **Records** keeps existing Desk projects and goals available.

The tree is private and read-only by default. Editing needs Soma 0.34.0 or later, a trusted catalog home and an absolute Soma binary in Cortex. Enable `mc.desk.soma.projectEdits` only on the personal stack that should accept confirmed changes. When no project file exists, confirm a first project from the tree to create one.

To move a project, drag it onto a parent or choose **Edit project** and select its primary parent. Review the proposed change. Cancelling discards it. Upgrading a version 1 file requires separate consent. After a conflict or a lost response, reload the catalog and verify the current state before trying again. Structural edits leave Wall sharing and scheduling unchanged.

### Review work and project health

With the strategic editor enabled, open **Portfolio → Work review**. Under **Sources**, enter up to four enabled GitHub repositories, one per line, in the form `github:github.com/example/library`. You can also include Balance tasks. Review the selection and confirm to refresh. Opening the inbox only reads saved observations. Continue partial sources before relying on totals.

Choose a target project. A confirmed assignment includes that work item in the project. Accepting a project or stale suggestion records a decision and leaves structural changes to the project tree. A rule can match an entire source or narrow it by map, label and path. Item exceptions take precedence.

Use **Evidence and thresholds** to record the values behind each signal. Missing evidence stays unknown. Each confirmed change captures a snapshot. Choose a 1-, 7- or 30-day interval to compare snapshots. Changing the interval never records a new observation.

### Share a project on Wall

In **Day → Portfolio → Work review**, select a project and expand **Wall sharing**. Choose Personal, Office or Public. Each audience starts with no fields released. Include the project title, choose which figures to show and select the individual work items allowed in totals. Progress is required for trends or health. Review the proposed release and confirm it.

On that audience’s Wall, choose a layout that includes **Projects**, such as **Overview**. The default Personal layout hides that panel. Select a parent project to collapse or expand its branch. Open **Progress trends** to compare the available periods. A parent’s restrictions can limit what appears. To withdraw a release, return to the same project and audience in Day, select **Revoke this release**, review and confirm. Connected Walls refresh automatically.

### Check a review schedule in Day

Open **Account → Settings → Portfolio → Open portfolio**. Choose a record and open **Review schedule**. Cortex supplies the current cadence, UTC due date and overdue status. **Replace schedule** saves the selected cadence and optional one-off date. Clear the date to remove an override. **Record completed review now** consumes the one-off. Recording a measurement or personal assessment leaves it in place.

Day requests [effective schedules](https://github.com/the-metafactory/cortex/blob/v6.64.0/docs/desk-wall-catalog.md) with `X-Desk-Wall-Reviews: 1` on personal catalog reads and writes. Older responses show history only. A historical one-off never fills the replacement date. Display requests are unchanged.

### Compare capacity with Balance

Open **Portfolio → Balance & planning** on a stack with strategic editing enabled. The weekly area shares still use Balance completions. Draft a plan, choose a currency, and adjust targets, warnings, hard limits and protected time before previewing it. You can nest periods from mission through live work.

A preview leaves the saved plan and scheduling unchanged. Review the comparison and confirm separately to save a private plan. Cost uses minor currency units. Attention is the latest outstanding demand for each work item. Unmeasured effort stays unknown.

**How Ranger uses a plan** shows the time limit on the approved snapshot, the period setting each project's priority and any additional limits. Saving a plan does not activate enforcement.

Run `bun scripts/verify-portfolio-planning.ts` with Chromium installed for a synthetic preview, cancellation, malformed response and saved-plan walkthrough.

### Check the isolated Wall connection

The build includes `wall.html`, `wall.js` and `wall.css` for the [opt-in Cortex display listener](https://github.com/the-metafactory/cortex/blob/v6.64.0/docs/wall-displays.md). The standalone display checks Wall v1 support before opening the change socket and reading a snapshot. If the capability is missing, the page asks you to update Cortex. It never falls back to personal Day feeds. The Wall listener is off by default. Enable it explicitly before pairing a display.

Day keeps its Desk API major 2 startup check. Existing Day installations do not need a Wall listener. The local deployment tool still checks the full API version before replacing a build.

In personal Day, go to **Account → Settings → Wall displays → Manage displays**. Select **Open Wall** there to open the dedicated display origin. Register a new display with a name, ID, default audience and maximum audience, or choose **Issue pairing code** for an existing Cortex profile. Issuing a new code ends any previous pairing. Confirm each change with your current authenticator code.

On the intended display, choose **Pair display** and enter the one-use code within two minutes. In Day, select **Hide code and refresh** to see the new pairing. Use **Change audience** within the configured maximum or **Revoke access** to end access immediately. Unpaired screens can see only Public data.

### Use Wall alongside Day

See the [Strategic Wall walkthrough](docs/strategic-wall.md) for pairing, layouts, sample screenshots and rollback.

Choose **Open Wall** in Day. The display opens in a separate window on the dedicated address supplied by Cortex. Your draft stays in Day. If the button is disabled, check that Cortex is running, enable its Wall listener and update Cortex if necessary. Choose **Retry Wall** to check again without reloading Day or losing your draft. The former `?view=wall` bookmark shows instructions without reading personal data.

Verify the audience and contents before moving the window to a shared screen. Operational panels require Personal access. If the display has no supported panels, it shows a neutral message.

Choose **Fullscreen** to fill the display. Tab moves between controls, Enter activates one and Esc exits fullscreen. Press **P** or choose **Hide** before sharing. **Reveal** checks access and fetches current data again. This only hides Wall. Close any separate evidence tabs and hide Day independently.

**Needs you** previews three decisions, handoffs or waits. **Now** identifies your choice or a suggestion. **Coming up** lists meetings and tasks. Expand a row to see the details Cortex released, or choose **Show more** to browse the full list. Keep working in Day. Wall is read-only.

Choose **Explore live work** to group runs by project or session. Select a run to see children and inspect its own **Criteria**, evidence and [Ranger placement](docs/wall-placement.md). **Pin** keeps one run in the spotlight until you unpin it or leave the display view. The browser remembers grouping and detail level. Pins stay in memory.

Run `bun run build` and `bun run verify:ui wall-acceptance --out /tmp/threva-wall` for a synthetic two-window browser check at 1280×720 and 1920×1080. See [Live work and display checks](docs/wall-live.md) for coverage and compatibility.

### Conversations and the parser

The [Desk endpoint model-slot reference](docs/desk-model-slots.md) records the merged Cortex support for Keychain references and requests without `temperature`, with its regression evidence and delivery limits (node #229, prerequisite for #140).

The [Claude Code model-adapter reference](docs/desk-claude-json.md) records `desk-claude-json` in adapter release `v0.3.0`, its tools-disabled command contract, and verification for setup's Claude Code login route (node #230, prerequisite for #140).

The [Desk parser endpoint reference](docs/desk-parse-endpoint.md) records `desk-parse` endpoint mode in adapter release `v0.3.0`, its credential and failure behavior, and verification for setup's OpenAI-compatible parser route (node #231, prerequisite for #140).

[A local model behind Threva](docs/local-model.md) covers a keyless model server on loopback, what it must answer, and the live check against it.

Without more configuration, the dev stack has no model: the bar falls back to Cortex's built-in rules, and a conversation refuses its first turn. Two files, kept outside this repository, add the models you already use:

- `THREVA_DEV_LANES` names a YAML file with Cortex's `mc.desk.conversations` block. The stack copies it into its config and runs `pi` through a wrapper in `THREVA_DEV_DIR/bin`, so pi uses your own `HOME`, configuration and credentials.
- `THREVA_DEV_PARSER_ROUTING` names a `desk-parse` routing file (see `docs/parser-routing.md` in cortex-desk-adapters). The stack runs `desk-parse --routing-config <file>` as the Desk's parser, with your own `HOME`, and permits the providers in the file that Cortex accepts as parsers (`codex` and `pi`). The parser asks the Ranger command and config that the file names which provider to use.
- `THREVA_DEV_STUDIO_FILER` names a YAML file with Cortex's `mc.desk.studio.filer` block (see `docs/desk-studio.md` in Cortex): an OpenAI-compatible endpoint with `baseUrl` and `model`, optional `apiKeyEnv` or `apiKeyFile`, `caFile` and `timeoutSeconds`, and an optional `local` block with the same fields. Captures, outline questions and Studio sessions use it; without it Cortex answers them with 503. Name the key by `apiKeyEnv` or `apiKeyFile`; the stack refuses any other field, so a key cannot reach the config by value. Relative `apiKeyFile` and `caFile` paths are read from the file's directory.

```yaml
# lanes.yaml: replace the models with your own
local: {provider: local-provider, model: local-model}
cloud:
  - {id: codex, provider: openai-codex, model: codex-model}
  - {id: claude, provider: anthropic, model: claude-model}
```

```bash
THREVA_DEV_LANES=~/threva-dev/lanes.yaml THREVA_DEV_PARSER_ROUTING=~/threva-dev/parser-routing.json bun run dev:stack
```

With either file, the command runs `cortex config validate` on the generated config and stops with Cortex's error if it is refused. A file that is missing or cannot be parsed stops the command before it writes anything.

## Deploy to the local Cortex

`bun run deploy:local` puts the latest `main` in front of the Cortex that serves Threva on this machine. It keeps its own clone in `~/.local/share/threva/src`, builds `origin/main` there from a clean tree, and replaces `~/.local/share/threva/ui`, the directory that Cortex's `mc.ui.dir` names. Cortex reads that directory on every request, so it serves the new build without a restart; an open page shows it after a reload.

The command does nothing when `ui/VERSION` already names the `main` commit; `--force` rebuilds anyway. It refuses when the Cortex at `THREVA_CORTEX_URL` (default `http://127.0.0.1:8767`) serves an older Desk API than the build needs, and it puts the previous UI back, or removes the new one when there was none, unless Cortex serves the new build's `version.js` stamp. The previous UI stays in `ui.prev`. It prints one JSON line and exits non-zero on a refusal or failure. `THREVA_UI_DIR`, `THREVA_DEPLOY_SOURCE` and `THREVA_REPO_URL` change the paths.

## Licence

Threva is licensed under the GNU Affero General Public License, version 3 only (`AGPL-3.0-only`). The full text is in [`LICENSE`](LICENSE). The UI's runtime dependencies are MIT; [`THIRD-PARTY-NOTICES.md`](THIRD-PARTY-NOTICES.md) lists each one with its version, licence and the licence text the package ships. `bun run check` fails when `package.json` and that file disagree; `bun run notices` regenerates it. Threva runs Cortex, also AGPL-3.0, as a separate program; Cortex's source offer belongs to the installer's bundle, not to the notices above.

## Open tasks

In **Everything → Open tasks**, **Priority** follows the [order and reasons Cortex supplies](https://github.com/the-metafactory/cortex/blob/v6.64.0/docs/desk-my-day.md). Unranked tasks follow in outline order. Choose **Outline** to see the original order. A missing or stale ranking falls back to Outline. A partial ranking shows a warning. Tasks in progress appear under **Delegated**. Returned results and failed hand-offs appear in the personal list for review.

To verify both orders and hand-offs on synthetic tasks, run `bun run build && bun scripts/verify-open-tasks.ts`.

## Day off

When [Cortex supplies a day-off order](https://github.com/the-metafactory/cortex/blob/v6.64.0/docs/desk/configuration.md#day-off-order), Day lists the priorities and reasons from that snapshot. An entry labelled **Outside your plan** is for inspection only. Select the set-aside count to inspect routine work and stale prompts, or **Show all** to include their available cards in the queue. **Focus** returns to the day-off view. None of these controls edits your plan or sends a deferral. The ordinary queue returns when the snapshot omits this order. A source warning can mean that some items are unavailable.

To check the layout and controls at phone and desktop widths using only synthetic data, use `bun run build && bun scripts/verify-day-off.ts`.
