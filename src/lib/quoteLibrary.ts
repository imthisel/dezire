import { BIBLE, BIBLE_TOPICS } from './quoteBible'
import { BOOKS, BOOK_TOPICS } from './quoteBooks'

/*
 * The ready-made words on Time → Motivation: everyday words (here), lines from books (quoteBooks) and Bible verses
 * (quoteBible). Most of the everyday ones are written for Dizayr and have no name under them. The ones with a name
 * (after the " ~ ") are only there when where they come from is known: no "someone famous once said" guesses.
 *
 * A quote's id is worked out from its text (see `idOf`), and favorites point to it: the order here can change freely and new
 * ones can go anywhere, but rewording one makes it a new quote (anyone who had it as a favorite, or changed it, loses that).
 */

export type ThemeId = 'start' | 'discipline' | 'courage' | 'belief' | 'hard' | 'growth' | 'calm' | 'dream'

export const THEMES: { id: ThemeId; label: string; color: string }[] = [
  { id: 'start', label: 'Get started', color: '#fb923c' },
  { id: 'discipline', label: 'Discipline', color: '#38bdf8' },
  { id: 'courage', label: 'Courage', color: '#fb7185' },
  { id: 'belief', label: 'Believe in yourself', color: '#a78bfa' },
  { id: 'hard', label: 'Hard days', color: '#818cf8' },
  { id: 'growth', label: 'Growth', color: '#34d399' },
  { id: 'calm', label: 'Calm', color: '#2dd4bf' },
  { id: 'dream', label: 'Dream big', color: '#fbbf24' },
]

const WORDS: Record<ThemeId, string[]> = {
  start: [
    'Start before you feel ready. Ready shows up later.',
    'Ten honest minutes beat another perfect plan.',
    'You don’t need the whole road. You need the next step.',
    'The hardest part is the door. Walk through it.',
    'Do it badly today so you can do it better tomorrow.',
    'Motivation is a guest. Begin, and it usually comes over.',
    'The version of you that finished is waiting on the version of you that starts.',
    'Small is fine. Zero is the only problem.',
    'Open the book. Lace the shoes. Send the message. That’s the whole trick.',
    'You will never find time. Take some.',
    'One day you’ll be glad you didn’t wait for Monday.',
    'If it takes two minutes, it’s already overdue.',
    'Stop rehearsing the start.',
    'A messy first draft is worth more than a beautiful idea.',
    'Today counts even if it’s already half over.',
    'Thinking about it is heavier than doing it.',
    'Begin where your feet are.',
    'The clock is moving either way. Move with it.',
    'You don’t have to win the day. Just get on the board.',
    'Action is the cure for most of what you’re worrying about.',
    'A journey of a thousand miles begins with a single step. ~ Lao Tzu, Tao Te Ching',
    'He who has begun is half done: dare to be wise; begin. ~ Horace, Epistles',
    'While we are postponing, life speeds by. ~ Seneca, Letters to Lucilius',
    'First say to yourself what you would be; and then do what you have to do. ~ Epictetus, Discourses',
    'Waste no more time arguing what a good man should be. Be one. ~ Marcus Aurelius, Meditations',
    'The best time to plant a tree was twenty years ago. The second best time is now. ~ Proverb',
    'How wonderful it is that nobody need wait a single moment before starting to improve the world. ~ Anne Frank',
    'How long are you going to wait before you demand the best for yourself? ~ Epictetus, Enchiridion',
  ],
  discipline: [
    'Be the person who does it on the boring days.',
    'Your habits are voting on your future. Check the count.',
    'Nobody claps for the reps. Do them anyway.',
    'Keep the promises you make to yourself when no one is watching.',
    'Consistency looks like nothing for months, then looks like luck.',
    'You don’t rise to the moment. You fall back on your routine.',
    'Discipline is choosing what you want most over what you want right now.',
    'Show up tired. Show up anyway.',
    'Be boringly reliable at the things that matter.',
    'A good day is built the night before.',
    'You can negotiate with a mood. Don’t.',
    'Do it again. That’s the secret.',
    'Your phone can wait. Your life has been waiting.',
    'Make the right thing easy and the wrong thing annoying.',
    'Miss once if you must. Never miss twice.',
    'The work is quiet. The results won’t be.',
    'Every “no” to a distraction is a “yes” to something you actually want.',
    'Earn your evening.',
    'You’re one month of focus away from surprising yourself.',
    'The price is paid in ordinary afternoons.',
    'No great thing is created suddenly. ~ Epictetus, Discourses',
    'Genius is one percent inspiration and ninety-nine percent perspiration. ~ Thomas Edison',
    'In the fields of observation, chance favors only the prepared mind. ~ Louis Pasteur',
    'Little by little, the bird builds its nest. ~ French proverb',
    'If it is not right, do not do it; if it is not true, do not say it. ~ Marcus Aurelius, Meditations',
    'Mastering others is strength; mastering yourself is true power. ~ Lao Tzu, Tao Te Ching',
    'It is not that we have a short time to live, but that we waste a lot of it. ~ Seneca, On the Shortness of Life',
    'Kung may tiyaga, may nilaga. (With patience, there’s something in the pot.) ~ Filipino proverb',
  ],
  courage: [
    'Ask. The worst answer is the one you already have.',
    'Be scared and go anyway. That’s what brave has always meant.',
    'Comfort is a nice place where nothing new happens.',
    'Say the thing. Kindly, but say it.',
    'You’ve survived every awkward moment so far.',
    'Your fear is guessing. Go and find out.',
    'The risk you keep thinking about is trying to tell you something.',
    'Rejection is a direction, not a verdict.',
    'Let them misunderstand you. Keep going.',
    'You can’t be new at something and look cool. Pick new.',
    'Nervous means it matters.',
    'Twenty seconds of courage can change a whole year.',
    'Take the seat at the table. Nobody is going to carry it to you.',
    'You were not built to stay small to keep others comfortable.',
    'Walk in like you belong. Then prove it with work.',
    'A closed door is still worth one good knock.',
    'If it scares you and it’s good for you, it’s probably next.',
    'Regret weighs more than embarrassment.',
    'Our doubts are traitors, and make us lose the good we oft might win, by fearing to attempt. ~ William Shakespeare, Measure for Measure',
    'The only thing we have to fear is fear itself. ~ Franklin D. Roosevelt',
    'I learned that courage was not the absence of fear, but the triumph over it. ~ Nelson Mandela, Long Walk to Freedom',
    'Fortune favors the bold. ~ Virgil, Aeneid',
    'Life is either a daring adventure or nothing. ~ Helen Keller',
    'It is not the critic who counts. The credit belongs to the man who is actually in the arena. ~ Theodore Roosevelt',
    'I am not afraid of storms, for I am learning how to sail my ship. ~ Louisa May Alcott, Little Women',
    'We choose to go to the moon in this decade and do the other things, not because they are easy, but because they are hard. ~ John F. Kennedy',
  ],
  belief: [
    'You’ve done hard things before. This is just the next one.',
    'Talk to yourself like someone you’re rooting for.',
    'You are not behind. You’re on a different page of a different book.',
    'Nobody else has your exact mix. Use it.',
    'The doubt is loud because you’re close to something.',
    'You are allowed to be proud before you’re finished.',
    'Stop asking for directions from people who have never been there.',
    'You belong in rooms you haven’t walked into yet.',
    'Trust the part of you that keeps trying.',
    'You’re not too late. You’re just about to be on time.',
    'Confidence is the memory of promises you kept.',
    'You don’t need everyone to see it. You need to keep seeing it.',
    'Be your own good news today.',
    'What if it works?',
    'You’ve been underestimating yourself for long enough.',
    'Your quiet effort counts, even if you’re the only one who knows.',
    'Comparison is reading someone else’s map and calling yourself lost.',
    'You are the one you’ve been waiting to hear “go” from.',
    'I am the master of my fate, I am the captain of my soul. ~ William Ernest Henley, Invictus',
    'They can because they think they can. ~ Virgil, Aeneid',
    'Trust thyself: every heart vibrates to that iron string. ~ Ralph Waldo Emerson, Self-Reliance',
    'Though she be but little, she is fierce. ~ William Shakespeare, A Midsummer Night’s Dream',
    'I am no bird; and no net ensnares me: I am a free human being with an independent will. ~ Charlotte Brontë, Jane Eyre',
    'We know what we are, but know not what we may be. ~ William Shakespeare, Hamlet',
    'This above all: to thine own self be true. ~ William Shakespeare, Hamlet',
    'Your time is limited, so don’t waste it living someone else’s life. ~ Steve Jobs',
  ],
  hard: [
    'This is a chapter. It feels like the whole book because you’re in it.',
    'You don’t have to be okay today. You just have to stay.',
    'Rest is not quitting.',
    'Some days, getting through it is the achievement.',
    'You’ve had days you thought you wouldn’t get past. Look where they are now.',
    'Cry, drink some water, try again.',
    'It won’t always feel like this.',
    'Slow progress is still a direction.',
    'Put it down for tonight. It will still be there, and you’ll be stronger.',
    'Let today be small.',
    'You are healing at the speed you’re able to.',
    'Bad day. Not a bad life.',
    'Lean on someone. They’d want you to.',
    'The storm doesn’t get to decide who you are after it.',
    'You can begin again at four in the afternoon.',
    'What you’re carrying is heavy. No wonder you’re tired.',
    'One thing. Then the next one thing.',
    'Even the longest night has never once beaten the morning.',
    'Be as patient with yourself as you are with the people you love.',
    'The best way out is always through. ~ Robert Frost, A Servant to Servants',
    'Fall seven times, stand up eight. ~ Japanese proverb',
    'In the midst of winter, I found there was, within me, an invincible summer. ~ Albert Camus, Return to Tipasa',
    'Although the world is full of suffering, it is full also of the overcoming of it. ~ Helen Keller, Optimism',
    'He who has a why to live for can bear almost any how. ~ Friedrich Nietzsche, Twilight of the Idols',
    'Be patient and tough; one day this pain will be useful to you. ~ Ovid, Amores',
    'But still, like dust, I’ll rise. ~ Maya Angelou, Still I Rise',
    'We must accept finite disappointment, but never lose infinite hope. ~ Martin Luther King Jr.',
  ],
  growth: [
    'Be a beginner at something this year.',
    'You’ll outgrow people, places and excuses. Let yourself.',
    'Feedback stings for a minute and helps for years.',
    'Every expert has a drawer full of terrible first tries.',
    'Don’t protect your ego. Feed your skill.',
    'Mistakes are tuition. Make sure you attend the class.',
    'Aim to be a little harder to discourage than last year.',
    'The person you’re becoming is worth the person you’re letting go.',
    'Ask the basic question. Half the room needs the answer.',
    'Measure yourself against who you were, not who they are.',
    'Growth is mostly noticing sooner.',
    'If you’re the best one there, find another room.',
    'You can change your mind. That’s what it’s for.',
    'Old you did their best. Thank them, and keep moving.',
    'Roots first. Then height.',
    'What you practise when it’s easy is what you have when it’s hard.',
    'Read one more page. Learn one more thing. That adds up to a life.',
    'You are allowed to become someone no one expected.',
    'What stands in the way becomes the way. ~ Marcus Aurelius, Meditations',
    'If there is no struggle, there is no progress. ~ Frederick Douglass',
    'Ever tried. Ever failed. No matter. Try again. Fail again. Fail better. ~ Samuel Beckett, Worstward Ho',
    'I’ve failed over and over and over again in my life. And that is why I succeed. ~ Michael Jordan',
    'Things do not change; we change. ~ Henry David Thoreau, Walden',
    'When we are no longer able to change a situation, we are challenged to change ourselves. ~ Viktor Frankl, Man’s Search for Meaning',
    'A smooth sea never made a skilled sailor. ~ Proverb',
    'You may encounter many defeats, but you must not be defeated. ~ Maya Angelou',
    'What does not kill me makes me stronger. ~ Friedrich Nietzsche, Twilight of the Idols',
  ],
  calm: [
    'Breathe out. Longer than that.',
    'Not everything needs an answer today.',
    'You can do anything, just not everything by Friday.',
    'Drop your shoulders. Unclench your jaw. Okay, go on.',
    'Peace is also progress.',
    'Let it be unfinished for one night.',
    'You’re allowed to enjoy this part too.',
    'Protect your mornings. They set the tone for everything after.',
    'If it won’t matter in five years, give it five minutes.',
    'Silence is not empty. Sit in it for a bit.',
    'You don’t have to attend every argument you’re invited to.',
    'Do one thing at a time, like it’s the only thing.',
    'Look up. The sky has been doing something all day.',
    'What’s meant to take time is allowed to take time.',
    'Somewhere in today there is a good ten minutes. Notice it.',
    'You once wished for some of what you have now.',
    'Less hurry. More here.',
    'Gratitude turns an ordinary dinner into a good memory.',
    'We suffer more often in imagination than in reality. ~ Seneca, Letters to Lucilius',
    'It is not things that disturb us, but our judgements about things. ~ Epictetus, Enchiridion',
    'Very little is needed to make a happy life. ~ Marcus Aurelius, Meditations',
    'Nothing can bring you peace but yourself. ~ Ralph Waldo Emerson, Self-Reliance',
    'Begin at once to live, and count each separate day as a separate life. ~ Seneca, Letters to Lucilius',
    'It is not the man who has too little, but the man who craves more, that is poor. ~ Seneca, Letters to Lucilius',
    'Darkness cannot drive out darkness; only light can do that. ~ Martin Luther King Jr., Strength to Love',
    'Knowing others is intelligence; knowing yourself is true wisdom. ~ Lao Tzu, Tao Te Ching',
  ],
  dream: [
    'Somebody has to live the life you’re picturing. Why not you?',
    'Want it out loud.',
    'Your dream is allowed to be bigger than your hometown.',
    'Build the life you keep scrolling past.',
    'Be unrealistic about the goal and realistic about today.',
    'One day this will be the story you tell.',
    'Work quietly enough that the results introduce you.',
    'Plan like it’s certain. Work like it isn’t.',
    'The view is better from the thing you almost didn’t try.',
    'Make your younger self brag about you.',
    'Dreams don’t expire. They wait for you to get serious.',
    'Save for it. Train for it. Then go and live it.',
    'You’re one brave year away from a different life.',
    'Put your dream on the calendar and it becomes a plan.',
    'Let your future be more interesting than your past.',
    'Think long term. Act this afternoon.',
    'Everything you admire was once somebody’s strange idea.',
    'The people you look up to were once exactly this unsure.',
    'Don’t shrink the dream. Grow the effort.',
    'If you have built castles in the air, your work need not be lost; that is where they should be. Now put the foundations under them. ~ Henry David Thoreau, Walden',
    'If one advances confidently in the direction of his dreams, and endeavors to live the life which he has imagined, he will meet with a success unexpected in common hours. ~ Henry David Thoreau, Walden',
    'I dwell in Possibility. ~ Emily Dickinson',
    'To strive, to seek, to find, and not to yield. ~ Alfred, Lord Tennyson, Ulysses',
    'Nothing great was ever achieved without enthusiasm. ~ Ralph Waldo Emerson, Circles',
    'The only limit to our realization of tomorrow will be our doubts of today. ~ Franklin D. Roosevelt',
    'Far better it is to dare mighty things, to win glorious triumphs, even though checkered by failure. ~ Theodore Roosevelt, The Strenuous Life',
    'Things won are done; joy’s soul lies in the doing. ~ William Shakespeare, Troilus and Cressida',
  ],
}

/** A short, steady number for a text. */
export function hash(text: string) {
  let h = 0x811c9dc5
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 0x01000193)
  return h >>> 0
}
/** "w-" keeps them apart from the ids of your own. */
const idOf = (text: string) => `w-${hash(text).toString(36)}`

export type Kind = 'words' | 'books' | 'bible'
export interface ReadyQuote {
  id: string
  kind: Kind
  text: string
  /** Who said it, who wrote the book, or where it is in the Bible ('' = written for Dizayr) */
  by: string
  /** Books: the title */
  book?: string
  /** What it's about where it comes from, in a sentence or two */
  context?: string
  /** Its group within its kind (the same as `theme` for the everyday words) */
  topic: string
  theme: ThemeId
}

const verseId = (ref: string) => `b-${ref.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`

export const READY: ReadyQuote[] = [
  ...THEMES.flatMap(({ id: theme }) =>
    WORDS[theme].map((line): ReadyQuote => {
      const [text, by = ''] = line.split(' ~ ')
      return { id: idOf(text), kind: 'words', text, by, topic: theme, theme }
    }),
  ),
  ...BOOK_TOPICS.flatMap(({ id: topic, theme }) => BOOKS[topic].map(([text, book, by, context]): ReadyQuote => ({ id: idOf(text), kind: 'books', text, by, book, context, topic, theme }))),
  ...BIBLE_TOPICS.flatMap(({ id: topic, theme }) => BIBLE[topic].map(([text, by, context, was]): ReadyQuote => ({ id: was ? idOf(was) : verseId(by), kind: 'bible', text, by, context, topic, theme }))),
]
