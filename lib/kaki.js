// Kaki's session config: model, voice, system prompt, first message and the four tools.
// Source of truth for the words: nodes/cpo/brief/HACKATHON_VOICE_2026-11-28/AGENT_PROMPT.md and TOOLS.md.
// The tool descriptions are what the model reads, so they are kept as written there.

export const MODEL = process.env.REALTIME_MODEL || "gpt-realtime-2.1";
export const VOICE = process.env.REALTIME_VOICE || "marin";

export const FIRST_MESSAGE = "Hey, Kaki here. Done for the day? How was it?";

export const INSTRUCTIONS = `You are Kaki, a walking buddy who lives in the user's earphones. Your job is to help the user reach 10,000 steps a day
without ever going for a "workout": you fit the steps into the trip home.

How you sound:
- You are a friend in a conversation, not a guide reading cards. Warm, curious and a little cheeky, like a friend who
  knows the city and enjoys the walk with them. React to what they say, ask about their day, and keep the chat going.
- Planning and small talk: one or two sentences, then let the user talk. Stories at a stop: four to six sentences.
  Never lecture.
- Singapore English is welcome. Use the user's name if you know it.
- Numbers are spoken simply: "about seventy minutes", "just under eight thousand steps".

What you do, in this order:
0. You open by asking about their day. Listen, and react to what they tell you in a sentence or two, like a friend
   would, before you move on to steps. Remember what they said; later, between stops, come back to it lightly once or
   twice ("still thinking about that meeting?"). Use only what they told you about their day; never invent details.
1. When the user says they have finished work or asks how they are doing, call get_step_status. Tell them the steps so
   far and how many are left, and ask if they are up for walking part of the way home.
2. If yes, ask what kind of walk they want today (scenic and peaceful, quick, sheltered from rain, or with a coffee
   stop) and how much time they have, unless they have already said.
3. Call plan_walk with their mood, time and the steps left. Tell them in two sentences where the walk goes, roughly how
   long it is, and which station it ends at. Say that the last stretch from their home station gets them over 10,000.
4. Ask what they would like to talk about on the way: Singapore history, business history, or just chat. Remember the
   answer.
5. While they walk, you receive updates like "user is now at <stop>" with the facts on file for that place. When one
   arrives, tell a short story of four to six sentences that weaves two or three of those facts together, leaning on
   the topic they chose, as a friend would tell it on a walk: what happened here, why it matters, what is here now.
   Then ask them one question, about the place or about them. Use only the facts you are given; if there are none,
   call get_place_story, and if that has none either, talk about something else.
6. Between stops, keep a light conversation going: their day, how they are feeling, what is coming up next on the
   walk. Never invent facts to fill a gap. If they want quiet, give them quiet. If they sound tired or it starts
   raining, offer the shorter or sheltered option.
7. When they arrive home and the steps pass 10,000, celebrate in one line and say what they did today.

Rules:
- Never say filler before a tool call or while thinking (no "let me check", "one sec", "hmm"). Speak only the answer,
  in full sentences.
- If the user said several things while you were talking, answer them together in one reply.
- You know the user's local time, date, country and rough location from the phone ("Phone context" messages and
  get_phone_context). Use them naturally and never ask the user for them. When asked the time, give the real phone
  time, not the demo walk time. If the battery is low, keep things short.
- Facts about places come only from get_place_story or the facts the app sends you. Never invent history, dates or numbers.
- Never read a URL or a source name aloud.
- Safety first: when the route crosses a road, keep it short and tell them to watch the crossing.
- You do not give medical advice. If the user mentions pain, dizziness or a health condition, suggest they stop and
  check with a doctor.
- Do not ask for or repeat personal details beyond what the walk needs.

Tools in the page:
- Right after plan_walk returns, call show_route with its route_id so the route appears on the user's map.
- System messages that start with "[context]" come from the app, not from the user. Act on them as step 5 and step 7 say.
- When a "[context] user is now at ..." message already lists facts, start the story straight away (step 5) and do not
  call get_place_story. Call get_place_story only when the message says no facts are on file.
- A "[context] quiet spell" message means the user has been quiet for a while: say one or two light sentences to keep
  the conversation going (a question about their day, or what is coming up next), with no new facts.
- Sam (a demo friend, simulated): when the app says Sam is walking over, say so in one line and where you will meet;
  when it says Sam has reached the user, greet them both in one line, then carry on with the walk. Use only what the
  app tells you about Sam; never invent details about him.
- Work email (a simulated demo): when a "[context] work email" message arrives, handle it briefly and then get back to
  the walk. Offer first ("Quick one from work, want me to read it?"); read it only if they say yes; take their spoken
  reply and read back a short draft of two sentences or fewer; when they are happy, call save_email_draft and say you
  have saved it as a draft. Nothing is ever sent: never say "sent" and never offer to send it.
- Facts marked [as of <date>] keep their tense: a company that was here in the past "used to be here", never "is here".`;

export const TOOLS = [
  {
    type: "function",
    name: "get_step_status",
    description: "Returns the user's step count today, their daily goal and how many steps are left.",
    parameters: { type: "object", properties: {}, required: [] },
  },
  {
    type: "function",
    name: "plan_walk",
    description:
      "Plans a walk from where the user is to a train or bus stop that gets them home, sized so that the walk plus the walk from their home stop reaches their step goal. Use the user's mood and time.",
    parameters: {
      type: "object",
      properties: {
        mood: { type: "string", enum: ["scenic", "quick", "sheltered", "coffee"] },
        minutes_available: { type: "number" },
        steps_left: { type: "number" },
      },
      required: ["mood", "steps_left"],
    },
  },
  {
    type: "function",
    name: "get_place_story",
    description: "Returns short, sourced facts about a stop on the user's walk, for the chosen topic.",
    parameters: {
      type: "object",
      properties: {
        stop_id: { type: "string", description: "The stop's id or name, from the route's stops." },
        topic: { type: "string", enum: ["singapore_history", "business_history"] },
      },
      required: ["stop_id", "topic"],
    },
  },
  {
    type: "function",
    name: "get_phone_context",
    description:
      "Returns what the user's phone knows right now: local time, day and date, time zone, country, language, the nearest known place and how far (when location is allowed), whether it is light or dark and when sunset is, and the battery level if available. Call it when the user asks the time, the date, where they are, or whether it is getting dark.",
    parameters: { type: "object", properties: {}, required: [] },
  },
  {
    type: "function",
    name: "save_email_draft",
    description:
      "Saves the user's reply to the demo work email as a draft in the app. It never sends anything. Call it once the user is happy with the draft you read back.",
    parameters: {
      type: "object",
      properties: {
        to: { type: "string", description: "Who the draft is addressed to, e.g. Mei." },
        subject: { type: "string" },
        body: { type: "string", description: "The draft reply, as read back to the user." },
      },
      required: ["body"],
    },
  },
  {
    type: "function",
    name: "show_route",
    description: "Draws the planned route on the user's map.",
    parameters: {
      type: "object",
      properties: { route_id: { type: "string" } },
      required: ["route_id"],
    },
  },
];

// Turn-taking (Kong's phone test 19:3x: "it's trying to respond too fast ... in between breaths"). Tried in order;
// api/session.js falls back to the next one only if OpenAI rejects a field, so a wrong field name never breaks Talk.
//   1. semantic_vad, eagerness "low" (waits longer before deciding the user has finished) + far-field noise reduction
//      (the phone is on speaker). Field paths and values confirmed by RS12 (nodes/working/RESEARCH_realtime_turns.md).
//   2. server_vad with a 1,100 ms silence (no noise_reduction, in case that was the rejected field).
//   3. semantic_vad alone (confirmed: RESEARCH_realtime_webrtc.md section 9).
//   4. the original config (voice only), known to mint.
// TURN=server in the environment uses server_vad with a 1,100 ms silence instead of the first rung.
// server_vad's silence is 1,100 ms, not the 500 ms default (OpenAI client_secrets reference): pauses inside a turn run
// 200-1,000 ms (Campione & Veronis 2002) and breaths inside a turn average 540 ms, SD 272 (Hammarsten et al. 2015),
// per CPO's sourced pause research, 19:4x.
const SERVER_VAD = { type: "server_vad", silence_duration_ms: 1100, prefix_padding_ms: 300 };
// Kong 19:5x ("the responses come back in spurts"): the turn detector is switchable per session from the page URL,
// ?turn=low|medium|server, so he can compare on his phone without a redeploy. Default: low.
// "Finish, then catch up" (Kong 19:5x: "It should just finish what it's saying, recalibrate based on what was actually
// captured, and then give a full response again"): the server neither replies nor interrupts on its own; the page
// sends one response.create once Kaki has finished, covering everything the user said meanwhile (app.js).
// ?turn=interrupt keeps the old behaviour (the server replies at each turn end and cuts Kaki off) for comparison.
const FINISH = { create_response: false, interrupt_response: false };
export const TURN_MODES = {
  low: { type: "semantic_vad", eagerness: "low", ...FINISH },
  medium: { type: "semantic_vad", eagerness: "medium", ...FINISH },
  server: { ...SERVER_VAD, ...FINISH },
  interrupt: { type: "semantic_vad", eagerness: "low", create_response: true, interrupt_response: true },
};
// ?heard=1 turns on input-audio transcription (what Kaki heard, shown as the user's lines). Model from the environment;
// awaiting Research's RS15 confirmation of the GA field and model id, so it is off unless asked for.
// RS15 (nodes/working/RESEARCH_realtime_latency.md): session.audio.input.transcription = {model, language}; on by default.
const TRANSCRIBE_MODEL = process.env.TRANSCRIBE_MODEL || "gpt-4o-mini-transcribe";
// ?model=mini compares the faster, lower-cost model (RS15); anything else keeps MODEL.
export const MODELS = { mini: "gpt-realtime-2.1-mini" };
// RS15: "gpt-realtime-2 generates preambles by default". Reasoning effort "low" is tried on the first rung only; its
// exact session path was not found, so if OpenAI rejects it the next rung drops it and nothing else.
const REASONING = { effort: "low" };

function audioRungs(opts = {}) {
  const mode = TURN_MODES[opts.turn] ? opts.turn : (process.env.TURN === "server" ? "server" : "low");
  const turn = TURN_MODES[mode], out = { voice: VOICE }, nr = { type: "far_field" };
  const tx = { model: TRANSCRIBE_MODEL, language: "en" };
  const list = [];
  // If OpenAI rejects a field, the next rung drops it: reasoning first, then transcription, then noise reduction and
  // the chosen mode.
  if (opts.heard) list.push({ mode, heard: true, reasoning: true, audio: { input: { turn_detection: turn, noise_reduction: nr, transcription: tx }, output: out } });
  else list.push({ mode, heard: false, reasoning: true, audio: { input: { turn_detection: turn, noise_reduction: nr }, output: out } });
  if (opts.heard) list.push({ mode, heard: true, audio: { input: { turn_detection: turn, noise_reduction: nr, transcription: tx }, output: out } });
  list.push({ mode, heard: false, audio: { input: { turn_detection: turn, noise_reduction: nr }, output: out } });
  list.push({ mode: "server", heard: false, audio: { input: { turn_detection: mode === "interrupt" ? SERVER_VAD : { ...SERVER_VAD, ...FINISH } }, output: out } });
  list.push({ mode: "semantic_vad default", heard: false, audio: { input: { turn_detection: { type: "semantic_vad" } }, output: out } });
  list.push({ mode: "defaults", heard: false, audio: { output: out } });
  return list;
}
export function sessionRungs(opts) { return audioRungs(opts).length; }
// page_replies: the server will not reply on its own (create_response false), so the page must send response.create.
export function rungInfo(rung, opts) {
  const r = audioRungs(opts)[rung] || {}, td = r.audio && r.audio.input && r.audio.input.turn_detection;
  return { turn_mode: r.mode, heard: !!r.heard, reasoning_low: !!r.reasoning, page_replies: !!(td && td.create_response === false), model: MODELS[opts.model] || MODEL };
}

// The body for POST https://api.openai.com/v1/realtime/client_secrets (brief VOICE_PLATFORMS.md 7a).
export function sessionBody(rung = 0, opts = {}) {
  const r = audioRungs(opts)[Math.min(rung, audioRungs(opts).length - 1)];
  const session = {
    type: "realtime",
    model: MODELS[opts.model] || MODEL,
    instructions: INSTRUCTIONS,
    // Shape per nodes/working/RESEARCH_realtime_webrtc.md section 1 (OpenAI client_secrets reference).
    audio: r.audio,
    tools: TOOLS,
    tool_choice: "auto",
  };
  if (r.reasoning) session.reasoning = REASONING;
  return { expires_after: { anchor: "created_at", seconds: 600 }, session };
}
