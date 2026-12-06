/**
 * Dev-only demo data: one server ("Northwind Studio") with 10 channels (some
 * unread), 5 DMs, and a #launch channel holding messages across two days with
 * @channel and @user mentions, reactions and two threads (4 and 2 replies).
 *
 *   bun run db:seed:demo                       # log in as maya_chen / demo-password
 *   SEED_USER=<your username> bun run db:seed:demo   # also adds your account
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
  messageReactions,
  messages,
  readStates,
  serverMembers,
  servers,
  users,
} from "@repo/database";

import { hashPassword } from "../src/utils/password";

if (process.env.NODE_ENV === "production") {
  console.error("Refusing to seed demo data in production.");
  process.exit(1);
}

const DOMAIN = "demo.relayx.local";
const PASSWORD = "demo-password";
const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;

const PEOPLE = [
  ["maya_chen", "Maya Chen"],
  ["leo_okafor", "Leo Okafor"],
  ["priya_raman", "Priya Raman"],
  ["sam_ortiz", "Sam Ortiz"],
  ["noor_haddad", "Noor Haddad"],
  ["theo_lind", "Theo Lind"],
  ["ada_brooks", "Ada Brooks"],
] as const;

type Username = (typeof PEOPLE)[number][0];

const CHANNELS = [
  ["general", "Company-wide chatter"],
  ["announcements", "Things everyone should read"],
  ["design", null],
  ["engineering", null],
  ["product", null],
  ["launch", "Everything about the v2 launch"],
  ["research", null],
  ["support", null],
  ["random", null],
  ["watercooler", null],
] as const;

/** Today at hh:mm local time, minus `daysAgo` days. */
function at(daysAgo: number, hh: number, mm: number): Date {
  const date = new Date(Date.now() - daysAgo * DAY);
  date.setHours(hh, mm, 0, 0);
  // Never in the future (e.g. seeding before 10:00).
  return date.getTime() > Date.now() ? new Date(Date.now() - (60 - mm) * MINUTE) : date;
}

async function cleanUp() {
  const demoUsers = await db.select({ id: users.id }).from(users).where(like(users.email, `%@${DOMAIN}`));
  const ids = demoUsers.map((u) => u.id);
  if (ids.length === 0) return;
  // Servers restrict owner deletion, so they go first (channels and messages cascade).
  await db.delete(servers).where(inArray(servers.ownerId, ids));
  await db.delete(users).where(inArray(users.id, ids));
}

async function main() {
  await cleanUp();

  const passwordHash = await hashPassword(PASSWORD);
  const person = {} as Record<Username, string>;
  for (const [username, displayName] of PEOPLE) {
    const id = createId();
    person[username] = id;
    await db.insert(users).values({ id, username, displayName, email: `${username}@${DOMAIN}`, passwordHash });
  }

  // Your account, if asked for: it joins the server and gets the DMs.
  let viewerId: string = person.maya_chen;
  const seedUser = process.env.SEED_USER?.trim();
  if (seedUser) {
    const [found] = await db.select({ id: users.id }).from(users).where(eq(users.username, seedUser)).limit(1);
    if (!found) {
      console.error(`No user named "${seedUser}". Sign up first, or leave SEED_USER unset.`);
      process.exit(1);
    }
    viewerId = found.id;
  }

  // ---- Server, members, channels ----
  const serverId = createId();
  await db.insert(servers).values({
    id: serverId,
    name: "Northwind Studio",
    ownerId: person.maya_chen,
    inviteCode: createId().slice(0, 8).toUpperCase(),
  });
  const memberIds = [...new Set([...Object.values(person), viewerId])];
  await db.insert(serverMembers).values(
    memberIds.map((userId) => ({
      id: createId(),
      serverId,
      userId,
      role: userId === person.maya_chen ? ("OWNER" as const) : ("MEMBER" as const),
      joinedAt: new Date(Date.now() - 30 * DAY),
    }))
  );

  const channel = {} as Record<(typeof CHANNELS)[number][0], string>;
  for (const [position, [name, topic]] of CHANNELS.entries()) {
    const id = createId();
    channel[name] = id;
    await db.insert(channels).values({ id, serverId, name, topic, position });
  }

  // ---- Messages ----
  async function post(
    where: { channelId: string } | { conversationId: string },
    sender: string,
    content: string,
    createdAt: Date,
    replyToId?: string
  ): Promise<string> {
    const id = createId();
    await db.insert(messages).values({ id, ...where, senderId: sender, content, clientTempId: createId(), replyToId, createdAt, updatedAt: createdAt });
    return id;
  }

  async function react(messageId: string, emoji: string, who: string[]) {
    await db.insert(messageReactions).values(who.map((userId) => ({ messageId, userId, emoji })));
  }

  const p = person;
  const launch = { channelId: channel.launch };

  // Day one: three days ago.
  const kickoff = await post(launch, p.maya_chen, "@channel the v2 launch checklist is live. Has anyone looked at the onboarding numbers? Step two is losing a lot of people on mobile.", at(3, 9, 30));
  await react(kickoff, "👀", [p.leo_okafor, p.priya_raman, p.sam_ortiz, p.noor_haddad, p.theo_lind]);
  await react(kickoff, "🙌", [p.ada_brooks, p.leo_okafor]);
  await react(kickoff, "😬", [p.sam_ortiz]);

  await post(launch, p.noor_haddad, "Here's the funnel from last week: https://example.com/dash/onboarding", at(3, 9, 41));

  const assemble = await post(launch, p.leo_okafor, "@here sync at 2pm in the big room, we need to settle the launch date today.\nSomeone get @priya_raman in the loop, she has the final copy and we can't ship without it.", at(3, 11, 30));
  await react(assemble, "✅", [p.maya_chen, p.priya_raman, p.theo_lind]);

  const timing = await post(launch, p.sam_ortiz, "Sorry @maya_chen, I timed step two at about 4s on a mid-range Android. Most of it is the avatar upload preview.", at(3, 15, 30));
  await react(timing, "😮", [p.maya_chen, p.leo_okafor, p.noor_haddad, p.ada_brooks, p.theo_lind]);
  await react(timing, "🐢", [p.priya_raman, p.leo_okafor]);
  await react(timing, "👍", [p.maya_chen]);

  // Thread 1 (4 replies) under the kickoff.
  await post(launch, p.priya_raman, "I can take a look this afternoon.", at(3, 9, 52), kickoff);
  await post(launch, p.sam_ortiz, "Same here. I think the upload preview is the culprit, it blocks the whole step 😅", at(3, 10, 5), kickoff);
  await post(launch, p.leo_okafor, "Good call. We could defer the preview until after **Continue**.", at(3, 10, 20), kickoff);
  await post(launch, p.maya_chen, "Love it. @sam_ortiz can you prototype that behind a flag?", at(3, 10, 34), kickoff);

  // Day two: today.
  const reminder = await post(launch, p.maya_chen, "For the last time, @leo_okafor, please reply in threads! 🙏", at(0, 9, 30));
  await react(reminder, "😂", [p.priya_raman, p.sam_ortiz, p.noor_haddad]);
  await react(reminder, "🫡", [p.leo_okafor, p.theo_lind]);
  await react(reminder, "❤️", [p.ada_brooks]);

  // Thread 2 (2 replies) under the reminder.
  await post(launch, p.leo_okafor, "Noted. Threads only from now on 🧵", at(0, 9, 38), reminder);
  await post(launch, p.theo_lind, "Screenshotting this for the retro.", at(0, 9, 51), reminder);

  await post(launch, p.ada_brooks, "Prototype is up on staging. Step two drops to ~1.2s with the deferred preview.", at(0, 10, 12));
  const cheers = await post(launch, p.priya_raman, "That's huge, nice work @ada_brooks 🎉", at(0, 10, 15));
  await react(cheers, "🎉", [p.maya_chen, p.leo_okafor, p.sam_ortiz, p.ada_brooks]);

  // A little life in the other channels (the newest few are unread for you).
  const others: [keyof typeof channel, Username, string, number][] = [
    ["general", "theo_lind", "Morning all ☀️", 1],
    ["announcements", "maya_chen", "Office closed Friday for the offsite.", 2],
    ["design", "priya_raman", "New icon set is in Figma, feedback welcome.", 0],
    ["engineering", "sam_ortiz", "Heads-up: staging deploys are paused until 3pm.", 0],
    ["product", "noor_haddad", "Roadmap review moved to Thursday.", 1],
    ["research", "ada_brooks", "Five more interviews booked for next week.", 4],
    ["support", "leo_okafor", "Ticket volume is down 18% this week 📉", 2],
    ["random", "theo_lind", "Who took my good stapler", 0],
    ["watercooler", "noor_haddad", "Lunch at the taco place?", 5],
  ];
  const lastIn = new Map<string, { id: string; at: Date }>();
  for (const [name, who, content, daysAgo] of others) {
    const when = at(daysAgo, 12, 0);
    const id = await post({ channelId: channel[name] }, p[who], content, when);
    lastIn.set(channel[name], { id, at: when });
  }

  // Read state for the viewer: these channels are read, the rest show as unread.
  for (const name of ["general", "announcements", "product", "research", "watercooler"] as const) {
    const last = lastIn.get(channel[name])!;
    await db.insert(readStates).values({ id: createId(), userId: viewerId, channelId: channel[name], lastReadMessageId: last.id, lastReadAt: last.at });
  }

  // ---- Five DMs with the viewer ----
  const dmPartners: [Username, string[]][] = [
    ["leo_okafor", ["Got a minute after the sync?", "Sure, ping me"]],
    ["priya_raman", ["Final copy is in the doc 📄"]],
    ["sam_ortiz", ["Flag is on in staging", "Nice, testing now"]],
    ["noor_haddad", ["Can you look at the funnel numbers?"]],
    ["ada_brooks", ["Thanks for the review!"]],
  ];
  for (const [index, [username, lines]] of dmPartners.entries()) {
    const partner = p[username];
    if (partner === viewerId) continue;
    const [one, two] = [viewerId, partner].sort();
    const conversationId = createId();
    await db.insert(conversations).values({ id: conversationId, userOneId: one!, userTwoId: two! });
    for (const [i, line] of lines.entries()) {
      await post({ conversationId }, i % 2 === 0 ? partner : viewerId, line, at(index, 8 + i, 15));
    }
  }

  console.log(`Seeded "Northwind Studio" (${CHANNELS.length} channels) and ${dmPartners.length} DMs.`);
  console.log(seedUser ? `Log in as ${seedUser} and open #launch.` : `Log in as maya_chen / ${PASSWORD} and open #launch.`);
  process.exit(0);
}

await main();
