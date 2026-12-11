/**
 * Demo data: a small product studio, Northwind Studio, in the last
 * week before shipping v2 of their field-notes app, plus a weekend climbing
 * group. Every person is a real account (password `demo-password`), so you can
 * sign in as any of them in a second browser and watch things happen live.
 *
 *   bun run db:seed:demo                             # log in as maya_chen / demo-password
 *   SEED_USER=<your username> bun run db:seed:demo   # you take Maya's seat (DMs, unreads, prefs)
 *
 * What the viewer sees, and the feature each part shows off:
 *   #launch        two days of history, @channel/@here, reactions, two threads, a pin
 *   #engineering   code blocks + inline code, a pinned runbook, an edited message,
 *                  a thread where someone replies to a reply, an @mention of you
 *   #design        links, *italic*, ~~strike~~, a thread, unread
 *   #general       a week of chatter (> one page, so scrolling up loads more)
 *   #announcements a pinned @channel post
 *   #random        muted, with unread messages (stays quiet)
 *   #watercooler   muted, but someone @mentions you (still lights up)
 *   Pinned         #launch and the DM with Leo are pinned to the top
 *   DMs            read receipts (seen / not yet seen), a thread inside a DM, an
 *                  edited message, an unread @mention, quick back-and-forth
 *   Mentions       several @you across rooms, for the Mentions & reactions page
 *   Climbing Crew  a second server you're a plain member of (owned by Theo)
 *
 * In production it only runs with ALLOW_DEMO_SEED=true and a private
 * DEMO_PASSWORD (see deploy/README.md). There, only maya_chen keeps the public
 * `demo-password` (the sign-in page fills it in); everyone else gets DEMO_PASSWORD.
 *
 * Re-running replaces the previous demo data. Demo accounts use the
 * @demo.relayx.local email domain, which is how they're found and removed.
 */
import { createId } from "@paralleldrive/cuid2";
import { eq, inArray, like } from "drizzle-orm";
import {
  channels,
  conversations,
  db,
  messagePins,
  messageReactions,
  messages,
  readStates,
  roomPrefs,
  serverMembers,
  servers,
  users,
} from "@repo/database";

import { hashPassword } from "../src/utils/password";

/** Public: it is in this repo and pre-filled on the sign-in page. */
const DEV_PASSWORD = "demo-password";
const isProduction = process.env.NODE_ENV === "production";
const PASSWORD = process.env.DEMO_PASSWORD || DEV_PASSWORD;

if (isProduction && process.env.ALLOW_DEMO_SEED !== "true") {
  console.error("Refusing to seed demo data in production without ALLOW_DEMO_SEED=true.");
  process.exit(1);
}
if (isProduction && (PASSWORD === DEV_PASSWORD || PASSWORD.length < 12)) {
  console.error("Set DEMO_PASSWORD to a private password of at least 12 characters.");
  process.exit(1);
}

const DOMAIN = "demo.relayx.local";
const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;

const PEOPLE = [
  ["maya_chen", "Maya Chen", "Founder & product lead. Ask me about the roadmap, not the launch date."],
  ["leo_okafor", "Leo Okafor", "Engineering lead. Fond of threads, allegedly."],
  ["priya_raman", "Priya Raman", "Content & copy. If it has words in it, I've probably rewritten it twice."],
  ["sam_ortiz", "Sam Ortiz", "Mobile engineer. Currently at war with a mid-range Android phone."],
  ["noor_haddad", "Noor Haddad", "Data & growth. Funnels, dashboards, and the occasional taco run."],
  ["theo_lind", "Theo Lind", "Designer. Weekends on the wall at the climbing gym."],
  ["ada_brooks", "Ada Brooks", "Full-stack engineer. Makes slow things fast."],
] as const;

type Username = (typeof PEOPLE)[number][0];

const CHANNELS = [
  ["general", "Company-wide chatter"],
  ["announcements", "Things everyone should read"],
  ["design", "Work in progress, critique welcome"],
  ["engineering", "Builds, deploys and the occasional fire"],
  ["product", null],
  ["launch", "Everything about the v2 launch"],
  ["research", null],
  ["support", null],
  ["random", null],
  ["watercooler", null],
] as const;

type ChannelName = (typeof CHANNELS)[number][0];

/** hh:mm local time `daysAgo` days back (use for daysAgo ≥ 1). */
function at(daysAgo: number, hh: number, mm: number): Date {
  const date = new Date(Date.now() - daysAgo * DAY);
  date.setHours(hh, mm, 0, 0);
  return date;
}

/** `minutes` before now: today's messages stay in the past whenever you seed. */
function ago(minutes: number): Date {
  return new Date(Date.now() - minutes * MINUTE);
}

async function cleanUp() {
  const demoUsers = await db.select({ id: users.id }).from(users).where(like(users.email, `%@${DOMAIN}`));
  const ids = demoUsers.map((u) => u.id);
  if (ids.length === 0) return;
  // Servers restrict owner deletion, so they go first (channels and messages cascade).
  await db.delete(servers).where(inArray(servers.ownerId, ids));
  await db.delete(users).where(inArray(users.id, ids));
}

type Where = { channelId: string } | { conversationId: string };

async function main() {
  await cleanUp();

  const passwordHash = await hashPassword(PASSWORD);
  const mayaPasswordHash = await hashPassword(DEV_PASSWORD);
  const person = {} as Record<Username, string>;
  for (const [username, displayName, bio] of PEOPLE) {
    const id = createId();
    person[username] = id;
    await db.insert(users).values({
      id,
      username,
      displayName,
      bio,
      email: `${username}@${DOMAIN}`,
      passwordHash: username === "maya_chen" ? mayaPasswordHash : passwordHash,
    });
  }
  const p = person;

  // Your account, if asked for: it takes Maya's place as the viewer.
  let viewerId: string = p.maya_chen;
  const seedUser = process.env.SEED_USER?.trim() || undefined;
  if (seedUser) {
    const [found] = await db.select({ id: users.id }).from(users).where(eq(users.username, seedUser)).limit(1);
    if (!found) {
      console.error(`No user named "${seedUser}". Sign up first, or leave SEED_USER unset.`);
      process.exit(1);
    }
    viewerId = found.id;
  }
  const viewerName = seedUser ?? "maya_chen";

  // ---- Helpers ----
  // Reply id → its thread's first message.
  const threadRoots = new Map<string, string>();

  async function post(where: Where, sender: string, content: string, createdAt: Date, extra: { replyToId?: string; edited?: boolean } = {}): Promise<string> {
    const id = createId();
    const threadRootId = extra.replyToId && (threadRoots.get(extra.replyToId) ?? extra.replyToId);
    if (threadRootId) threadRoots.set(id, threadRootId);
    await db.insert(messages).values({
      id,
      ...where,
      senderId: sender,
      // Mentions of Maya go to whoever is viewing.
      content: content.replaceAll("@maya_chen", `@${viewerName}`),
      clientTempId: createId(),
      replyToId: extra.replyToId,
      threadRootId,
      isEdited: extra.edited ?? false,
      createdAt,
      updatedAt: extra.edited ? new Date(createdAt.getTime() + 4 * MINUTE) : createdAt,
    });
    return id;
  }

  async function react(messageId: string, emoji: string, who: string[]) {
    await db.insert(messageReactions).values([...new Set(who)].map((userId) => ({ messageId, userId, emoji })));
  }

  async function pin(messageId: string, by: string, pinnedAt: Date) {
    await db.insert(messagePins).values({ messageId, pinnedBy: by, pinnedAt });
  }

  async function markRead(userId: string, where: Where, lastReadMessageId: string, lastReadAt: Date) {
    await db.insert(readStates).values({ id: createId(), userId, ...where, lastReadMessageId, lastReadAt });
  }

  async function prefs(where: Where, values: { pinnedAt?: Date; muted?: boolean }) {
    await db.insert(roomPrefs).values({ id: createId(), userId: viewerId, ...where, ...values });
  }

  // ---- Northwind Studio ----
  const serverId = createId();
  await db.insert(servers).values({
    id: serverId,
    name: "Northwind Studio",
    description: "We make Fieldbook, the notebook for people who work outdoors.",
    ownerId: p.maya_chen,
    inviteCode: createId().slice(0, 8).toUpperCase(),
  });
  const memberIds = [...new Set([...Object.values(p), viewerId])];
  await db.insert(serverMembers).values(
    memberIds.map((userId) => ({
      id: createId(),
      serverId,
      userId,
      role: userId === p.maya_chen ? ("OWNER" as const) : userId === p.leo_okafor ? ("ADMIN" as const) : ("MEMBER" as const),
      joinedAt: new Date(Date.now() - 30 * DAY),
    }))
  );

  const channel = {} as Record<ChannelName, string>;
  for (const [position, [name, topic]] of CHANNELS.entries()) {
    const id = createId();
    channel[name] = id;
    await db.insert(channels).values({ id, serverId, name, topic, position });
  }
  const ch = (name: ChannelName): Where => ({ channelId: channel[name] });

  /** Newest message per room, so read markers can be placed. */
  const last = new Map<string, { id: string; at: Date }>();
  async function say(name: ChannelName, who: Username, content: string, when: Date, extra?: { replyToId?: string; edited?: boolean }) {
    const id = await post(ch(name), p[who], content, when, extra);
    const prev = last.get(name);
    if (!prev || prev.at < when) last.set(name, { id, at: when });
    return id;
  }

  // ---- #launch: the main story ----
  const kickoff = await say("launch", "maya_chen", "@channel the v2 launch checklist is live. Has anyone looked at the onboarding numbers? Step two is losing a lot of people on mobile.", at(3, 9, 30));
  await react(kickoff, "👀", [p.leo_okafor, p.priya_raman, p.sam_ortiz, p.noor_haddad, p.theo_lind]);
  await react(kickoff, "🙌", [p.ada_brooks, p.leo_okafor]);
  await pin(kickoff, p.leo_okafor, at(3, 9, 45));

  await say("launch", "noor_haddad", "Here's the funnel from last week: https://example.com/dash/onboarding\nStep two → three is **41%** on Android vs **78%** on iOS.", at(3, 9, 41));

  const assemble = await say("launch", "leo_okafor", "@here sync at 2pm in the big room, we need to settle the launch date today.\nSomeone get @priya_raman in the loop, she has the final copy and we can't ship without it.", at(3, 11, 30));
  await react(assemble, "✅", [p.maya_chen, p.priya_raman, p.theo_lind]);

  const timing = await say("launch", "sam_ortiz", "Sorry @maya_chen, I timed step two at about 4s on a mid-range Android. Most of it is the avatar upload preview.", at(3, 15, 30));
  await react(timing, "😮", [p.maya_chen, p.leo_okafor, p.noor_haddad, p.ada_brooks, p.theo_lind]);
  await react(timing, "🐢", [p.priya_raman, p.leo_okafor]);

  // Thread under the kickoff (4 replies).
  await say("launch", "priya_raman", "I can take a look this afternoon.", at(3, 9, 52), { replyToId: kickoff });
  await say("launch", "sam_ortiz", "Same here. I think the upload preview is the culprit, it blocks the whole step 😅", at(3, 10, 5), { replyToId: kickoff });
  await say("launch", "leo_okafor", "Good call. We could defer the preview until after **Continue**.", at(3, 10, 20), { replyToId: kickoff });
  await say("launch", "maya_chen", "Love it. @sam_ortiz can you prototype that behind a flag?", at(3, 10, 34), { replyToId: kickoff });

  await say("launch", "maya_chen", "Decision from the sync: we ship **Thursday**. Copy freeze Tuesday EOD, code freeze Wednesday noon.", at(3, 14, 40));

  // Today.
  const reminder = await say("launch", "maya_chen", "For the last time, @leo_okafor, please reply in threads! 🙏", ago(180));
  await react(reminder, "😂", [p.priya_raman, p.sam_ortiz, p.noor_haddad]);
  await react(reminder, "🫡", [p.leo_okafor, p.theo_lind]);
  await say("launch", "leo_okafor", "Noted. Threads only from now on 🧵", ago(172), { replyToId: reminder });
  await say("launch", "theo_lind", "Screenshotting this for the retro.", ago(160), { replyToId: reminder });

  const staging = await say("launch", "ada_brooks", "Prototype is up on staging. Step two drops to ~1.2s with the deferred preview.", ago(140));
  await react(staging, "🚀", [p.maya_chen, p.sam_ortiz, p.leo_okafor]);
  const cheers = await say("launch", "priya_raman", "That's huge, nice work @ada_brooks 🎉", ago(137));
  await react(cheers, "🎉", [p.maya_chen, p.leo_okafor, p.sam_ortiz, p.ada_brooks]);
  // Read up to here; the next two are new for you.
  const launchSeen = last.get("launch")!;
  await say("launch", "noor_haddad", "Early numbers from the flag cohort: step two completion is up to 71% on Android 📈", ago(45));
  await say("launch", "sam_ortiz", "@maya_chen ok to roll the flag to 50% this afternoon?", ago(12));

  // ---- #engineering: code, a runbook pin, an edit, replies to replies ----
  const runbook = await say(
    "engineering",
    "leo_okafor",
    "Deploy runbook for launch week (pinning this):\n```\nbun run db:migrate\nbun run --filter @app/web build\n./deploy.sh staging && ./deploy.sh prod\n```\nIf `deploy.sh prod` fails, **don't retry**, ping me.",
    at(4, 10, 0)
  );
  await pin(runbook, p.leo_okafor, at(4, 10, 2));
  await react(runbook, "📌", [p.sam_ortiz, p.ada_brooks]);

  const flaky = await say("engineering", "ada_brooks", "Anyone else seeing `upload.spec.ts` time out in CI? Third time today.", at(2, 11, 15));
  await say("engineering", "sam_ortiz", "Yes, it's waiting on the preview render. Deferring it should fix that too.", at(2, 11, 22), { replyToId: flaky });
  const bump = await say("engineering", "ada_brooks", "Bumping the timeout to `10_000` for now so we stop blocking merges.", at(2, 11, 30), { replyToId: flaky });
  // A reply to a reply: it joins the root's thread.
  await say("engineering", "leo_okafor", "Fine for this week, but leave a TODO with a link to the flag ticket.", at(2, 11, 41), { replyToId: bump });

  await say("engineering", "sam_ortiz", "Heads-up: staging deploys are paused until 3pm while I rotate the signing keys.", at(1, 9, 5), { edited: true });
  await say("engineering", "leo_okafor", "Staging is back. Thanks Sam.", at(1, 15, 2));
  const engSeen = last.get("engineering")!;
  await say("engineering", "ada_brooks", "@maya_chen the code-freeze branch is cut: `release/2.0`. Anything else goes through Leo.", ago(95));
  await say("engineering", "leo_okafor", "Release notes draft is in `docs/releases/2.0.md`, *please* skim before Wednesday.", ago(30));

  // ---- #design ----
  const icons = await say("design", "theo_lind", "New icon set is in Figma: https://example.com/figma/fieldbook-icons\nThe *weather* glyphs are the ones I'm least sure about.", at(1, 10, 30));
  await react(icons, "😍", [p.priya_raman, p.maya_chen]);
  await say("design", "priya_raman", "The rain one reads as ~~a jellyfish~~ a cloud now. Much better.", at(1, 10, 48), { replyToId: icons });
  await say("design", "theo_lind", "Ha, it took four tries. Thank you.", at(1, 11, 2), { replyToId: icons });
  const designSeen = last.get("design")!;
  await say("design", "theo_lind", "Store screenshots v3 are up. @maya_chen want to pick the hero shot or should I?", ago(70));

  // ---- #general: a week of chatter, more than one page of history ----
  const week: [Username, string][] = [
    ["theo_lind", "Morning all ☀️"],
    ["noor_haddad", "Morning! Coffee machine on 3 is fixed, finally."],
    ["sam_ortiz", "Best news of the week already."],
    ["ada_brooks", "Is anyone using the small meeting room at 11?"],
    ["leo_okafor", "Yes, interviews until 12, sorry."],
    ["ada_brooks", "No worries, I'll grab the couch."],
    ["priya_raman", "Reminder that the style guide lives in Notion now, not the old wiki."],
    ["maya_chen", "Thank you Priya. Old wiki goes read-only on Friday."],
    ["theo_lind", "Who's in for the climbing gym on Saturday?"],
    ["sam_ortiz", "Me, if my forearms have recovered from last week."],
    ["noor_haddad", "I'll come and belay, not climb."],
    ["leo_okafor", "Lunch order going in at 12:15, reply with your pick."],
    ["ada_brooks", "Falafel wrap please."],
    ["priya_raman", "Same as Ada."],
    ["maya_chen", "Soup, thanks!"],
    ["theo_lind", "Has anyone seen the blue HDMI adapter?"],
    ["sam_ortiz", "It's in the drawer under the TV, I put it back yesterday."],
    ["theo_lind", "Found it, thank you."],
    ["noor_haddad", "Weekly metrics are in the dashboard. Retention is up two points week over week."],
    ["maya_chen", "Great to see. Let's talk about it at Thursday's review."],
    ["leo_okafor", "PSA: the office wifi password changes tonight, new one is on the fridge."],
    ["ada_brooks", "The fridge is doing a lot of heavy lifting in this company."],
    ["priya_raman", "It's our most reliable internal comms channel."],
    ["sam_ortiz", "Bringing in sourdough tomorrow, my starter has gotten out of hand."],
    ["theo_lind", "The best kind of problem."],
    ["noor_haddad", "Someone left an umbrella in the big room, it's by the door."],
    ["maya_chen", "Mine, thanks Noor."],
    ["ada_brooks", "The new standing desks arrived. Two left if anyone wants one."],
    ["leo_okafor", "Taking one, my back thanks you."],
    ["priya_raman", "Taking the other!"],
    ["theo_lind", "Fire drill at 2pm today, heads-up."],
    ["sam_ortiz", "Perfect timing, I was about to start a build."],
    ["noor_haddad", "Bike rack is full again, there's space in the garage."],
    ["maya_chen", "Welcome to the team photo day everyone, 4pm on the roof 📸"],
    ["ada_brooks", "Is there a dress code?"],
    ["maya_chen", "Wear whatever makes you look like you ship things."],
    ["priya_raman", "So, a hoodie."],
    ["leo_okafor", "Photos are in the shared drive, some of them are even flattering."],
    ["theo_lind", "I blinked in all of them. Every single one."],
    ["sam_ortiz", "Commitment to the bit."],
    ["noor_haddad", "Office plants have been watered, you're welcome 🌿"],
    ["ada_brooks", "Plant MVP."],
    ["leo_okafor", "Book club is moving to Wednesday this month."],
    ["priya_raman", "Still haven't finished it, don't spoil the ending."],
    ["maya_chen", "Nobody spoil it, Priya is on chapter four."],
    ["theo_lind", "Chapter four is where it gets good."],
    ["sam_ortiz", "Heading out early today, dentist. Back online tonight."],
    ["noor_haddad", "Good luck!"],
    ["ada_brooks", "Snacks restocked. The good crackers are back."],
    ["leo_okafor", "Finally, some good news."],
    ["priya_raman", "Who left the whiteboard covered in arrows?"],
    ["theo_lind", "Me. It's the new onboarding flow. Please don't erase it."],
    ["maya_chen", "Taking a photo of it in case. Morning everyone ☀️"],
    ["noor_haddad", "Morning!"],
  ];
  for (const [i, [who, content]] of week.entries()) {
    const daysAgo = 7 - Math.floor((i * 7) / week.length);
    await say("general", who, content, at(daysAgo, 9 + (i % 8), (i * 7) % 60));
  }
  const welcome = await say("general", "noor_haddad", "Taco run at 12:30, who's in? 🌮", ago(150));
  await react(welcome, "🌮", [p.sam_ortiz, p.theo_lind, p.ada_brooks, viewerId]);

  // ---- #announcements ----
  const offsite = await say("announcements", "maya_chen", "@channel the office is closed Friday for the offsite. Details and the agenda: https://example.com/offsite", at(2, 9, 0));
  await pin(offsite, p.maya_chen, at(2, 9, 1));
  await react(offsite, "🎉", [p.leo_okafor, p.priya_raman, p.sam_ortiz, p.noor_haddad, p.theo_lind, p.ada_brooks]);

  // ---- Quieter channels ----
  await say("product", "noor_haddad", "Roadmap review moved to Thursday.", at(1, 12, 0));
  await say("product", "maya_chen", "Thanks. I'll bring the Q1 themes.", at(1, 12, 20));
  await say("research", "ada_brooks", "Five more interviews booked for next week. Notes template is pinned in the doc.", at(4, 12, 0));
  await say("support", "leo_okafor", "Ticket volume is down 18% this week 📉", at(2, 12, 0));
  await say("support", "priya_raman", "Most of the remaining ones are about export, I'll write a help article.", ago(200));
  // Muted, unread, no mention: stays quiet.
  await say("random", "theo_lind", "Who took my good stapler", ago(300));
  await say("random", "sam_ortiz", "It's been promoted to the design team.", ago(290));
  // Muted, but it mentions you: still lights up.
  await say("watercooler", "noor_haddad", "Lunch at the taco place on Friday?", at(1, 12, 0));
  await say("watercooler", "theo_lind", "@maya_chen you're coming, no excuses this time.", ago(60));

  // ---- Your read markers, mutes and pins ----
  const readUpTo = (name: ChannelName, seen?: { id: string; at: Date }) => {
    const mark = seen ?? last.get(name)!;
    return markRead(viewerId, ch(name), mark.id, mark.at);
  };
  await readUpTo("launch", launchSeen);
  await readUpTo("engineering", engSeen);
  await readUpTo("design", designSeen);
  await readUpTo("announcements");
  await readUpTo("product");
  await readUpTo("research");
  // #general, #support, #random, #watercooler: never read since joining.

  await prefs(ch("launch"), { pinnedAt: at(5, 9, 0) });
  await prefs(ch("random"), { muted: true });
  await prefs(ch("watercooler"), { muted: true });

  // ---- Direct messages ----
  async function dm(partner: Username) {
    const [one, two] = [viewerId, p[partner]].sort();
    const id = createId();
    await db.insert(conversations).values({ id, userOneId: one!, userTwoId: two! });
    return { conversationId: id };
  }
  const me = viewerId;

  if (p.leo_okafor !== me) {
    // Pinned, a thread inside a DM, an edit, read by both.
    const room = await dm("leo_okafor");
    await post(room, p.leo_okafor, "Got a minute after the sync?", at(3, 14, 50));
    await post(room, me, "Sure, ping me", at(3, 14, 52));
    const plan = await post(room, p.leo_okafor, "Thinking we split the rollout: 10% Tuesday, 50% Wednesday, 100% Thursday morning. Thoughts?", at(3, 15, 10), { edited: true });
    await post(room, me, "Yes. Let's watch crash-free sessions between each step.", at(3, 15, 14), { replyToId: plan });
    await post(room, p.leo_okafor, "Agreed. I'll set up an alert at 99.5%.", at(3, 15, 20), { replyToId: plan });
    await react(plan, "👍", [me]);
    const lastMine = await post(room, me, "Also, thank you for this week. I know it's been a lot.", ago(240));
    const lastTheirs = await post(room, p.leo_okafor, "Appreciate it. Nearly there 💪", ago(235));
    await markRead(me, room, lastTheirs, ago(235));
    await markRead(p.leo_okafor, room, lastMine, ago(240)); // your last message: Seen
    await prefs(room, { pinnedAt: at(3, 15, 0) });
  }

  if (p.priya_raman !== me) {
    // Unread, with an @mention of you.
    const room = await dm("priya_raman");
    const first = await post(room, p.priya_raman, "Final copy is in the doc 📄", at(1, 16, 0));
    await post(room, me, "Reading it tonight.", at(1, 16, 5));
    await markRead(me, room, first, at(1, 16, 0));
    await post(room, p.priya_raman, "@maya_chen one question: \"Get started\" or \"Start your first notebook\" for the button?", ago(25));
  }

  if (p.sam_ortiz !== me) {
    // Quick back-and-forth with reactions; your last message not seen yet.
    const room = await dm("sam_ortiz");
    await post(room, p.sam_ortiz, "Flag is on in staging", at(2, 10, 0));
    const testing = await post(room, me, "Nice, testing now", at(2, 10, 3));
    await react(testing, "🙏", [p.sam_ortiz]);
    const theirs = await post(room, p.sam_ortiz, "Let me know if the preview still flickers on the Pixel.", at(2, 10, 6));
    await post(room, me, "No flicker. Ship it.", ago(20));
    await markRead(me, room, theirs, at(2, 10, 6));
    await markRead(p.sam_ortiz, room, testing, at(2, 10, 3)); // "No flicker" not seen yet
  }

  if (p.noor_haddad !== me) {
    const room = await dm("noor_haddad");
    await post(room, p.noor_haddad, "Can you look at the funnel numbers when you get a sec?", at(1, 9, 0));
    const reply = await post(room, me, "Just did. The Android drop-off is the whole story, isn't it?", at(1, 9, 30));
    const theirs = await post(room, p.noor_haddad, "Pretty much. I'll have the flag cohort numbers this afternoon.", at(1, 9, 34));
    await markRead(me, room, theirs, at(1, 9, 34));
    await markRead(p.noor_haddad, room, reply, at(1, 9, 30));
  }

  if (p.ada_brooks !== me) {
    const room = await dm("ada_brooks");
    await post(room, p.ada_brooks, "Thanks for the review! Merged.", at(4, 17, 0));
    await post(room, p.ada_brooks, "Also: want me to pair with Sam on the Android preview tomorrow?", ago(100));
  }

  // ---- Climbing Crew: a second server, owned by Theo ----
  const crewId = createId();
  await db.insert(servers).values({
    id: crewId,
    name: "Climbing Crew",
    description: "Saturday sessions and gear swaps.",
    ownerId: p.theo_lind,
    inviteCode: createId().slice(0, 8).toUpperCase(),
  });
  const crew = [p.theo_lind, p.sam_ortiz, p.noor_haddad, me];
  await db.insert(serverMembers).values(
    [...new Set(crew)].map((userId) => ({
      id: createId(),
      serverId: crewId,
      userId,
      role: userId === p.theo_lind ? ("OWNER" as const) : ("MEMBER" as const),
      joinedAt: new Date(Date.now() - 10 * DAY),
    }))
  );
  const crewChannel = { sessions: createId(), gear: createId() };
  await db.insert(channels).values([
    { id: crewChannel.sessions, serverId: crewId, name: "sessions", topic: "Who's climbing when", position: 0 },
    { id: crewChannel.gear, serverId: crewId, name: "gear", topic: null, position: 1 },
  ]);
  const saturday = await post({ channelId: crewChannel.sessions }, p.theo_lind, "Saturday 10am at the bouldering gym. Reply here if you're in 🧗", at(1, 18, 0));
  await post({ channelId: crewChannel.sessions }, p.sam_ortiz, "In!", at(1, 18, 10), { replyToId: saturday });
  await post({ channelId: crewChannel.sessions }, p.noor_haddad, "In, belaying only.", at(1, 18, 30), { replyToId: saturday });
  await pin(saturday, p.theo_lind, at(1, 18, 1));
  await post({ channelId: crewChannel.gear }, p.sam_ortiz, "Selling my old size 42 shoes, barely used. Free to a good home.", at(3, 20, 0));

  const others = PEOPLE.map(([username]) => username).filter((username) => p[username] !== me);
  console.log(`Seeded "Northwind Studio" (${CHANNELS.length} channels), "Climbing Crew" (2 channels) and 5 DMs.`);
  const shownPassword = isProduction ? "your DEMO_PASSWORD" : PASSWORD;
  console.log(`Log in as ${viewerName}${seedUser ? "" : ` / ${DEV_PASSWORD}`} and start in #launch.`);
  console.log(`The other demo accounts use ${shownPassword}: ${others.join(", ")}.`);
  process.exit(0);
}

await main();
