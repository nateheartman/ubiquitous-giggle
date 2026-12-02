# Database automations

Open a database and click **⚡ Automations** in its toolbar. A rule reads as a sentence: *when* something happens, *then* do things, top to bottom. Everything runs on this computer.

## When (triggers)

| Trigger | Fires when |
|---|---|
| **Page added** | A page (row) is added to the database. Edits to the new page itself happen at once; a rule's other actions wait until the page is named, or 3 seconds, so a webhook or a new page built from `{Name}` isn't "Untitled". |
| **Property edited** | A property (or **any property**) changes. How: **is edited** (any change), **is set to** a value, **contains** (text, or a choice of a list), **has added** / **has removed** (multi-select, relation, tags, files). |
| **Every…** | A schedule: every day, every weekday, every week (on chosen days) or every month (on a day), at a time, in a time zone, between optional dates. |

- Several triggers: **Any of these occur**, or **All of these occur** (within about 3 seconds, on the same page).
- **Only if the page matches…**: conditions, the same filters as views, checked on the trigger page after the change.
- A schedule stands alone (no other triggers), and can't use **Edit property**: there's no trigger page.
- **Scheduled rules run only while ThoughtNotes is open.** It's a desktop app with no background service; a time missed while it was closed isn't made up.

## Then (actions)

| Action | What it does |
|---|---|
| **Edit property** | Sets properties of the trigger page. Lists (multi-select, relations, tags) can have items **added** or **removed**, keeping the rest. |
| **Add page to** | Makes a page in any database, with a title and properties (fixed, or from the trigger page and variables). |
| **Edit pages in** | Changes the pages of a database that match a filter, or the pages a variable holds. |
| **Send notification to** | A notification on this Mac and in the inbox (the sidebar's inbox button), naming people: rows of a People database, or the people in a relation of the trigger page. |
| **Send mail to** | Opens a draft in your mail app (a `mailto:` link): To, Cc, Bcc, reply-to, subject, message. People need an email property filled in. Nothing is sent without you. |
| **Send webhook** | POSTs JSON to an address you type (`localhost` works): the automation's name, the trigger, the database, and the trigger page's id, title and properties. |
| **Send Slack notification** | Posts to the Slack incoming webhook set in **Settings › Automations**. Mentions work; formulas don't (as in Notion). |
| **Define variables** | Names values later actions can use: a property of the trigger page (`Trigger page › Sub-items`), the pages a filter finds in a database, or a formula. |

## Mentions, formulas, variables

In titles, messages and text values, the **@** button inserts a mention and the **∑** button a formula:

| Written | Becomes |
|---|---|
| `{Status}` | The trigger page's Status (any property, by name) |
| `{@today}`, `{@now}` | Today's date; the date and time |
| `{$Variable1}` | A variable (pages show as their titles) |
| `{=prop("Due").dateBetween(now(), "days")}` | A formula, in the database formula language (see [formulas.md](formulas.md)); variables are names in it |

Example (Notion's own): mark a parent task done and its sub-tasks follow. **When** Status is set to Done → **Define variables**: Variable1 = Trigger page › Sub-items → **Edit pages in** Tasks: The pages in Variable1, Status = Done.

## Guards

- **Automations never start other automations.** What a rule changes or adds doesn't fire any rule, so rules can't loop. What you do by hand, with a button or a command, does.
- **An incomplete rule won't save.** The builder lists what's missing (a deleted property, an empty webhook address, a formula that doesn't read…).
- **A rule that fails while running pauses**, with the reason on the rule, a notification and an inbox item. It stays paused until you click **Resume** (after fixing it).
- **Every run is logged** in the rule's **History**: when, what started it, each action, and for webhooks and Slack what was sent and the answer.
- **Run now** runs a rule once against a page you pick, to try it.

## Privacy

Rules, their history and the inbox are kept in the local database. The only network calls automations make are the webhooks and Slack messages you set up. There's no telemetry.
