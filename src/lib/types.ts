export interface PageMeta {
  id: string;
  parentId: string | null;
  title: string;
  icon: string;
  position: number;
  /** 0 when not a favorite, otherwise when it was favorited (ms). */
  favorite: number;
  fullWidth: boolean;
  createdAt: number;
  updatedAt: number;
  deletedAt: number | null;
  tags: string[];
  /** "database" for a database (its sub-pages are its rows), else "". */
  kind: string;
  /** The Cowork room (invite code) of a page shared live, else null. */
  sharedRoom: string | null;
  /** The area (a row of the Areas database) this page sits in, if any. */
  areaId: string | null;
  /** When the page was archived (ms); null while it's in use. */
  archivedAt: number | null;
}

/** A file the workspace export writes: its text, or a library file to copy. */
export interface ExportEntry {
  /** Relative to the export folder, `/`-separated ("Biology/Lecture.md"). */
  path: string;
  text?: string;
  /** Stored name of a library file. */
  stored?: string;
}

export interface Page extends PageMeta {
  /** Editor JSON (or HTML for seeded pages that were never edited). */
  content: string;
}

export interface PagePatch {
  title?: string;
  icon?: string;
  content?: string;
  text?: string;
  favorite?: boolean;
  fullWidth?: boolean;
}

export interface SearchHit {
  id: string;
  title: string;
  icon: string;
  /** Excerpt with matches wrapped in \u0001 ... \u0002. */
  snippet: string;
  updatedAt: number;
}

export interface DataInfo {
  dataDir: string;
  /** Thought Desk's own folder, where notes are kept unless another is chosen. */
  defaultDir: string;
  /** The notes are in a folder the user chose. */
  chosenDir: boolean;
  /** THOUGHTDESK_DATA_DIR set the folder, so Settings can't change it. */
  envDir: boolean;
  /** A chosen folder that wasn't there at start-up. */
  missingDir: string | null;
  /** The cloud drive the notes folder looks to be in ("OneDrive", "Dropbox"…), going by its path. */
  cloud: string | null;
  dbBytes: number;
  /** Bytes of everything in the files folder. */
  fileBytes: number;
  /** Live files in the library. */
  fileCount: number;
  pageCount: number;
  eventCount: number;
  version: string;
}

/** A backup of the notes database, made by the app about once a day (backups.rs). */
export interface Backup {
  /** Its file name in the backups folder. */
  name: string;
  /** When it was made (ms). */
  at: number;
  bytes: number;
}

export interface BackupStatus {
  /** The backups folder: in Thought Desk's own folder, never a chosen one. */
  dir: string;
  /** Newest first. */
  backups: Backup[];
  /** Why the last try made none: the database failed its check, or the copy couldn't be written. */
  problem: 'damaged' | 'failed' | null;
  /** A restore was done at this start: the folder the earlier notes were set aside in. */
  restored: string | null;
  /** A restore asked for before this start couldn't be done, and why. */
  restoreError: string | null;
}

export interface Course {
  id: string;
  name: string;
  /** Palette key, see colors.ts. */
  color: string;
  position: number;
  createdAt: number;
  teacher: string;
  email: string;
  officeHours: string;
  room: string;
  /** The page holding this course's notes; lecture notes go inside it. */
  pageId: string | null;
  /** Grade category → weight in percent. Empty: the grade is total points. */
  weights: Record<string, number>;
}

export type CoursePatch = Partial<
  Pick<Course, 'name' | 'color' | 'teacher' | 'email' | 'officeHours' | 'room' | 'pageId' | 'weights'>
>;

export type AssignmentStatus = 'todo' | 'doing' | 'done';

export interface Assignment {
  id: string;
  title: string;
  courseId: string | null;
  /** Local calendar date, "YYYY-MM-DD". */
  dueDate: string | null;
  /** Local time, "HH:MM"; null means "end of the day". */
  dueTime: string | null;
  status: AssignmentStatus;
  /** 0 none, 1 low, 2 medium, 3 high. */
  priority: number;
  notes: string;
  pageId: string | null;
  fileIds: string[];
  createdAt: number;
  updatedAt: number;
  completedAt: number | null;
  deletedAt: number | null;
  tags: string[];
  /** UID of the calendar entry it was imported from. */
  sourceUid: string | null;
  /** Points earned and possible, once graded. */
  score: number | null;
  maxScore: number | null;
  /** Grade category ("Homework", "Exams"), weighted by the course. */
  category: string;
}

export type AssignmentPatch = Partial<
  Pick<
    Assignment,
    'title' | 'courseId' | 'dueDate' | 'dueTime' | 'status' | 'priority' | 'notes' | 'pageId' | 'fileIds' | 'score' | 'maxScore' | 'category'
  >
> & { sourceUid?: string };

// ---- Plan (plan.rs, docs/plan.md)

export interface PlanBoard {
  id: string;
  /** Empty for the first board until it's renamed (the app shows its own name). */
  name: string;
  sortKey: string;
  createdAt: number;
  updatedAt: number;
  /** The number the next new card gets. */
  nextNumber: number;
}

export interface PlanColumn {
  id: string;
  boardId: string;
  /** Empty for the first board's columns until renamed. */
  name: string;
  /** The status a card gets in this column. */
  kind: AssignmentStatus;
  sortKey: string;
  collapsed: boolean;
  createdAt: number;
  updatedAt: number;
}

export interface ChecklistItem {
  id: string;
  text: string;
  done: boolean;
}

export interface PlanCard {
  id: string;
  boardId: string;
  columnId: string | null;
  sortKey: string;
  /** Shown with the board's prefix: "TD-12". */
  number: number;
  /** Set when the card stands for a Study Hub assignment: then the assignment holds its details. */
  assignmentId: string | null;
  title: string;
  notes: string;
  courseId: string | null;
  pageId: string | null;
  dueDate: string | null;
  /** 0 none, 1 low, 2 medium, 3 high. */
  priority: number;
  points: number | null;
  estimateMin: number | null;
  checklist: ChecklistItem[];
  createdAt: number;
  updatedAt: number;
}

export interface PlanData {
  boards: PlanBoard[];
  columns: PlanColumn[];
  cards: PlanCard[];
}

/** One save: a new item needs its board (for columns and cards) and its sortKey. */
export interface PlanChanges {
  boards?: (Partial<Pick<PlanBoard, 'name' | 'sortKey'>> & { id: string; deleted?: boolean })[];
  columns?: (Partial<Pick<PlanColumn, 'boardId' | 'name' | 'kind' | 'sortKey' | 'collapsed'>> & { id: string; deleted?: boolean })[];
  cards?: (Partial<Omit<PlanCard, 'id' | 'createdAt' | 'updatedAt'>> & { id: string; deleted?: boolean })[];
}

export type Repeat = 'none' | 'daily' | 'weekly' | 'monthly';

export interface CalEvent {
  id: string;
  title: string;
  startDate: string;
  /** null for all-day events. */
  startTime: string | null;
  endDate: string;
  endTime: string | null;
  /** Palette key; empty means the default color. */
  color: string;
  location: string;
  notes: string;
  repeat: Repeat;
  repeatUntil: string | null;
  pageId: string | null;
  createdAt: number;
  updatedAt: number;
  deletedAt: number | null;
  tags: string[];
  /** Dates a repeating event skips. */
  exdates: string[];
  sourceUid: string | null;
}

/** The notes page for one session of an event. */
export interface OccurrencePage {
  eventId: string;
  date: string;
  pageId: string;
}

/** Spaced-repetition progress of a flashcard. */
export interface CardReview {
  /** Next due date. */
  due: string;
  /** Days until the next review (0 = again today). */
  interval: number;
  ease: number;
  reps: number;
  lapses: number;
}

/** A page's flashcards, counted for today. */
export interface Deck {
  pageId: string;
  /** Cards with something on the front. */
  count: number;
  /** Studied before and due today (or earlier). */
  due: number;
  /** Never studied. */
  fresh: number;
  /** Learned well enough to be shown three weeks apart. */
  mastered: number;
}

/** Inline editor content (text with marks, line breaks, links), read only. */
export interface RichNode {
  type: string;
  text?: string;
  marks?: { type: string; attrs?: Record<string, unknown> }[];
  attrs?: Record<string, unknown>;
  content?: RichNode[];
}

/** A flashcard block in a page. */
export interface Card {
  pageId: string;
  id: string;
  front: string;
  back: string;
  /** Each side as written, with its formatting. */
  frontContent: RichNode[];
  backContent: RichNode[];
  review: CardReview | null;
}

export interface Reminder {
  key: string;
  /** When (ms since the epoch). */
  at: number;
  title: string;
  body: string;
}

export type EventPatch = { exdates?: string[]; sourceUid?: string } & Partial<
  Pick<
    CalEvent,
    | 'title'
    | 'startDate'
    | 'startTime'
    | 'endDate'
    | 'endTime'
    | 'color'
    | 'location'
    | 'notes'
    | 'repeat'
    | 'repeatUntil'
    | 'pageId'
  >
>;

export interface FileMeta {
  id: string;
  /** Display name, with extension. */
  name: string;
  /** Name of the bytes inside the data folder (its tdfile URL). */
  stored: string;
  mime: string;
  size: number;
  createdAt: number;
  updatedAt: number;
  deletedAt: number | null;
  /** The bytes are gone from disk. */
  missing: boolean;
  tags: string[];
}

export interface Tag {
  name: string;
  /** Palette key, or empty for the default. */
  color: string;
}

/** An unchecked to-do item inside a page. */
export interface Todo {
  pageId: string;
  /** Position among the page's to-dos, in document order. */
  index: number;
  text: string;
  /** Raw content of the item; proves it hasn't changed when toggling. */
  key: string;
}

export interface FileUsage {
  fileId: string;
  pageIds: string[];
}

/** Everything that can sit in the trash. */
export type TrashTable = 'pages' | 'events' | 'files';

// ------------------------------------------------------------------ databases

export type PropertyType =
  | 'title'
  | 'text'
  | 'number'
  | 'select'
  | 'multiSelect'
  | 'status'
  | 'date'
  | 'checkbox'
  | 'url'
  | 'email'
  | 'phone'
  | 'files'
  | 'relation'
  | 'rollup'
  | 'formula'
  | 'created'
  | 'edited'
  | 'tags'
  | 'area'
  /** Retired (a school course): old databases may still have one; it shows empty and can only be retyped or deleted. */
  | 'course'
  | 'id'
  | 'button';

/** A choice of a select, multi-select or status property. */
export interface SelectOption {
  id: string;
  name: string;
  /** Palette key (see colors.ts). */
  color: string;
  /** Status options only: which stage it belongs to. */
  group?: 'todo' | 'doing' | 'done';
}

export type NumberFormat = 'number' | 'comma' | 'percent' | 'dollar' | 'euro' | 'pound' | 'yen' | 'rupee';

export type RollupFn =
  | 'show'
  | 'count'
  | 'countValues'
  | 'sum'
  | 'average'
  | 'min'
  | 'max'
  | 'percentChecked'
  | 'percentDone'
  | 'earliest'
  | 'latest';

export interface PropertyConfig {
  /** Shown as a tooltip on the column. */
  description?: string;
  /** Select, multi-select and status. */
  options?: SelectOption[];
  /** Number. */
  format?: NumberFormat;
  decimals?: number | null;
  display?: 'number' | 'bar' | 'ring';
  /** The value that fills a bar or ring (default 100). */
  max?: number;
  /** Date: also show these dates on the Calendar. */
  onCalendar?: boolean;
  /** Formula. */
  expression?: string;
  /** Relation: the database it links to, and its twin property there. */
  database?: string;
  back?: string | null;
  /** Rollup: a relation property, a property of the linked rows, and how to sum them up. */
  relation?: string;
  target?: string;
  fn?: RollupFn;
  /** ID: text before the number ("TASK-12"). */
  prefix?: string;
  /** Relation to its own database: this one holds each row's parent (sub-items). */
  parent?: boolean;
  /** Button: what it says and what it does. */
  label?: string;
  actions?: DbAction[];
  /** Kept for an outside calendar or task list: never shown (see `visibleProps`). */
  system?: boolean;
}

/** Something a button or an automation does. */
export type DbAction =
  /** Sets a property of the row (the trigger page, for an automation). */
  | { type: 'set'; prop: string; value: ActionValue }
  /** Adds a row to a database (this one or another), maybe linked back to this row, with values of its own. */
  | { type: 'add'; db: string; title?: string; link?: string | null; open?: boolean; cells?: CellAction[] }
  /** Opens the row as a page. */
  | { type: 'open' }
  /** Opens a web address. */
  | { type: 'url'; url: string }
  /** Automations: changes rows of a database, those a filter finds or those a variable holds. */
  | { type: 'edit'; db: string; target: EditTarget; sets: CellAction[] }
  /** Automations: a notification here (system and inbox), naming people. */
  | { type: 'notify'; to: Recipient[]; message: string }
  /** Automations: an email draft in the mail app (a mailto: link; nothing is sent by the app). */
  | { type: 'mail'; to: Recipient[]; cc?: Recipient[]; bcc?: Recipient[]; subject: string; message: string; replyTo?: string }
  /** Automations: JSON about the trigger page POSTed to an address. */
  | { type: 'webhook'; url: string }
  /** Automations: a message to the Slack incoming webhook set in Settings. */
  | { type: 'slack'; message: string }
  /** Automations: named values (formulas) later actions can use. */
  | { type: 'vars'; vars: AutoVar[] };

/** A property and what to put in it. */
export interface CellAction {
  prop: string;
  value: ActionValue;
}

/** The rows an "edit pages in" action changes. */
export type EditTarget =
  | {
      mode: 'filter';
      filter?: FilterGroup;
      /** Legacy (read only): flat rules, converted with `toTree`. */
      filters?: FilterRule[];
      match?: 'all' | 'any';
    }
  | { mode: 'var'; name: string };

/** Who a notification or email is for: a row (of a People database, say), the rows (or address) in a property of the trigger page, or an address. */
export type Recipient = { kind: 'row'; id: string } | { kind: 'prop'; prop: string } | { kind: 'email'; email: string };

/** A variable: its name (used in later formulas as is) and its value: a formula, or the pages a filter finds in a database. */
export interface AutoVar {
  name: string;
  formula: string;
  /** Instead of the formula: these pages (a list of rows, like a relation's). */
  query?: {
    db: string;
    filter?: FilterGroup;
    /** Legacy (read only): flat rules, converted with `toTree`. */
    filters?: FilterRule[];
    match?: 'all' | 'any';
  } | null;
}

/** The value a "set" action gives. */
export type ActionValue =
  | { mode: 'value'; value: CellValue }
  | { mode: 'clear' }
  /** A date: today, or some days from it. */
  | { mode: 'today'; days?: number }
  /** A date and time: right now. */
  | { mode: 'now' }
  /** A checkbox: flipped. */
  | { mode: 'toggle' }
  /** A number: raised (or lowered) by an amount. */
  | { mode: 'add'; by: number }
  /** A list (multi-select, relation, tags): these added, the rest kept. `@trigger` is the trigger page, `$Name` a variable's rows. */
  | { mode: 'include'; ids: string[] }
  /** A list: these taken out, the rest kept. */
  | { mode: 'exclude'; ids: string[] }
  /** Text with mentions and formulas ("{Name}", "{@today}", "{=…}", "{$Variable}"), read as the property's kind of value. */
  | { mode: 'text'; text: string };

/** How a "property edited" trigger looks at the change. */
export type ChangeOp = 'edited' | 'is' | 'contains' | 'added' | 'removed';

/** What starts an automation. */
export type AutoTrigger =
  /** A page (row) is added to the database. */
  | { kind: 'added' }
  /** A property (or any, when `prop` is null) is edited; `value` narrows it for `is`, `contains`, `added` and `removed`. */
  | { kind: 'changed'; prop: string | null; op: ChangeOp; value?: string | number | boolean | null }
  /** A clock: every day, weekday, week (on `days`, 0 = Sunday) or month (on `monthDay`) at `time` ("09:00") in `tz`, between optional dates. */
  | {
      kind: 'schedule';
      every: 'day' | 'weekday' | 'week' | 'month';
      time: string;
      tz: string;
      days?: number[];
      monthDay?: number;
      start?: string | null;
      end?: string | null;
    };

/** A rule: when something happens, do something. */
export interface Automation {
  id: string;
  name: string;
  /** Its first trigger's kind (storage checks it); the triggers themselves are in `config.triggers`. */
  type: 'added' | 'changed' | 'schedule';
  config: {
    /** Off rules are kept but don't run. */
    off?: boolean;
    /** Older rules: "changed" watched this property, and (optionally) the value it changed to. */
    prop?: string;
    to?: string | boolean | null;
    /** What starts it; with several, any of them (or all within a few seconds, with `match: 'all'`). */
    triggers?: AutoTrigger[];
    match?: 'any' | 'all';
    /** Only when the trigger page also matches this filter. */
    condition?: FilterGroup;
    /** Legacy (read only): flat conditions; `condition` wins when set. */
    conditions?: FilterRule[];
    conditionMatch?: 'all' | 'any';
    actions: DbAction[];
    /** Set when a run failed: the rule waits until it's resumed by hand. */
    paused?: { at: number; reason: string } | null;
  };
  sortKey: string;
}

/** One run of an automation, as its history shows it. */
export interface AutomationRun {
  id: string;
  dbId: string;
  ruleId: string;
  ruleName: string;
  trigger: 'added' | 'changed' | 'schedule' | 'manual';
  pageId: string | null;
  startedAt: number;
  finishedAt: number | null;
  status: 'ok' | 'failed';
  error: string | null;
  steps: RunStep[];
}

/** What one action of a run did. */
export interface RunStep {
  type: DbAction['type'];
  ok: boolean;
  /** In words: "Set Status", "Added Task", "POST https://… → 200". */
  text: string;
  /** For webhooks and Slack: what was sent and what came back. */
  sent?: unknown;
  status?: number;
  reply?: string;
  error?: string;
}

/** A notification an automation left in the inbox. */
export interface InboxItem {
  id: string;
  createdAt: number;
  title: string;
  body: string;
  pageId: string | null;
  readAt: number | null;
}

export interface Property {
  id: string;
  name: string;
  type: PropertyType;
  config: PropertyConfig;
  sortKey: string;
}

export type ViewType = 'table' | 'board' | 'gallery' | 'list' | 'calendar' | 'chart' | 'timeline' | 'form';

export type CalcFn =
  | 'none'
  | 'count'
  | 'countValues'
  | 'countEmpty'
  | 'countUnique'
  | 'percentFilled'
  | 'percentEmpty'
  | 'sum'
  | 'average'
  | 'median'
  | 'min'
  | 'max'
  | 'range'
  | 'checked'
  | 'unchecked'
  | 'percentChecked'
  | 'earliest'
  | 'latest';

export interface FilterRule {
  id: string;
  prop: string;
  op: string;
  value?: unknown;
}

/** A group of filter rules and nested groups, joined by and / or. */
export interface FilterGroup {
  id: string;
  match: 'and' | 'or';
  items: FilterNode[];
}

export type FilterNode = FilterRule | FilterGroup;

export interface SortRule {
  prop: string;
  dir: 'asc' | 'desc';
}

export interface ViewConfig {
  /** Where a plain click on a row opens its page (unset: the side peek). */
  openIn?: 'peek' | 'page';
  /** The filter tree; wins over the legacy fields below. */
  filter?: FilterGroup;
  /** Legacy (read only): flat rules, converted with `toTree`. */
  filters?: FilterRule[];
  /** Legacy (read only): whether rows must match every filter or any of them. */
  match?: 'all' | 'any';
  sorts?: SortRule[];
  /** Property to group by (a board's columns). */
  group?: string | null;
  /** Group keys folded away (table) or hidden (board). */
  collapsed?: string[];
  hideEmptyGroups?: boolean;
  /** Properties not shown in this view. */
  hidden?: string[];
  /** Properties shown on cards (board, gallery, list), when not all. */
  shown?: string[];
  /** Table column widths. */
  widths?: Record<string, number>;
  /** Wrap long text in table cells. */
  wrap?: boolean;
  /** Table: where New adds rows (the bottom unless set). */
  newRows?: 'top' | 'bottom';
  /** Table: keep the leading columns in place through this property (null: none). */
  freezeThrough?: string | null;
  /** The summary under each table column. */
  calc?: Record<string, CalcFn>;
  /** Gallery and board cards. */
  cardSize?: 'small' | 'medium' | 'large';
  /** Gallery: what fills a card's top ("page": the first image in it, or a files property). */
  cover?: string;
  /** Calendar and timeline: which date property places rows. */
  dateProp?: string;
  /** Timeline: a second date property that ends each bar (else the date's own end). */
  endProp?: string | null;
  /** Timeline: how much time one column is. */
  scale?: 'day' | 'week' | 'month' | 'quarter';
  /** Timeline: show the list of titles beside the bars. */
  showTable?: boolean;
  /** Sub-items: shown under their parent (default), or as plain rows. */
  subItems?: 'nested' | 'flat';
  /** The template new rows from this view start from ('' for an empty row). */
  template?: string;
  /** Form: its heading, a note under it, and the fields to fill in. */
  form?: {
    title?: string;
    intro?: string;
    fields: FormField[];
    submit?: string;
    /** On the web: what the page after sending says ('' or unset: the default thanks). */
    thanks?: string;
    /** On the web: whether that page offers to send another answer (unset: yes). */
    again?: boolean;
    /** How many answers from the web this database has been given as rows, on any computer: a count, shown when sharing. */
    collected?: number;
  };
  /** Chart: what to count. */
  chart?: {
    kind: 'bar' | 'donut' | 'line';
    /** Property along the bottom (or the slices). */
    x: string;
    /** Count rows, or sum/average a number property. */
    agg: 'count' | 'sum' | 'average';
    y?: string;
  };
}

/** One question of a form view: a property, and how the form asks for it. */
export interface FormField {
  prop: string;
  required?: boolean;
  /** The question in the form's own words (unset or '': the property's name). */
  label?: string;
  /** A line under the question (unset: the property's description, if it has one). */
  help?: string;
  /** What an empty field shows (unset or '': the kind's own). */
  placeholder?: string;
  /** A number question's least and most (unset or null: no limit). */
  min?: number | null;
  max?: number | null;
}

export interface DbView {
  id: string;
  name: string;
  type: ViewType;
  config: ViewConfig;
  sortKey: string;
}

/** A database's schema; its title and icon are its page's. */
export interface DatabaseSchema {
  id: string;
  description: string;
  /** The built-in database this is, or '' for one the user made. */
  role: '' | 'areas' | 'projects' | 'tasks' | 'notes';
  properties: Property[];
  views: DbView[];
  automations: Automation[];
}

/** A date property's value: "YYYY-MM-DD", or "YYYY-MM-DDTHH:MM" with a time. */
export interface DateValue {
  start: string;
  end?: string;
}

export type CellValue = string | number | boolean | string[] | DateValue | null;

export interface DbRow {
  /** The row's page id. */
  id: string;
  dbId: string;
  sortKey: string;
  number: number;
  cells: Record<string, CellValue>;
  /** The first image in the row's page (a gallery card's picture). */
  cover?: string | null;
  /** A template new rows can start from, not a row of its own. */
  template?: boolean;
}

export interface NewRow {
  title: string;
  icon?: string;
  sortKey: string;
  cells: Record<string, CellValue>;
  template?: boolean;
  /** A template whose body and tags the row starts with. */
  fromTemplate?: string;
}

export interface CreatedRow {
  page: PageMeta;
  row: DbRow;
}

/** A past conversation with the assistant, kept on this computer. */
export interface ChatMeta {
  /** A UUID the caller makes. */
  id: string;
  title: string;
  /** Milliseconds since the epoch. */
  createdAt: number;
  updatedAt: number;
}

export interface Chat extends ChatMeta {
  /** JSON text the app wrote; opaque to the storage. */
  data: string;
}
