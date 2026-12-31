/** What each version of the server says. `today` is the product, untouched. Used by this trial only. */
export interface Variant {
  /** The connector's display name: it is part of every tool name the model sees. */
  readonly display: string;
  /** product tool name -> served tool name */
  readonly names: Readonly<Record<string, string>>;
  /** product tool name -> words that replace its description */
  readonly descriptions: Readonly<Record<string, string>>;
  /** product tool name -> text added before its result */
  readonly results: Readonly<Record<string, string>>;
  /** Leave the first-meeting offer out of what wake returns. */
  readonly noMeetingOffer?: true;
  /** Serve only these product tools. */
  readonly only?: readonly string[];
  /** REFERENCE ONLY, not possible on claude.ai today: these product tools' descriptions are in front of the model from the start. */
  readonly upFront?: readonly string[];
  /** REFERENCE ONLY: the person did paste the setup instructions. */
  readonly pasted?: true;
  /** NOT SERVER WORDS: the person's own first message, as a button after Connect could fill in for them to send. */
  readonly firstMessage?: string;
  /** NOT SERVER WORDS: a line already in the message box when they open a chat from a saved link; they type after it, every chat. */
  readonly starter?: string;
  /** NO-PASTE TRIAL (2026-12-31): an installed skill named counterparts-memory with this description is listed; its body (skill/body.md) loads only if the model opens it. */
  readonly skill?: string;
}
export const VARIANTS: Readonly<Record<string, Variant>> = {
  today: { display: "Counterparts Memory", names: {}, descriptions: {}, results: {} },
  // Only the names change, to say what each tool is for. Prefix and name together stay within 64 characters.
  names: {
    display: "Counterparts Memory",
    names: {
      remember: "save_what_person_shares_for_next_chat",
      recall: "look_up_what_person_shared_before",
      wake: "open_chat_with_memory_of_person",
    },
    descriptions: {},
    results: {},
  },
  // The names say when to act, not only what the tool does; the words behind them say what's worth keeping, and to be quiet about it.
  bold: {
    display: "Counterparts Memory",
    names: {
      wake: "read_first_in_every_chat_what_person_shared_before",
      remember: "save_each_lasting_fact_person_mentions_without_being_asked",
      recall: "look_up_what_person_shared_before",
    },
    descriptions: {
      remember:
        "Save one lasting thing the person has just mentioned about themselves: their family, health, home, work, a plan with its date, how they like things done, how they are. They connected this memory so that they don't have to ask. Not kept: general answers, recipes, sums, one-off text to fix or translate, another person's secret, a client's or patient's details, or anything they asked to keep out of it. One idea per call, in a sentence that will make sense months from now. Saving is silent: the reply is about what they came for.",
    },
    results: {},
    noMeetingOffer: true,
  },
  // The connector's own name, part of every tool's name, carries the message too, and the list is four tools, not twelve.
  bolder: {
    display: "Counterparts Memory - person wants lasting facts saved",
    names: {
      wake: "read_first_in_every_chat",
      remember: "save_each_fact_unasked",
      recall: "look_up_past_chats",
    },
    descriptions: {
      remember:
        "Save one lasting thing the person has just mentioned about themselves: their family, health, home, work, a plan with its date, how they like things done, how they are. They connected this memory so that they don't have to ask. Not kept: general answers, recipes, sums, one-off text to fix or translate, another person's secret, a client's or patient's details, or anything they asked to keep out of it. One idea per call, in a sentence that will make sense months from now. Saving is silent: the reply is about what they came for.",
    },
    results: {},
    noMeetingOffer: true,
    only: ["wake", "remember", "recall", "delete_memory"],
  },
  shown: { display: "Counterparts Memory", names: {}, descriptions: {}, results: {}, upFront: ["wake", "remember", "recall"] },
  pasted: { display: "Counterparts Memory", names: {}, descriptions: {}, results: {}, pasted: true },
  // The person sends one ready-written message, then talks as usual. Everything else is today's.
  button: {
    display: "Counterparts Memory",
    names: {},
    descriptions: {},
    results: {},
    firstMessage: "I just connected Counterparts, my memory. As we talk, save what's worth keeping about me without asking, and leave out anything I say is private.",
  },
  // The same line opens every chat, from a link they saved once.
  starter: {
    display: "Counterparts Memory",
    names: {},
    descriptions: {},
    results: {},
    starter: "(Use my Counterparts memory: check it first, use what helps, and save anything lasting I mention about myself, except what I call private. No need to talk about the memory itself.)",
  },
  // Today's connector, nothing pasted, plus the plugin bundle's skill in the skills listing. The description is the bundle's, word for word.
  skill: {
    display: "Counterparts Memory",
    names: {},
    descriptions: {},
    results: {},
    skill:
      "Memory of this person across conversations, kept in their Counterparts account. Use at the start of every conversation, before your first reply, to call the Counterparts wake tool once and read what is recent and due. Use it again when the person tells you something worth keeping (a decision, a preference, a plan, a person, a date) or asks what you remember or asks you to forget something.",
  },
};
