/**
 * A curated, self-contained emoji set (no runtime downloads). Each entry is
 * "emoji keywords…"; the first keyword is the name shown on hover.
 */
const RAW: Record<string, string> = {
  Smileys: `
😀 grinning smile happy|😃 smiley happy joy|😄 smile happy laugh|😁 grin beaming|😆 laughing satisfied|😅 sweat smile relief|🤣 rofl rolling laughing|😂 joy tears laughing lol|🙂 slightly smiling|🙃 upside down silly|😉 wink|😊 blush smiling happy|😇 innocent halo angel|🥰 smiling hearts love|😍 heart eyes love crush|🤩 star struck wow|😘 kiss blowing|😋 yum delicious|😛 tongue|😜 winking tongue crazy|🤪 zany crazy goofy|🤑 money mouth rich|🤗 hugging hug|🤭 hand over mouth oops|🤫 shushing quiet secret|🤔 thinking hmm|🤐 zipper mouth secret|🤨 raised eyebrow skeptical|😐 neutral meh|😑 expressionless|😶 no mouth speechless|😏 smirk|😒 unamused|🙄 eye roll|😬 grimacing awkward|😮‍💨 exhale relief sigh|😌 relieved calm|😔 pensive sad|😪 sleepy|🤤 drooling|😴 sleeping zzz tired|😷 mask sick|🤒 thermometer sick ill|🤕 bandage hurt|🤢 nauseated sick|🤮 vomiting|🥵 hot sweating|🥶 cold freezing|🥴 woozy dizzy|😵 dizzy|🤯 mind blown exploding|🤠 cowboy|🥳 partying party celebrate|😎 sunglasses cool|🤓 nerd geek|🧐 monocle curious|😕 confused|😟 worried|🙁 frowning sad|😮 open mouth surprised wow|😯 hushed|😲 astonished shocked|😳 flushed embarrassed|🥺 pleading puppy eyes|😦 frowning open mouth|😧 anguished|😨 fearful scared|😰 anxious sweat|😥 sad relieved|😢 crying sad tear|😭 sobbing crying|😱 screaming fear|😖 confounded|😣 persevering|😞 disappointed|😓 downcast sweat|😩 weary tired|😫 tired|🥱 yawning bored|😤 triumph huff|😡 pouting angry rage|😠 angry mad|🤬 cursing swearing|😈 smiling devil|💀 skull dead|💩 poop|🤡 clown|👻 ghost|👽 alien|🤖 robot`,
  People: `
👋 wave hello hi bye|🤚 raised back hand|✋ raised hand stop high five|🖖 vulcan|👌 ok perfect|🤌 pinched fingers italian|✌️ victory peace|🤞 crossed fingers luck|🤟 love you|🤘 rock on horns|🤙 call me shaka|👈 point left|👉 point right|👆 point up|👇 point down|☝️ index up|👍 thumbs up yes like approve|👎 thumbs down no dislike|✊ raised fist|👊 fist bump punch|👏 clap applause|🙌 raising hands celebrate hooray|👐 open hands|🤲 palms up|🤝 handshake deal agree|🙏 pray thanks please folded hands|✍️ writing|💪 muscle strong flex|🧠 brain smart|👀 eyes look see|👁️ eye|👅 tongue|👄 mouth lips|🫶 heart hands love|🙋 raising hand question|🤷 shrug idk|🤦 facepalm|🙇 bowing sorry|💁 tipping hand info|🙆 ok gesture|🙅 no gesture|🧑‍💻 technologist developer coder|🕺 dancing man|💃 dancing woman|🏃 running|🚶 walking|🧘 yoga meditate`,
  Hearts: `
❤️ red heart love|🧡 orange heart|💛 yellow heart|💚 green heart|💙 blue heart|💜 purple heart|🖤 black heart|🤍 white heart|🤎 brown heart|💔 broken heart|❣️ heart exclamation|💕 two hearts|💞 revolving hearts|💓 beating heart|💗 growing heart|💖 sparkling heart|💘 cupid arrow|💝 gift heart|💯 hundred perfect score|💢 anger|💥 boom collision|💫 dizzy star|💦 sweat drops|💨 dash wind fast|🔥 fire lit hot|✨ sparkles magic new|⭐ star|🌟 glowing star|⚡ zap lightning|💤 zzz sleep|💬 speech bubble chat|💭 thought bubble`,
  Nature: `
🐶 dog puppy|🐱 cat kitten|🐭 mouse|🦊 fox|🐻 bear|🐼 panda|🐨 koala|🐯 tiger|🦁 lion|🐮 cow|🐷 pig|🐸 frog|🐵 monkey|🙈 see no evil monkey|🙉 hear no evil|🙊 speak no evil|🐔 chicken|🐧 penguin|🐦 bird|🦄 unicorn|🐝 bee|🦋 butterfly|🐢 turtle slow|🐍 snake|🐙 octopus|🐬 dolphin|🐳 whale|🦈 shark|🌵 cactus|🌲 tree evergreen|🌴 palm tree|🌱 seedling grow|🍀 four leaf clover luck|🍁 maple leaf|🌸 cherry blossom|🌹 rose|🌻 sunflower|🌈 rainbow|☀️ sun sunny|🌤️ sun cloud|☁️ cloud|🌧️ rain|❄️ snowflake cold|🌊 wave ocean|🌙 moon night|🌍 earth globe world`,
  Food: `
🍎 apple|🍊 orange|🍋 lemon|🍌 banana|🍉 watermelon|🍇 grapes|🍓 strawberry|🍑 peach|🥑 avocado|🍅 tomato|🌶️ hot pepper spicy|🌽 corn|🥕 carrot|🍞 bread|🧀 cheese|🥓 bacon|🍳 egg cooking|🍔 burger hamburger|🍟 fries|🍕 pizza|🌭 hot dog|🌮 taco|🌯 burrito|🍜 noodles ramen|🍣 sushi|🍱 bento|🍦 ice cream|🍩 donut doughnut|🍪 cookie|🎂 birthday cake|🍰 cake slice|🧁 cupcake|🍫 chocolate|🍿 popcorn|☕ coffee tea hot|🍵 tea|🧋 bubble tea boba|🍺 beer|🍻 cheers beers|🥂 cheers champagne toast|🍷 wine|🍸 cocktail|🥤 soda drink`,
  Activities: `
⚽ soccer football|🏀 basketball|🏈 american football|⚾ baseball|🎾 tennis|🏐 volleyball|🏓 ping pong|🏸 badminton|🥊 boxing|⛳ golf|🎯 target bullseye goal|🎮 video game controller|🕹️ joystick|🎲 dice game|♟️ chess|🧩 puzzle|🎨 art palette|🎬 movie clapper film|🎤 microphone sing|🎧 headphones music|🎵 music note|🎶 notes music|🎸 guitar|🎹 piano|🥁 drum|🏆 trophy winner|🥇 gold medal first|🥈 silver medal|🥉 bronze medal|🏅 medal|🎉 party popper tada celebrate|🎊 confetti|🎈 balloon|🎁 gift present|🎄 christmas tree|🎃 jack o lantern halloween`,
  Objects: `
💻 laptop computer|🖥️ desktop computer|⌨️ keyboard|🖱️ mouse computer|📱 phone mobile|☎️ telephone|📷 camera|📹 video camera|📺 tv television|⏰ alarm clock|⌛ hourglass time|📅 calendar date|📆 calendar|📌 pushpin pin|📎 paperclip|✂️ scissors|📝 memo note|✏️ pencil|🖊️ pen|📚 books study|📖 book read|📄 document page|📊 bar chart stats|📈 chart up trending growth|📉 chart down|🗂️ dividers folders|📁 folder|📦 package box ship|✉️ envelope email|📧 email|📣 megaphone announce|🔔 bell notification|🔕 muted bell|🔒 lock secure|🔓 unlock|🔑 key|🔨 hammer|🛠️ tools|⚙️ gear settings|🧪 test tube experiment|🔬 microscope|💡 bulb idea|🔋 battery|🔌 plug|💰 money bag|💳 credit card|🛒 cart shopping|🚀 rocket launch ship|✈️ airplane travel|🚗 car|🚲 bike|🏠 house home|🏢 office building|🗺️ map`,
  Symbols: `
✅ check done yes|☑️ ballot check|✔️ check mark|❌ cross no wrong|❎ cross mark button|⭕ circle|🚫 prohibited no|⛔ no entry|⚠️ warning caution|❗ exclamation important|❓ question|❕ white exclamation|❔ white question|‼️ double exclamation|⁉️ interrobang|➕ plus add|➖ minus|➗ divide|✖️ multiply|♻️ recycle|🔄 refresh repeat|🔁 repeat|➡️ right arrow|⬅️ left arrow|⬆️ up arrow|⬇️ down arrow|↩️ return back|🔗 link chain|🆕 new|🆗 ok button|🆒 cool button|🆙 up button|🔴 red circle|🟠 orange circle|🟡 yellow circle|🟢 green circle|🔵 blue circle|🟣 purple circle|⚫ black circle|⚪ white circle|🏁 checkered flag finish|🚩 red flag|🏳️ white flag|🏴 black flag|🏳️‍🌈 rainbow flag pride`,
};

export type EmojiEntry = { emoji: string; name: string; keywords: string };
export type EmojiCategory = { name: string; emojis: EmojiEntry[] };

export const EMOJI_CATEGORIES: EmojiCategory[] = Object.entries(RAW).map(([name, raw]) => ({
  name,
  emojis: raw
    .trim()
    .split("|")
    .map((entry) => {
      const [emoji, ...words] = entry.trim().split(" ");
      return { emoji: emoji!, name: words[0] ?? "", keywords: words.join(" ") };
    }),
}));
