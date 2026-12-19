import type {
  AreaReview,
  AssistantNote,
  DeskCalendar,
  DeskAutonomy,
  DeskCorrection,
  DeskEvent as CortexDeskEvent,
  DeskInterrupt as CortexDeskInterrupt,
  DeskInterruptReason,
  InterruptReasonView as CortexInterruptReasonView,
  DeskItem as CortexDeskItem,
  DeskLink as CortexDeskLink,
  DeskStudioDraft,
  DeskStudioThread,
  DeskView as CortexDeskView,
  DeskPhrase,
  MailRoundGroupView,
  MailRoundMailView,
  MailRoundView,
  MailRuleView,
  MailSweepView,
  MyDayResponse,
  MyDayView,
  OutlineNode,
  RoutineView as CortexRoutineView,
  StudioThreadView,
  SweepMailView,
  ThreadThinking,
} from "@the-metafactory/cortex/desk-api";

export type {
  ConversationDetail,
  ConversationEntriesResponse,
  ConversationEntry,
  ConversationInputResponse,
  ConversationMeta,
  ConversationResponseUpdate,
  ConversationState,
  ConversationWrittenResponse,
  ExchangeLine,
  Organize,
  OverviewPage,
  OverviewRow,
  SubmissionView,
} from "@the-metafactory/cortex/desk-api";
export type { AskRefusalReason, AskCardReference, AskReferenceView, ConversationAskResponse, DeadlineEvidenceLink, DeskCardSource } from "@the-metafactory/cortex/desk-api";
export type { PlacementSnapshot, PlacementObservation, PlacementTarget, PlacementBudget, PlacementState, PlacementMode, PlacementReason } from "@the-metafactory/cortex/desk-api";
export type { LiveWorkCriterion, LiveWorkEvidence, LiveWorkRun, LiveWorkSnapshot, LiveWorkSource, LiveWorkSourceReading } from "@the-metafactory/cortex/desk-api";
export type { DeskAction, DeskItemKind, DeskMention, RulingChoice, RulingExplanation, StudioResponse } from "@the-metafactory/cortex/desk-api";
export type {
  LogEntry as StudioLogEntry,
  MaterialLink as StudioMaterial,
  MyDayOutlineNode as OutlineRow,
  NoteKind as StudioNoteKind,
  NoteStatus as StudioNoteStatus,
  Recurrence as OutlineRepeat,
  StudioProjectLink as StudioProject,
  ThreadOutcome as StudioOutcome,
  ThreadThinking as StudioThinking,
  ThreadType as StudioThreadType,
} from "@the-metafactory/cortex/desk-api";

export type { MyDayCommand, OutlineCommand, OutlineDetails, SparMode, StudioAct } from "./requests";

export type { DeskCalendar, DeskCorrection, DeskCorrectionMode } from "@the-metafactory/cortex/desk-api";

export type SenderRow = CortexDeskView["vips"][number];

export type CalendarChange = Pick<DeskCalendar, "source" | "name" | "calendarId"> & ({ enabled: boolean; color?: never } | { color: string; enabled?: never });

export type DeskLink = Pick<CortexDeskLink, "kind" | "url" | "labelPhrase">;

export type StudioDraft = Pick<DeskStudioDraft, "text" | "revision" | "editable">;

export type InterruptReason = { code: string } & Omit<DeskInterruptReason, "code" | "phrase"> & {
  phrase?: DeskInterruptReason["phrase"];
};

export type InterruptReasonView = { code: string } & Omit<CortexInterruptReasonView, "code">;

export type DeskInterrupt = Omit<CortexDeskInterrupt, "reason"> & { reason?: InterruptReason };

export type DeskItemDetail = Omit<CortexDeskItem["detail"], "links" | "history" | "refs"> & {
  links: DeskLink[];
  history?: CortexDeskItem["detail"]["history"];
  refs?: CortexDeskItem["detail"]["refs"];
};

export type DeskItem = Omit<CortexDeskItem, "detail" | "interrupt"> & {
  outcome?: "archive" | "attach" | "draft" | "ask";
  detail: DeskItemDetail;
  interrupt?: DeskInterrupt;
};

export type DeskEvent = Pick<CortexDeskEvent, "calendarId" | "calendar" | "source" | "key" | "at" | "end" | "title" | "kind" | "note" | "url" | "online">;

export type DeskAgents = CortexDeskView["agents"];
export type DoneEntry = DeskAutonomy["done"][number];
export type AreaShare = AreaReview;
export interface TodayTask {
  task: Pick<OutlineNode, "id" | "title" | "external">;
  areaTitle: string;
}
export type TodayWin = MyDayView["wins"][number];

export interface DeskDay extends Pick<MyDayView, "date" | "phase" | "undos" | "dayUndo" | "studioTasks" | "cap" | "configuredCaps" | "capsOverridden"> {
  items: readonly TodayTask[];
  alternates: readonly TodayTask[];
  wins?: readonly TodayWin[];
}

export type MailSweepMail = Pick<SweepMailView, "key" | "from" | "subject" | "url">;

export type MailSweep =
  Pick<MailSweepView, "id" | "kind" | "basis" | "target" | "labelPhrase" | "title" | "why"> & { mails: MailSweepMail[] };

export type MailRoundMail = Pick<MailRoundMailView, "key" | "from" | "subject" | "url" | "groupId">;

export type MailRoundGroup = Pick<MailRoundGroupView, "id" | "mails">;

export type MailRound = Pick<MailRoundView, "id" | "revision" | "due" | "nextScheduledAt" | "waiting" | "unavailable"> & {
  groups: MailRoundGroup[];
  mails: MailRoundMail[];
};

export interface MailRoundAnswer {
  message?: string;
  messagePhrase?: DeskPhrase;
  undo?: string;
  mailRound?: MailRound;
}

export type MailRule = Pick<MailRuleView, "id" | "match" | "value" | "action" | "on" | "sentence">;

export interface MailRules {
  rules: MailRule[];
}

export interface RoutineView {
  installed: Pick<CortexRoutineView["installed"][number], "title">[];
  pending: Pick<CortexRoutineView["pending"][number], "decisionId" | "impulseSummary">[];
}

export type DeskView =
  Pick<CortexDeskView, "generatedAt" | "displayName" | "dayOff" | "attention" | "prepared" | "calendarDays" | "weekRevision"> & {
    items: DeskItem[];
    areas?: CortexDeskView["areas"];
    notes?: CortexDeskView["notes"];
    sources?: CortexDeskView["sources"];
    mailLearning?: boolean;
    today: DeskEvent[];
    timeZone?: CortexDeskView["timeZone"];
    assistantName?: CortexDeskView["assistantName"];
    ahead?: DeskEvent[];
    calendars?: CortexDeskView["calendars"];
    calendarAvailability?: CortexDeskView["calendarAvailability"];
    deferred?: CortexDeskView["deferred"];
    myDay?: DeskDay;
    mailSweeps?: MailSweep[];
    mailDigests?: MailSweep[];
    mailRound?: MailRound;
    autonomy?: Pick<DeskAutonomy, "done">;
    routines?: RoutineView | null;
    agents?: DeskAgents;
    mirror?: CortexDeskView["mirror"];
    corrections?: DeskCorrection[];
  };

export type MyDayOutline =
  Pick<MyDayView, "date" | "revision" | "outline"> &
  Partial<Pick<MyDayView, "studioProjects" | "studioTasks" | "studioStatus" | "inbox" | "handoffs" | "priority">>;

export type MyDayRead = MyDayOutline & Pick<MyDayResponse, "work" | "now" | "items">;

export type DayPick = Pick<MyDayResponse, "date" | "revision" | "work" | "now">;

export type DayGap = MyDayResponse["now"]["gap"];

export type PickCode = Extract<MyDayResponse["now"]["next"], { item: unknown }>["reason"]["code"];

export interface MyDayChange {
  view: MyDayOutline;
  undo?: string;
  notice?: string;
}

export type StudioNote =
  Pick<AssistantNote, "at" | "kind" | "status" | "because" | "relates" | "text"> &
  Partial<Pick<AssistantNote, "trigger" | "model" | "mode" | "run">>;

type ServedThread = DeskStudioThread["derived"];

export interface StudioDerived {
  waitsOnYou: ServedThread["waitsOnYou"];
  notes: Record<keyof ServedThread["notes"], StudioNote[]>;
}

export type StudioThread = Pick<StudioThreadView, "slug" | "question" | "stand" | "responses"> &
  Partial<Pick<StudioThreadView, "type" | "state" | "closed" | "outcome" | "outcomeText" | "thinkTonight" | "log" | "material" | "thinking">> & {
    notes: StudioNote[];
    derived?: StudioDerived;
  };

export interface StudioList {
  studio: {
    personas?: string[];
    inbox?: { id: string; path?: string; text: string }[];
    active: StudioThread[];
    parked?: StudioThread[];
    closed?: StudioThread[];
  } | null;
}

export interface StudioProposal {
  thread: string | null;
  reason: string;
  threads: { slug: string; question: string }[];
}

export type StudioThinkingRun = Extract<ThreadThinking, { kind: "ready" }>["runs"][number];
